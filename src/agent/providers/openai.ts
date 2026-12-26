import type { PhoneToolCall, PhoneToolName } from '../tools';
import { validatePhoneToolCall } from '../tools';
import type { AgentProvider, AgentProviderEvent } from '../runtime';
import type { AgentObservation, AgentToolResult } from '../types';
import type { AgentProviderConfig } from './config';

/**
 * Browser-side AI provider.
 *
 * It talks to any OpenAI-compatible `/chat/completions` endpoint with function calling and runs
 * the tool loop in the page: model → tool call → in-browser phone control → model …
 */

interface ChatToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ChatContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: ChatToolCall[];
    };
  }>;
  error?: {
    message?: string;
  };
}

interface ChatToolDefinition {
  type: 'function';
  function: {
    name: PhoneToolName;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const MAX_TOOL_ROUNDS = 10;

const NORMALIZED_COORDINATE = {
  type: 'number',
  minimum: 0,
  maximum: 1,
} as const;

const TOOL_DEFINITIONS: ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'tap',
      description: 'Tap once on the phone screen. Coordinates are normalized to 0-1.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y'],
        properties: { x: NORMALIZED_COORDINATE, y: NORMALIZED_COORDINATE },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'longPress',
      description: 'Long press on the phone screen. Coordinates are normalized to 0-1.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'durationMs'],
        properties: {
          x: NORMALIZED_COORDINATE,
          y: NORMALIZED_COORDINATE,
          durationMs: { type: 'number', description: 'Press duration in milliseconds.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'swipe',
      description: 'Swipe from one point to another. All coordinates are normalized to 0-1.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['fromX', 'fromY', 'toX', 'toY', 'durationMs'],
        properties: {
          fromX: NORMALIZED_COORDINATE,
          fromY: NORMALIZED_COORDINATE,
          toX: NORMALIZED_COORDINATE,
          toY: NORMALIZED_COORDINATE,
          durationMs: { type: 'number', description: 'Swipe duration in milliseconds.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'typeText',
      description: 'Type ASCII text into the focused input field.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['text'],
        properties: { text: { type: 'string' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keyPress',
      description: 'Send a single key event to the phone.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['key'],
        properties: { key: { type: 'string', enum: ['back', 'home', 'enter'] } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pressBack',
      description: 'Press the Android back key.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pressHome',
      description: 'Press the Android home key.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'wait',
      description: 'Wait for the screen to settle before taking the next step.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['durationMs'],
        properties: {
          durationMs: { type: 'number', description: 'Wait duration in milliseconds.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screenshot',
      description: 'Capture the current phone screen and report the latest observation.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'launchApp',
      description: 'Launch an installed Android app by package name or display name.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          packageName: { type: 'string' },
          appName: { type: 'string' },
          activityName: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'focusApp',
      description: 'Bring an already running Android app to the foreground.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          packageName: { type: 'string' },
          appName: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'listApps',
      description: 'List the Android apps installed on the connected device.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          includeSystemApps: { type: 'boolean' },
          showLabels: { type: 'boolean' },
        },
      },
    },
  },
];

const SYSTEM_PROMPT = [
  '你是运行在浏览器里的 Android 手机操作助手，通过函数调用操作一台真实手机。',
  '规则：',
  '1. 所有坐标都是 0-1 的归一化坐标，(0,0) 在左上角。',
  '2. 每次操作后根据工具返回结果和新的屏幕截图确认界面状态，再决定下一步。',
  '3. 不要执行危险或不可逆的操作（例如清除数据、卸载应用、支付）。',
  '4. 完成后用与用户相同的语言简短总结做了什么。',
].join('\n');

export function createOpenAIAgentProvider(
  config: AgentProviderConfig,
  fetchImpl: typeof fetch = fetch,
): AgentProvider {
  return {
    handlesToolExecution: true,
    async *run({ userMessage, signal, observation, executeTool, getObservation }) {
      if (!config.apiKey) {
        yield textEvent(
          '未配置 AI API Key。请点击左下角设置按钮，填写 API Key、Base URL 和模型名称。',
        );
        return;
      }

      const messages: ChatMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        userMessageWithObservation(userMessage, observation),
      ];

      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        if (signal.aborted) return;

        let reply: { content?: string | null; tool_calls?: ChatToolCall[] };
        try {
          reply = await requestCompletion({ config, messages, signal, fetchImpl });
        } catch (error) {
          if (signal.aborted) return;
          yield textEvent(describeRequestError(error));
          return;
        }

        const content = reply.content?.trim();
        if (content) {
          yield textEvent(content);
        }

        const toolCalls = reply.tool_calls ?? [];
        if (toolCalls.length === 0) {
          return;
        }

        messages.push({
          role: 'assistant',
          content: reply.content ?? null,
          tool_calls: toolCalls,
        });

        for (const toolCall of toolCalls) {
          const parsed = parseToolCall(toolCall);
          if ('error' in parsed) {
            const result: AgentToolResult = {
              ok: false,
              summary: 'Tool call rejected',
              error: parsed.error,
            };
            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: JSON.stringify(result),
            });
            yield { type: 'tool-result', toolCallId: toolCall.id, result };
            return;
          }

          yield { type: 'tool-call', toolCall: parsed.toolCall };
          const result = await executeTool(parsed.toolCall);
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(result),
          });
          yield { type: 'tool-result', toolCallId: toolCall.id, result };

          if (!result.ok) {
            return;
          }
        }

        const nextObservation = await getObservation?.();
        if (nextObservation) {
          messages.push(observationMessage(nextObservation));
        }
      }

      yield textEvent('已达到单次任务的最大工具调用轮次上限，已停止继续操作。');
    },
  };
}

async function requestCompletion({
  config,
  messages,
  signal,
  fetchImpl,
}: {
  config: AgentProviderConfig;
  messages: ChatMessage[];
  signal: AbortSignal;
  fetchImpl: typeof fetch;
}) {
  const response = await fetchImpl(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      tools: TOOL_DEFINITIONS,
      tool_choice: 'auto',
    }),
    signal,
  });

  const rawBody = await response.text();
  let payload: ChatCompletionResponse = {};
  try {
    payload = rawBody ? (JSON.parse(rawBody) as ChatCompletionResponse) : {};
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const detail = payload.error?.message ?? rawBody.slice(0, 200) ?? response.statusText;
    throw new Error(`HTTP ${response.status}：${detail}`);
  }

  if (payload.error?.message) {
    throw new Error(payload.error.message);
  }

  const message = payload.choices?.[0]?.message;
  if (!message) {
    throw new Error('模型没有返回任何内容。');
  }

  return message;
}

function parseToolCall(
  toolCall: ChatToolCall,
): { toolCall: PhoneToolCall; error?: undefined } | { error: string; toolCall?: undefined } {
  let args: unknown = {};
  const rawArguments = toolCall.function.arguments;

  if (rawArguments && rawArguments.trim().length > 0) {
    try {
      args = JSON.parse(rawArguments);
    } catch {
      return { error: `工具参数不是合法的 JSON：${rawArguments.slice(0, 120)}` };
    }
  }

  try {
    return {
      toolCall: validatePhoneToolCall({
        id: toolCall.id,
        name: toolCall.function.name,
        arguments: args,
      }),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '工具参数校验失败' };
  }
}

function userMessageWithObservation(
  userMessage: string,
  observation: AgentObservation | undefined,
): ChatMessage {
  if (!observation) {
    return { role: 'user', content: userMessage };
  }

  const text = `用户请求：${userMessage}\n\n${describeObservation(observation)}`;
  if (!observation.screenshotDataUrl) {
    return { role: 'user', content: text };
  }

  return {
    role: 'user',
    content: [
      { type: 'text', text },
      { type: 'image_url', image_url: { url: observation.screenshotDataUrl } },
    ],
  };
}

function observationMessage(observation: AgentObservation): ChatMessage {
  const text = describeObservation(observation);
  if (!observation.screenshotDataUrl) {
    return { role: 'user', content: text };
  }

  return {
    role: 'user',
    content: [
      { type: 'text', text },
      { type: 'image_url', image_url: { url: observation.screenshotDataUrl } },
    ],
  };
}

function describeObservation(observation: AgentObservation): string {
  const lines = [
    '当前设备状态：',
    `- 已连接：${observation.connected ? '是' : '否'}`,
    `- 设备：${observation.deviceLabel ?? '未知'}`,
    `- 画面尺寸：${observation.videoSize ? `${observation.videoSize.width}x${observation.videoSize.height}` : '未知'}`,
  ];

  if (observation.recentLogs.length > 0) {
    lines.push(`- 最近日志：${observation.recentLogs.join(' | ')}`);
  }

  if (observation.screenshotDataUrl) {
    lines.push('- 附带当前屏幕截图，请结合截图判断界面。');
  }

  return lines.join('\n');
}

function describeRequestError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return `请求模型失败：${message}`;
}

function textEvent(content: string): AgentProviderEvent {
  return { type: 'text', content };
}

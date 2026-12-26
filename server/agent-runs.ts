import { randomUUID } from 'node:crypto';
import {
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  createAgentSession,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { createPhoneTools, type BrowserToolRequest, type BrowserToolResult } from './phone-tools';
import { getPiRuntime, resolvePiModel, resolveProjectRoot } from './pi-runtime';

export interface AgentObservationPayload {
  connected: boolean;
  deviceLabel?: string;
  videoSize?: { width: number; height: number };
  screenshotDataUrl?: string;
  recentLogs: string[];
  capturedAt: string;
}

export interface AgentRunRequest {
  conversationId: string;
  userMessage: string;
  observation?: AgentObservationPayload;
  config: {
    model: string;
  };
}

export type AgentRunEvent =
  | { type: 'run-start'; runId: string }
  | { type: 'text'; content: string }
  | {
      type: 'tool-call';
      toolCall: { id: string; name: string; arguments: Record<string, unknown> };
    }
  | { type: 'done' }
  | { type: 'error'; error: string };

const TOOL_RESULT_TIMEOUT_MS = 120_000;

const SYSTEM_PROMPT = [
  '你是 OpenMobile 的 Android 手机操作助手，通过工具调用操作一台通过 USB 连接到浏览器的真机。',
  '规则：',
  '1. 屏幕坐标都是 0-1 的归一化坐标，(0,0) 在左上角。',
  '2. 每步操作后根据工具返回结果和新的屏幕状态确认界面，再决定下一步。',
  '3. 只使用提供给你的手机工具，不要读写文件，也不要执行 shell 命令。',
  '4. 不要执行危险或不可逆的操作（清除数据、卸载应用、支付等）。',
  '5. 完成后用与用户相同的语言简短总结做了什么。',
].join('\n');

interface PendingToolCall {
  resolve: (result: BrowserToolResult) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

class AgentRun {
  readonly id = `run-${randomUUID()}`;
  private pending = new Map<string, PendingToolCall>();
  private closed = false;

  constructor(
    private readonly write: (event: AgentRunEvent) => void,
    private readonly onClose: () => void,
  ) {}

  emit(event: AgentRunEvent) {
    if (this.closed) return;
    this.write(event);
  }

  requestToolResult(request: BrowserToolRequest, signal?: AbortSignal): Promise<BrowserToolResult> {
    if (this.closed) {
      return Promise.resolve({ ok: false, summary: 'Agent run is no longer active' });
    }

    return new Promise<BrowserToolResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.toolCallId);
        reject(new Error(`Tool call ${request.name} timed out waiting for the browser`));
      }, TOOL_RESULT_TIMEOUT_MS);

      const onAbort = () => {
        this.pending.delete(request.toolCallId);
        clearTimeout(timer);
        reject(new Error('Tool call aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      this.pending.set(request.toolCallId, {
        resolve: (result) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
        timer,
      });
    });
  }

  deliverToolResult(toolCallId: string, result: BrowserToolResult) {
    const pending = this.pending.get(toolCallId);
    if (!pending) return false;

    this.pending.delete(toolCallId);
    pending.resolve(result);
    return true;
  }

  close(error?: string) {
    if (this.closed) return;
    this.closed = true;

    for (const [id, pending] of this.pending) {
      this.pending.delete(id);
      pending.reject(new Error('Agent run closed'));
    }

    if (error) {
      this.write({ type: 'error', error });
    }
    this.write({ type: 'done' });
    this.onClose();
  }
}

interface ConversationSession {
  session: AgentSession;
  unsubscribe: () => void;
  modelKey: string;
  activeRun?: AgentRun;
}

const sessions = new Map<string, ConversationSession>();

function modelKeyFor(model: { provider: string; id: string }) {
  return `${model.provider}/${model.id}`;
}

export function getActiveRunId(conversationId: string) {
  return sessions.get(conversationId)?.activeRun?.id;
}

export function cancelRun(conversationId: string) {
  const entry = sessions.get(conversationId);
  if (!entry) return false;

  void entry.session.abort().catch(() => undefined);
  entry.activeRun?.close();
  entry.activeRun = undefined;
  return true;
}

export function resetConversation(conversationId: string) {
  const entry = sessions.get(conversationId);
  if (!entry) return false;

  entry.activeRun?.close();
  entry.unsubscribe();
  entry.session.dispose();
  sessions.delete(conversationId);
  return true;
}

export function deliverToolResult(runId: string, toolCallId: string, result: BrowserToolResult) {
  for (const entry of sessions.values()) {
    if (entry.activeRun?.id === runId) {
      return entry.activeRun.deliverToolResult(toolCallId, result);
    }
  }

  return false;
}

async function getOrCreateSession(conversationId: string, request: AgentRunRequest) {
  const model = resolvePiModel(request.config.model);
  if (!model) {
    throw new Error(
      request.config.model
        ? `未找到模型：${request.config.model}`
        : '没有配置模型，请在设置里填写模型名称。',
    );
  }

  const key = modelKeyFor(model);
  const existing = sessions.get(conversationId);
  if (existing && existing.modelKey === key) {
    return existing;
  }
  if (existing) {
    resetConversation(conversationId);
  }

  const { authStorage, modelRegistry } = getPiRuntime();
  const cwd = resolveProjectRoot();
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: getAgentDir(),
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noContextFiles: true,
    systemPrompt: SYSTEM_PROMPT,
  });
  await resourceLoader.reload();

  const customTools = createPhoneTools(async (toolRequest, signal) => {
    const run = sessions.get(conversationId)?.activeRun;
    if (!run) {
      return { ok: false, summary: 'No active agent run in the browser' };
    }

    return run.requestToolResult(toolRequest, signal);
  });

  const { session } = await createAgentSession({
    cwd,
    agentDir: getAgentDir(),
    authStorage,
    modelRegistry,
    model,
    thinkingLevel: 'off',
    sessionManager: SessionManager.inMemory(),
    settingsManager: SettingsManager.inMemory({
      compaction: { enabled: false },
      retry: { enabled: false },
    }),
    resourceLoader,
    tools: customTools.map((tool) => tool.name),
    customTools,
  });

  const entry: ConversationSession = {
    session,
    unsubscribe: () => undefined,
    modelKey: key,
  };

  let textBuffer = '';
  const flushText = () => {
    const content = textBuffer.trim();
    textBuffer = '';
    if (content) {
      entry.activeRun?.emit({ type: 'text', content });
    }
  };

  entry.unsubscribe = session.subscribe((event) => {
    const run = entry.activeRun;
    if (!run) return;

    if (event.type === 'message_update') {
      const assistantEvent = event.assistantMessageEvent as { type?: string; delta?: string };
      if (assistantEvent?.type === 'text_delta' && typeof assistantEvent.delta === 'string') {
        textBuffer += assistantEvent.delta;
      }
      return;
    }

    if (event.type === 'message_end' && event.message.role === 'assistant') {
      flushText();
      return;
    }

    if (event.type === 'tool_execution_start') {
      flushText();
      run.emit({
        type: 'tool-call',
        toolCall: {
          id: event.toolCallId,
          name: event.toolName,
          arguments: (event.args ?? {}) as Record<string, unknown>,
        },
      });
    }
  });

  sessions.set(conversationId, entry);
  return entry;
}

function buildPrompt(userMessage: string, observation?: AgentObservationPayload) {
  if (!observation) {
    return userMessage;
  }

  const lines = [
    `用户请求：${userMessage}`,
    '',
    '当前设备状态：',
    `- 已连接：${observation.connected ? '是' : '否'}`,
    `- 设备：${observation.deviceLabel ?? '未知'}`,
    `- 画面尺寸：${observation.videoSize ? `${observation.videoSize.width}x${observation.videoSize.height}` : '未知'}`,
  ];
  if (observation.recentLogs?.length) {
    lines.push(`- 最近日志：${observation.recentLogs.join(' | ')}`);
  }
  if (observation.screenshotDataUrl) {
    lines.push('- 附带当前屏幕截图，请结合截图判断界面。');
  }

  return lines.join('\n');
}

function buildImages(observation?: AgentObservationPayload) {
  if (!observation?.screenshotDataUrl) return undefined;
  const match = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(observation.screenshotDataUrl);
  if (!match) return undefined;

  return [{ type: 'image' as const, data: match[2], mimeType: match[1] }];
}

export async function startAgentRun(
  request: AgentRunRequest,
  write: (event: AgentRunEvent) => void,
  onClose: () => void,
) {
  const run = new AgentRun(write, onClose);
  write({ type: 'run-start', runId: run.id });

  try {
    const entry = await getOrCreateSession(request.conversationId, request);
    if (entry.activeRun) {
      entry.activeRun.close();
    }
    entry.activeRun = run;

    const prompt = buildPrompt(request.userMessage, request.observation);
    const images = buildImages(request.observation);

    await entry.session.prompt(prompt, images ? { images } : undefined);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    run.close(message);
    return;
  }

  const entry = sessions.get(request.conversationId);
  if (entry?.activeRun === run) {
    entry.activeRun = undefined;
  }
  run.close();
}

import { validatePhoneToolCall } from '../tools';
import type { PhoneToolCall } from '../tools';
import type { AgentProvider, AgentProviderEvent } from '../runtime';
import type { AgentToolResult } from '../types';
import type { AgentProviderConfig } from './config';

/**
 * Browser side of the Pi agent engine.
 *
 * The Pi SDK runs in the local Node sidecar (`server/`), which calls back into this page for every
 * phone tool: SSE streams text and tool calls down, and tool results are posted back up.
 */

type ServerEvent =
  | { type: 'run-start'; runId: string }
  | { type: 'text'; content: string }
  | {
      type: 'tool-call';
      toolCall: { id: string; name: string; arguments: Record<string, unknown> };
    }
  | { type: 'done' }
  | { type: 'error'; error: string };

const SERVICE_UNAVAILABLE =
  '没有检测到本地 AI 服务（/api/agent/run）。请在本地运行 `vp dev` 或 `vp node server/index.ts` 后再试。';

export function createPiAgentProvider(
  config: AgentProviderConfig,
  fetchImpl: typeof fetch = fetch,
): AgentProvider {
  return {
    handlesToolExecution: true,
    async *run({ userMessage, observation, signal, executeTool, conversationId }) {
      const conversation = conversationId ?? 'default';
      let response: Response;

      try {
        response = await fetchImpl('/api/agent/run', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            conversationId: conversation,
            userMessage,
            observation,
            config: { model: config.model },
          }),
          signal,
        });
      } catch {
        if (signal.aborted) return;
        yield textEvent(SERVICE_UNAVAILABLE);
        return;
      }

      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => '');
        yield textEvent(detail ? `AI 服务返回错误：${detail.slice(0, 200)}` : SERVICE_UNAVAILABLE);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let runId = '';

      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) return;

          buffer += decoder.decode(chunk.value, { stream: true });

          let boundary = buffer.indexOf('\n\n');
          while (boundary >= 0) {
            const rawEvent = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');

            const event = parseServerEvent(rawEvent);
            if (!event) continue;

            if (event.type === 'run-start') {
              runId = event.runId;
              continue;
            }

            if (event.type === 'text') {
              if (event.content.trim()) {
                yield textEvent(event.content);
              }
              continue;
            }

            if (event.type === 'error') {
              yield textEvent(`AI 请求失败：${event.error}`);
              return;
            }

            if (event.type === 'done') {
              return;
            }

            if (event.type === 'tool-call') {
              const parsed = parseToolCall(event.toolCall);

              if ('error' in parsed) {
                const result: AgentToolResult = {
                  ok: false,
                  summary: 'Tool call rejected',
                  error: parsed.error,
                };
                yield { type: 'tool-result', toolCallId: event.toolCall.id, result };
                await postToolResult(fetchImpl, runId, event.toolCall.id, result);
                await cancelRun(fetchImpl, conversation);
                return;
              }

              yield { type: 'tool-call', toolCall: parsed.toolCall };
              const result = await executeTool(parsed.toolCall);
              yield { type: 'tool-result', toolCallId: parsed.toolCall.id, result };
              await postToolResult(fetchImpl, runId, parsed.toolCall.id, result);

              if (!result.ok) {
                await cancelRun(fetchImpl, conversation);
                return;
              }
            }
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        yield textEvent(`AI 连接中断：${message}`);
      } finally {
        void reader.cancel().catch(() => undefined);
      }
    },
  };
}

function parseServerEvent(rawEvent: string): ServerEvent | undefined {
  const data = rawEvent
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('');

  if (!data) return undefined;

  try {
    return JSON.parse(data) as ServerEvent;
  } catch {
    return undefined;
  }
}

function parseToolCall(raw: {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}): { toolCall: PhoneToolCall; error?: undefined } | { error: string; toolCall?: undefined } {
  try {
    return {
      toolCall: validatePhoneToolCall({ id: raw.id, name: raw.name, arguments: raw.arguments }),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '工具参数校验失败' };
  }
}

async function postToolResult(
  fetchImpl: typeof fetch,
  runId: string,
  toolCallId: string,
  result: AgentToolResult,
) {
  await fetchImpl('/api/agent/tool-result', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ runId, toolCallId, result }),
  }).catch(() => undefined);
}

async function cancelRun(fetchImpl: typeof fetch, conversationId: string) {
  await fetchImpl('/api/agent/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId }),
  }).catch(() => undefined);
}

function textEvent(content: string): AgentProviderEvent {
  return { type: 'text', content };
}

import type { AgentApprovalRequest, AgentChatMessage, ToolRisk } from '../types';
import type { AgentProvider, AgentProviderEvent } from '../runtime';
import type { AgentProviderConfig } from './config';
import { getLocale, translate } from '@/i18n';

/**
 * Browser side of the Pi agent engine.
 *
 * The Pi SDK runs in the local Node sidecar (`server/`): it plans with thinking, executes phone
 * tools on this machine through `adb`, and SSE-streams thinking deltas, text deltas, tool steps and
 * approval requests to the page.
 */

type ServerEvent =
  | { type: 'run-start'; runId: string }
  | { type: 'thinking-delta'; content: string }
  | { type: 'text-delta'; content: string }
  | {
      type: 'tool-start';
      toolCall: { id: string; name: string; arguments: Record<string, unknown> };
    }
  | { type: 'tool-end'; toolCallId: string; ok: boolean; summary: string; error?: string }
  | {
      type: 'approval-request';
      requestId: string;
      toolCallId: string;
      tool: { name: string; arguments: Record<string, unknown> };
      risk: ToolRisk;
      summary: string;
    }
  | { type: 'done' }
  | { type: 'error'; error: string };

function serviceUnavailable() {
  return translate('pi.serviceUnavailable');
}

export function createPiAgentProvider(
  config: AgentProviderConfig,
  fetchImpl: typeof fetch = fetch,
): AgentProvider {
  return {
    async *run({ userMessage, deviceSerial, signal, conversationId }) {
      const conversation = conversationId ?? 'default';
      let response: Response;

      try {
        response = await fetchImpl('/api/agent/run', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-openmob-locale': getLocale() },
          body: JSON.stringify({
            conversationId: conversation,
            userMessage,
            deviceSerial,
            config: { model: config.model, approval: config.approval },
          }),
          signal,
        });
      } catch {
        if (signal.aborted) return;
        yield textEvent(serviceUnavailable());
        return;
      }

      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => '');
        yield textEvent(
          detail
            ? translate('pi.serviceError', { detail: detail.slice(0, 200) })
            : serviceUnavailable(),
        );
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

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

            if (event.type === 'run-start' || event.type === 'done') {
              if (event.type === 'done') return;
              continue;
            }

            if (event.type === 'error') {
              yield { type: 'error', error: event.error };
              return;
            }

            if (event.type === 'thinking-delta') {
              yield { type: 'thinking-delta', content: event.content };
              continue;
            }

            if (event.type === 'text-delta') {
              yield { type: 'text-delta', content: event.content };
              continue;
            }

            if (event.type === 'tool-start') {
              yield { type: 'tool-start', toolCall: event.toolCall };
              continue;
            }

            if (event.type === 'tool-end') {
              yield {
                type: 'tool-end',
                toolCallId: event.toolCallId,
                ok: event.ok,
                summary: event.summary,
                error: event.error,
              };
              continue;
            }

            if (event.type === 'approval-request') {
              const request: AgentApprovalRequest = {
                requestId: event.requestId,
                toolCallId: event.toolCallId,
                tool: event.tool,
                risk: event.risk,
                summary: event.summary,
              };
              yield { type: 'approval-request', request };
            }
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        yield textEvent(translate('pi.connectionLost', { message }));
      } finally {
        void reader.cancel().catch(() => undefined);
      }
    },

    async respondApproval(conversationId, requestId, approved) {
      await fetchImpl('/api/agent/approval', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-openmob-locale': getLocale() },
        body: JSON.stringify({ conversationId, requestId, approved }),
      }).catch(() => undefined);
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

export async function fetchConversationHistory(
  conversationId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentChatMessage[]> {
  try {
    const response = await fetchImpl(
      `/api/agent/history?conversationId=${encodeURIComponent(conversationId)}`,
      { headers: { 'x-openmob-locale': getLocale() } },
    );
    if (!response.ok) return [];
    const payload = (await response.json()) as { ok?: boolean; messages?: AgentChatMessage[] };
    return payload.ok && Array.isArray(payload.messages) ? payload.messages : [];
  } catch {
    return [];
  }
}

export async function cancelAgentRun(conversationId: string, fetchImpl: typeof fetch = fetch) {
  await fetchImpl('/api/agent/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-openmob-locale': getLocale() },
    body: JSON.stringify({ conversationId }),
  }).catch(() => undefined);
}

function textEvent(content: string): AgentProviderEvent {
  return { type: 'text-delta', content };
}

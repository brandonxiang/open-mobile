import type { PhoneToolCall } from '../tools';
import type { AgentProvider, AgentProviderEvent } from '../runtime';
import type { AgentObservation, AgentToolResult } from '../types';
import type { AgentProviderConfig } from './config';

export interface ElectronAgentRunRequest {
  userMessage: string;
  observation?: AgentObservation;
  provider: AgentProviderConfig;
}

export interface ElectronAgentRunResponse {
  ok: boolean;
  events?: AgentProviderEvent[];
  error?: string;
}

export type ElectronAgentEvent =
  | { type: 'text'; content: string }
  | { type: 'tool-call'; toolCall: PhoneToolCall }
  | { type: 'tool-result'; toolCallId: string; result: AgentToolResult };
export interface PiPromptResponse {
  ok: boolean;
  prompts: Array<{
    name: string;
    description: string;
    argumentHint?: string;
    filePath?: string;
  }>;
}

declare global {
  interface Window {
    openMobile?: {
      platform: string;
      versions: {
        electron?: string;
      };
      agent?: {
        startRun: (request: ElectronAgentRunRequest) => void;
        cancel: () => void;
        onEvent: (callback: (event: ElectronAgentEvent) => void) => () => void;
        onDone: (callback: (data: object) => void) => () => void;
        onError: (callback: (err: { error: string }) => void) => () => void;
      };
      prompts?: {
        list: () => Promise<PiPromptResponse>;
      };
    };
  }
}

export function createElectronAgentProvider(config: AgentProviderConfig): AgentProvider {
  return {
    handlesToolExecution: true, // Pi AgentSession executes tools in main process
    async *run({ userMessage, observation, signal }) {
      const bridge = window.openMobile?.agent;
      if (!bridge) {
        yield providerUnavailable();
        return;
      }

      const events: (() => void)[] = [];
      const eventQueue: ElectronAgentEvent[] = [];
      let resolveNext: (() => void) | null = null;
      let done = false;
      let error: string | undefined;

      events.push(
        bridge.onEvent((evt: ElectronAgentEvent) => {
          eventQueue.push(evt);
          resolveNext?.();
        }),
      );
      events.push(
        bridge.onDone(() => {
          done = true;
          resolveNext?.();
        }),
      );
      events.push(
        bridge.onError((err: { error: string }) => {
          error = err.error;
          done = true;
          resolveNext?.();
        }),
      );

      signal.addEventListener('abort', () => bridge.cancel(), { once: true });

      bridge.startRun({ userMessage, observation, provider: config });

      try {
        while (!done && !signal.aborted) {
          if (eventQueue.length > 0) {
            const event = eventQueue.shift()!;
            if (event.type === 'tool-call') {
              yield { type: 'tool-call', toolCall: event.toolCall satisfies PhoneToolCall };
            } else if (event.type === 'tool-result') {
              yield { type: 'tool-result', toolCallId: event.toolCallId, result: event.result };
            } else {
              yield event;
            }
          } else {
            await new Promise<void>((r) => {
              resolveNext = r;
            });
          }
        }

        // Drain remaining events
        while (eventQueue.length > 0) {
          const event = eventQueue.shift()!;
          if (event.type === 'tool-call') {
            yield { type: 'tool-call', toolCall: event.toolCall satisfies PhoneToolCall };
          } else if (event.type === 'tool-result') {
            yield { type: 'tool-result', toolCallId: event.toolCallId, result: event.result };
          } else {
            yield event;
          }
        }

        if (error) {
          yield { type: 'text', content: error };
        }
      } finally {
        events.forEach((fn) => fn());
      }
    },
  };
}

function providerUnavailable(): AgentProviderEvent {
  return {
    type: 'text',
    content:
      '当前运行环境没有 Electron AI provider。请用 `vp run electron:dev` 启动，或在 Electron 环境中使用 Pi Agent。',
  };
}

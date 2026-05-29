import type { PhoneToolCall } from '../tools';
import type { AgentProvider, AgentProviderEvent } from '../runtime';
import type { AgentObservation } from '../types';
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
        run: (request: ElectronAgentRunRequest) => Promise<ElectronAgentRunResponse>;
      };
      prompts?: {
        list: () => Promise<PiPromptResponse>;
      };
    };
  }
}

export function createElectronAgentProvider(config: AgentProviderConfig): AgentProvider {
  return {
    async *run({ userMessage, observation, signal }) {
      const bridge = window.openMobile?.agent;
      if (!bridge) {
        yield providerUnavailable();
        return;
      }

      const response = await bridge.run({
        userMessage,
        observation,
        provider: config,
      });

      if (signal.aborted) return;

      if (!response.ok) {
        yield {
          type: 'text',
          content: response.error ?? 'AI provider 调用失败。',
        };
        return;
      }

      for (const event of response.events ?? []) {
        if (signal.aborted) return;
        if (event.type === 'tool-call') {
          yield {
            type: 'tool-call',
            toolCall: event.toolCall satisfies PhoneToolCall,
          };
        } else {
          yield event;
        }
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

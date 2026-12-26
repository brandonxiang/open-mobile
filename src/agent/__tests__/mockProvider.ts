import type { AgentProvider, AgentProviderEvent } from '../runtime';

export type MockAgentStep = AgentProviderEvent;

export function createMockAgentProvider(steps: MockAgentStep[]): AgentProvider {
  return {
    async *run({ signal }) {
      for (const step of steps) {
        if (signal.aborted) return;

        yield step;
      }
    },
  };
}

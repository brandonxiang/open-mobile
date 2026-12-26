import type { AgentProvider, AgentProviderContext, AgentProviderEvent } from '../runtime';

export type MockAgentStep = AgentProviderEvent;

export function createMockAgentProvider(
  steps: MockAgentStep[],
  onContext?: (context: AgentProviderContext) => void,
): AgentProvider {
  return {
    async *run(context) {
      onContext?.(context);
      for (const step of steps) {
        if (context.signal.aborted) return;
        yield step;
      }
    },
  };
}

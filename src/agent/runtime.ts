import type {
  AgentMessage,
  AgentObservation,
  AgentRunStatus,
  AgentTextMessage,
  AgentToolResult,
  AgentToolResultMessage,
} from './types';
import type { PhoneToolCall } from './tools';

export type AgentProviderEvent =
  | {
      type: 'text';
      content: string;
    }
  | {
      type: 'tool-call';
      toolCall: PhoneToolCall;
    };

export interface AgentProviderContext {
  userMessage: string;
  signal: AbortSignal;
  observation?: AgentObservation;
}

export interface AgentProvider {
  run: (context: AgentProviderContext) => AsyncIterable<AgentProviderEvent>;
}

export type AgentRunEvent =
  | {
      type: 'status';
      status: AgentRunStatus;
      message: AgentMessage;
    }
  | {
      type: 'message';
      message: AgentTextMessage;
    }
  | {
      type: 'tool-call';
      message: AgentMessage;
      toolCall: PhoneToolCall;
    }
  | {
      type: 'tool-result';
      message: AgentToolResultMessage;
      result: AgentToolResult;
    };

export interface CreateAgentRunOptions {
  userMessage: string;
  provider: AgentProvider;
  executeTool: (toolCall: PhoneToolCall) => Promise<AgentToolResult>;
  getObservation?: () => Promise<AgentObservation | undefined> | AgentObservation | undefined;
}

export interface AgentRun {
  events: AsyncGenerator<AgentRunEvent>;
  cancel: () => void;
}

export function createAgentRun(options: CreateAgentRunOptions): AgentRun {
  const controller = new AbortController();

  return {
    events: streamAgentRun(options, controller.signal),
    cancel() {
      controller.abort();
    },
  };
}

async function* streamAgentRun(
  { userMessage, provider, executeTool, getObservation }: CreateAgentRunOptions,
  signal: AbortSignal,
): AsyncGenerator<AgentRunEvent> {
  const runId = crypto.randomUUID();
  let toolMessageIndex = 0;

  yield statusEvent('thinking', 'Agent is thinking');

  if (signal.aborted) {
    yield statusEvent('cancelled', 'Agent run cancelled');
    return;
  }

  try {
    const initialObservation = await getObservation?.();

    for await (const event of provider.run({
      userMessage,
      signal,
      observation: initialObservation,
    })) {
      if (signal.aborted) {
        yield statusEvent('cancelled', 'Agent run cancelled');
        return;
      }

      if (event.type === 'text') {
        yield textEvent(event.content);
        continue;
      }

      const toolMessageId = `${runId}-${toolMessageIndex}`;
      toolMessageIndex += 1;

      const toolCallMessage: AgentMessage = {
        id: `message-${toolMessageId}-${event.toolCall.id}`,
        role: 'assistant',
        kind: 'tool-call',
        toolCall: event.toolCall,
      };
      yield {
        type: 'tool-call',
        message: toolCallMessage,
        toolCall: event.toolCall,
      };

      const result = await executeTool(event.toolCall);
      const resultMessage: AgentToolResultMessage = {
        id: `result-${toolMessageId}-${event.toolCall.id}`,
        role: 'tool',
        kind: 'tool-result',
        toolCallId: event.toolCall.id,
        result,
      };
      yield {
        type: 'tool-result',
        message: resultMessage,
        result,
      };

      await getObservation?.();

      if (!result.ok) {
        yield statusEvent('failed', result.error ?? result.summary);
        return;
      }
    }

    yield statusEvent('completed', 'Agent run completed');
  } catch (error) {
    yield statusEvent('failed', error instanceof Error ? error.message : 'Agent run failed');
  }
}

function textEvent(content: string): AgentRunEvent {
  return {
    type: 'message',
    message: {
      id: `assistant-${crypto.randomUUID()}`,
      role: 'assistant',
      kind: 'text',
      content,
    },
  };
}

function statusEvent(status: AgentRunStatus, content: string): AgentRunEvent {
  return {
    type: 'status',
    status,
    message: {
      id: `status-${crypto.randomUUID()}`,
      role: 'system',
      kind: 'status',
      status,
      content,
    },
  };
}

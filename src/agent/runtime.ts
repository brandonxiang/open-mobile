import type {
  AgentMessage,
  AgentObservation,
  AgentRunStatus,
  AgentTextMessage,
  AgentThinkingMessage,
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
    }
  | {
      type: 'thinking';
      content: string;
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
    }
  | {
      type: 'thinking';
      message: AgentThinkingMessage;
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

  yield { type: 'status', status: 'thinking' };

  if (signal.aborted) {
    yield { type: 'status', status: 'cancelled' };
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
        yield { type: 'status', status: 'cancelled' };
        return;
      }

      if (event.type === 'text') {
        yield textEvent(event.content);
        continue;
      }

      if (event.type === 'thinking') {
        yield thinkingEvent(event.content);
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
        yield { type: 'status', status: 'failed' };
        return;
      }
    }

    yield { type: 'status', status: 'completed' };
  } catch (_error) {
    yield { type: 'status', status: 'failed' };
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

function thinkingEvent(content: string): AgentRunEvent {
  return {
    type: 'thinking',
    message: {
      id: `thinking-${crypto.randomUUID()}`,
      role: 'assistant',
      kind: 'thinking',
      content,
    },
  };
}

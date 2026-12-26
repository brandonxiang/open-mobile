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
    }
  | {
      type: 'tool-result';
      toolCallId: string;
      result: AgentToolResult;
    };

export interface AgentProviderContext {
  userMessage: string;
  signal: AbortSignal;
  observation?: AgentObservation;
  /** Browser conversation key; lets the Pi sidecar keep one session per conversation. */
  conversationId?: string;
  /** Runs a phone tool call in the page. Used by providers that own the tool loop. */
  executeTool: (toolCall: PhoneToolCall) => Promise<AgentToolResult>;
  /** Captures a fresh observation between tool calls. */
  getObservation?: () => Promise<AgentObservation | undefined> | AgentObservation | undefined;
}

export interface AgentProvider {
  run: (context: AgentProviderContext) => AsyncIterable<AgentProviderEvent>;
  /** Whether this provider runs the whole tool loop itself (e.g., the browser AI provider).
   *  When false (default), the runtime calls executeTool for each tool-call event. */
  handlesToolExecution?: boolean;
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
    };

export interface CreateAgentRunOptions {
  userMessage: string;
  provider: AgentProvider;
  conversationId?: string;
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
  { userMessage, provider, executeTool, getObservation, conversationId }: CreateAgentRunOptions,
  signal: AbortSignal,
): AsyncGenerator<AgentRunEvent> {
  const runId = crypto.randomUUID();
  let toolMessageIndex = 0;
  const piHandlesTools = provider.handlesToolExecution === true;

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
      conversationId,
      executeTool,
      getObservation,
    })) {
      if (signal.aborted) {
        yield { type: 'status', status: 'cancelled' };
        return;
      }

      if (event.type === 'text') {
        yield textEvent(event.content);
        continue;
      }

      // tool-result: emitted by providers that run the tool loop themselves
      if (event.type === 'tool-result') {
        const trMessageId = `${runId}-${toolMessageIndex}`;
        toolMessageIndex += 1;
        const trMessage: AgentToolResultMessage = {
          id: `result-${trMessageId}-${event.toolCallId}`,
          role: 'tool',
          kind: 'tool-result',
          toolCallId: event.toolCallId,
          result: event.result,
        };
        yield { type: 'tool-result', message: trMessage, result: event.result };
        await getObservation?.();
        if (!event.result.ok) {
          yield { type: 'status', status: 'failed' };
          return;
        }
        continue;
      }

      // tool-call
      const toolMessageId = `${runId}-${toolMessageIndex}`;
      toolMessageIndex += 1;
      const toolCallMessage: AgentMessage = {
        id: `message-${toolMessageId}-${event.toolCall.id}`,
        role: 'assistant',
        kind: 'tool-call',
        toolCall: event.toolCall,
      };
      yield { type: 'tool-call', message: toolCallMessage, toolCall: event.toolCall };

      // If provider handles tools (Pi), result comes as separate event. Otherwise, execute here.
      if (!piHandlesTools) {
        const result = await executeTool(event.toolCall);
        const resultMessage: AgentToolResultMessage = {
          id: `result-${toolMessageId}-${event.toolCall.id}`,
          role: 'tool',
          kind: 'tool-result',
          toolCallId: event.toolCall.id,
          result,
        };
        yield { type: 'tool-result', message: resultMessage, result };
        await getObservation?.();
        if (!result.ok) {
          yield { type: 'status', status: 'failed' };
          return;
        }
      }
    }

    yield { type: 'status', status: 'completed' };
  } catch {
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

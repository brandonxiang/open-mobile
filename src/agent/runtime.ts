import type {
  AgentApprovalRequest,
  AgentChatMessage,
  AgentRunStatus,
  AgentToolCallInfo,
} from './types';
import { translate } from '@/i18n';

export type AgentProviderEvent =
  | { type: 'thinking-delta'; content: string }
  | { type: 'text-delta'; content: string }
  | { type: 'tool-start'; toolCall: AgentToolCallInfo }
  | { type: 'tool-end'; toolCallId: string; ok: boolean; summary: string; error?: string }
  | { type: 'approval-request'; request: AgentApprovalRequest }
  | { type: 'error'; error: string };

export interface AgentProviderContext {
  userMessage: string;
  signal: AbortSignal;
  /** Browser conversation key; lets the Pi sidecar keep one session per conversation. */
  conversationId?: string;
  /** Serial of the device the user connected in the phone pane, if any. */
  deviceSerial?: string;
}

export interface AgentProvider {
  run: (context: AgentProviderContext) => AsyncIterable<AgentProviderEvent>;
  /** Delivers the user's answer to a pending approval request. */
  respondApproval?: (conversationId: string, requestId: string, approved: boolean) => Promise<void>;
}

export type AgentRunEvent =
  | { type: 'status'; status: AgentRunStatus }
  | { type: 'assistant-start'; messageId: string }
  | { type: 'thinking-delta'; content: string }
  | { type: 'text-delta'; content: string }
  | { type: 'tool-start'; toolCall: AgentToolCallInfo }
  | { type: 'tool-end'; toolCallId: string; ok: boolean; summary: string; error?: string }
  | { type: 'approval-request'; request: AgentApprovalRequest }
  | { type: 'error'; error: string };

export interface CreateAgentRunOptions {
  userMessage: string;
  provider: AgentProvider;
  conversationId?: string;
  deviceSerial?: string;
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
  { userMessage, provider, conversationId, deviceSerial }: CreateAgentRunOptions,
  signal: AbortSignal,
): AsyncGenerator<AgentRunEvent> {
  const runId = crypto.randomUUID();
  yield { type: 'status', status: 'thinking' };
  if (signal.aborted) {
    yield { type: 'status', status: 'cancelled' };
    return;
  }

  yield { type: 'assistant-start', messageId: `assistant-${runId}` };
  if (signal.aborted) {
    yield { type: 'status', status: 'cancelled' };
    return;
  }

  try {
    for await (const event of provider.run({
      userMessage,
      signal,
      conversationId,
      deviceSerial,
    })) {
      if (signal.aborted) {
        yield { type: 'status', status: 'cancelled' };
        return;
      }

      switch (event.type) {
        case 'thinking-delta':
        case 'text-delta':
        case 'tool-start':
        case 'tool-end':
          yield event;
          break;
        case 'approval-request':
          yield { type: 'approval-request', request: event.request };
          break;
        case 'error':
          yield { type: 'error', error: event.error };
          yield { type: 'status', status: 'failed' };
          return;
      }
    }

    yield { type: 'status', status: signal.aborted ? 'cancelled' : 'completed' };
  } catch (error) {
    if (signal.aborted) {
      yield { type: 'status', status: 'cancelled' };
      return;
    }
    yield { type: 'error', error: error instanceof Error ? error.message : String(error) };
    yield { type: 'status', status: 'failed' };
  }
}

/** Applies a run event to the UI message list. Pure so it can be unit tested. */
export function applyAgentEvent(
  messages: AgentChatMessage[],
  event: AgentRunEvent,
): AgentChatMessage[] {
  if (event.type === 'assistant-start') {
    if (messages.some((message) => message.id === event.messageId)) return messages;
    return [
      ...messages,
      {
        id: event.messageId,
        role: 'assistant',
        kind: 'assistant',
        thinking: '',
        text: '',
        tools: [],
      },
    ];
  }

  if (
    event.type === 'thinking-delta' ||
    event.type === 'text-delta' ||
    event.type === 'tool-start' ||
    event.type === 'tool-end' ||
    event.type === 'error'
  ) {
    return updateLastAssistant(messages, (message) => applyToAssistant(message, event));
  }

  return messages;
}

type AssistantEvent = Extract<
  AgentRunEvent,
  {
    type: 'thinking-delta' | 'text-delta' | 'tool-start' | 'tool-end' | 'error';
  }
>;

function applyToAssistant(
  message: Extract<AgentChatMessage, { role: 'assistant' }>,
  event: AssistantEvent,
) {
  if (event.type === 'thinking-delta') {
    return { ...message, thinking: message.thinking + event.content };
  }
  if (event.type === 'text-delta') {
    return { ...message, text: message.text + event.content };
  }
  if (event.type === 'error') {
    const prefix = message.text ? `${message.text}\n\n` : '';
    return {
      ...message,
      text: `${prefix}${translate('agent.requestFailed', { error: event.error })}`,
    };
  }
  if (event.type === 'tool-start') {
    const exists = message.tools.some((tool) => tool.id === event.toolCall.id);
    if (exists) return message;
    return {
      ...message,
      tools: [
        ...message.tools,
        {
          id: event.toolCall.id,
          name: event.toolCall.name,
          arguments: event.toolCall.arguments,
          status: 'running' as const,
        },
      ],
    };
  }
  // tool-end
  const hasTool = message.tools.some((tool) => tool.id === event.toolCallId);
  const tools = hasTool
    ? message.tools.map((tool) =>
        tool.id === event.toolCallId
          ? {
              ...tool,
              status: event.ok ? ('done' as const) : ('failed' as const),
              summary: event.error ?? event.summary,
              error: event.error,
            }
          : tool,
      )
    : message.tools;
  return { ...message, tools };
}

function updateLastAssistant(
  messages: AgentChatMessage[],
  update: (message: Extract<AgentChatMessage, { role: 'assistant' }>) => AgentChatMessage,
): AgentChatMessage[] {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== 'assistant') continue;
    return [...messages.slice(0, index), update(message), ...messages.slice(index + 1)];
  }
  return messages;
}

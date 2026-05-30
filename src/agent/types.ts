import type { PhoneToolCall } from './tools';

export type AgentRunStatus =
  | 'idle'
  | 'thinking'
  | 'waiting-for-approval'
  | 'executing-tool'
  | 'cancelled'
  | 'failed'
  | 'completed';

export interface AgentObservation {
  connected: boolean;
  deviceLabel?: string;
  videoSize?: {
    width: number;
    height: number;
  };
  screenshotDataUrl?: string;
  recentLogs: string[];
  capturedAt: string;
}

export interface AgentToolResult {
  ok: boolean;
  summary: string;
  error?: string;
  observation?: AgentObservation;
}

export interface AgentApprovalRequest {
  id: string;
  toolCall: PhoneToolCall;
  reason: string;
  requestedAt: string;
}

export type AgentTextMessage = {
  id: string;
  role: 'user' | 'assistant';
  kind: 'text';
  content: string;
};

export type AgentToolCallMessage = {
  id: string;
  role: 'assistant';
  kind: 'tool-call';
  toolCall: PhoneToolCall;
};

export type AgentToolResultMessage = {
  id: string;
  role: 'tool';
  kind: 'tool-result';
  toolCallId: string;
  result: AgentToolResult;
};

export type AgentStatusMessage = {
  id: string;
  role: 'system';
  kind: 'status';
  status: AgentRunStatus;
  content: string;
};

export type AgentThinkingMessage = {
  id: string;
  role: 'assistant';
  kind: 'thinking';
  content: string;
};

export type AgentMessage =
  | AgentTextMessage
  | AgentToolCallMessage
  | AgentToolResultMessage
  | AgentStatusMessage
  | AgentThinkingMessage;

export type AgentRunStatus =
  | 'idle'
  | 'thinking'
  | 'waiting-for-approval'
  | 'executing-tool'
  | 'cancelled'
  | 'failed'
  | 'completed';

export type ApprovalMode = 'always-ask' | 'auto-safe' | 'full-approve';

export const APPROVAL_MODES: ApprovalMode[] = ['always-ask', 'auto-safe', 'full-approve'];

export const APPROVAL_MODE_LABELS: Record<ApprovalMode, string> = {
  'always-ask': '每次都确认（只读操作除外）',
  'auto-safe': '仅高风险操作确认（默认）',
  'full-approve': '全部自动执行',
};

export type ToolRisk = 'read' | 'interactive' | 'high';

export interface AgentToolCallInfo {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export type AgentToolStatus = 'running' | 'done' | 'failed';

export interface AgentToolStep {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: AgentToolStatus;
  summary?: string;
  error?: string;
}

export interface AgentUserMessage {
  id: string;
  role: 'user';
  kind: 'user';
  content: string;
}

export interface AgentAssistantTurn {
  id: string;
  role: 'assistant';
  kind: 'assistant';
  thinking: string;
  text: string;
  tools: AgentToolStep[];
}

export type AgentChatMessage = AgentUserMessage | AgentAssistantTurn;

export interface AgentApprovalRequest {
  requestId: string;
  toolCallId: string;
  tool: { name: string; arguments: Record<string, unknown> };
  risk: ToolRisk;
  summary: string;
}

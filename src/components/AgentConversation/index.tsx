import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ClearOutlined,
  EditOutlined,
  FormOutlined,
  InfoCircleOutlined,
  LeftSquareOutlined,
  PlusOutlined,
  RightSquareOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Bubble, Sender, Suggestion } from '@ant-design/x';
import type { BubbleItemType } from '@ant-design/x';
import { Button, Space, Tooltip } from 'antd';
import { Alert } from 'antd';
import type { AgentApprovalRequest, AgentRunStatus } from '@/agent/types';

// SuggestionItem 类型来自 @ant-design/x，但 barrel export 未导出，本地定义
interface SuggestionItem {
  label: ReactNode;
  value: string;
  icon?: ReactNode;
  children?: SuggestionItem[];
  description?: ReactNode;
}

// slash 命令建议（由调用方提供，可为空）
export interface PromptTemplate {
  name: string;
  description: string;
  argumentHint?: string;
  filePath?: string;
}

export type ReviewMessage = BubbleItemType & {
  key: string;
  role: 'ai' | 'user';
};

export interface AgentConversationProps {
  messages: ReviewMessage[];
  inputValue: string;
  onInputChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onCancel?: () => void;
  runStatus?: AgentRunStatus;
  pendingApproval?: AgentApprovalRequest;
  onRespondApproval?: (approved: boolean) => void;
  onNewConversation?: () => void;
  onRenameTitle?: () => void;
  onTogglePhonePane?: () => void;
  onToggleSidebar?: () => void;
  phonePaneCollapsed?: boolean;
  prompts?: PromptTemplate[];
  sidebarCollapsed?: boolean;
  title?: string;
  /** Disables the composer, e.g. while a manual memory recording locks this channel. */
  inputDisabled?: boolean;
  agentRecording?: AgentRecordingBarState;
  onStartAgentRecording?: () => void;
  onStopAgentRecording?: () => void;
  onDiscardAgentRecording?: () => void;
}

export interface AgentRecordingBarState {
  active: boolean;
  busy: boolean;
  stepCount: number;
  startDisabled?: boolean;
  lastSaved?: { name: string; stepCount: number };
}

const RISK_LABELS: Record<string, string> = {
  read: '只读',
  interactive: '交互操作',
  high: '高风险',
};

// ---- pi 内置命令 id → icon 映射 ----

const COMMAND_ICONS: Record<string, ReactNode> = {
  '/login': <UserOutlined />,
  '/logout': <UserOutlined />,
  '/model': <SettingOutlined />,
  '/settings': <SettingOutlined />,
  '/new': <PlusOutlined />,
  '/clear': <ClearOutlined />,
  '/name': <FormOutlined />,
  '/session': <InfoCircleOutlined />,
  '/tree': <FormOutlined />,
  '/fork': <FormOutlined />,
  '/clone': <FormOutlined />,
  '/compact': <FormOutlined />,
  '/copy': <FormOutlined />,
  '/export': <FormOutlined />,
  '/share': <FormOutlined />,
  '/reload': <FormOutlined />,
  '/hotkeys': <FormOutlined />,
  '/changelog': <FormOutlined />,
  '/quit': <FormOutlined />,
  '/resume': <FormOutlined />,
  '/scoped-models': <SettingOutlined />,
};

// 需要 UI 拦截的本地命令
const COMMAND_ACTIONS: Record<string, 'submit' | 'clear' | 'new' | 'fill'> = {
  '/new': 'new',
  '/clear': 'clear',
  '/model': 'fill',
  '/name': 'fill',
};

function buildSuggestionItems(prompts: PromptTemplate[], filterText: string): SuggestionItem[] {
  const allItems: SuggestionItem[] = prompts.map((p) => ({
    label: p.argumentHint ? `${p.name} ${p.argumentHint}` : p.name,
    value: p.name,
    description: p.description || (p.filePath ? `来自 ${p.filePath}` : undefined),
    icon: COMMAND_ICONS[p.name] ?? <FormOutlined />,
  }));

  if (!filterText) return allItems;

  const lower = filterText.toLowerCase();
  return allItems.filter((item) => {
    const label = typeof item.label === 'string' ? item.label : '';
    return label.toLowerCase().includes(lower) || item.value.includes(lower);
  });
}

function resolveAction(value: string) {
  if (COMMAND_ACTIONS[value]) {
    return { action: COMMAND_ACTIONS[value], text: value };
  }
  return { action: 'submit' as const, text: value };
}

// ---- 组件 ----

export function AgentConversation({
  messages,
  inputValue,
  onInputChange,
  onSubmit,
  onCancel,
  runStatus = 'idle',
  pendingApproval,
  onRespondApproval,
  onNewConversation,
  onRenameTitle,
  onTogglePhonePane,
  onToggleSidebar,
  phonePaneCollapsed = false,
  prompts = [],
  sidebarCollapsed = false,
  title,
  inputDisabled = false,
  agentRecording,
  onStartAgentRecording,
  onStopAgentRecording,
  onDiscardAgentRecording,
}: AgentConversationProps) {
  const isRunning =
    runStatus === 'thinking' ||
    runStatus === 'executing-tool' ||
    runStatus === 'waiting-for-approval';
  const triggerRef = useRef<((info?: string | false) => void) | null>(null);

  const bubbleRoles = useMemo(
    () => ({
      ai: {
        placement: 'start' as const,
        variant: 'borderless' as const,
        shape: 'corner' as const,
      },
      user: {
        placement: 'end' as const,
        variant: 'filled' as const,
        shape: 'corner' as const,
      },
    }),
    [],
  );

  const handleSuggestionSelect = (value: string, _selectedItems: SuggestionItem[]) => {
    const { action, text } = resolveAction(value);

    switch (action) {
      case 'clear':
        onSubmit('/clear');
        break;
      case 'new':
        onNewConversation?.();
        break;
      case 'submit':
        onSubmit(text);
        break;
      case 'fill':
        onInputChange(text);
        break;
    }
  };

  const handleInputChange = (value: string) => {
    onInputChange(value);

    if (value.startsWith('/')) {
      triggerRef.current?.();
    } else if (!value) {
      triggerRef.current?.(false);
    }
  };

  return (
    <section className="assistant-pane" aria-label="AI review conversation">
      <header className="thread-header">
        {onToggleSidebar ? (
          <Tooltip title={sidebarCollapsed ? '展开会话栏 (⌘B)' : '收起会话栏 (⌘B)'}>
            <button
              type="button"
              className="icon-btn thread-toggle-btn"
              aria-label={sidebarCollapsed ? '展开会话栏' : '收起会话栏'}
              onClick={onToggleSidebar}
            >
              <LeftSquareOutlined />
            </button>
          </Tooltip>
        ) : null}
        <div className="thread-heading">
          <h1 className="thread-title" title={title}>
            {title ?? '新对话'}
          </h1>
          {onRenameTitle ? (
            <Tooltip title="重命名话题">
              <button
                type="button"
                className="icon-btn thread-rename-btn"
                aria-label="重命名话题"
                onClick={onRenameTitle}
              >
                <EditOutlined />
              </button>
            </Tooltip>
          ) : null}
        </div>
        <span className="thread-header-spacer" />
        {onTogglePhonePane ? (
          <Tooltip title={phonePaneCollapsed ? '展开手机面板 (⌘⌥B)' : '收起手机面板 (⌘⌥B)'}>
            <button
              type="button"
              className="icon-btn thread-toggle-btn"
              aria-label={phonePaneCollapsed ? '展开手机面板' : '收起手机面板'}
              onClick={onTogglePhonePane}
            >
              <RightSquareOutlined />
            </button>
          </Tooltip>
        ) : null}
      </header>
      <div className="thread-body">
        <div className="conversation-frame">
          <Bubble.List
            className="conversation-list"
            items={messages}
            role={bubbleRoles}
            autoScroll
          />
        </div>
        {pendingApproval ? (
          <Alert
            className="approval-card"
            type="warning"
            showIcon
            title={`需要你确认：${pendingApproval.summary}`}
            description={
              <div className="approval-detail">
                <span>
                  工具 {pendingApproval.tool.name} · 风险{' '}
                  {RISK_LABELS[pendingApproval.risk] ?? pendingApproval.risk}
                </span>
                <Space size={8}>
                  <Button size="small" type="primary" onClick={() => onRespondApproval?.(true)}>
                    允许执行
                  </Button>
                  <Button size="small" danger onClick={() => onRespondApproval?.(false)}>
                    拒绝
                  </Button>
                </Space>
              </div>
            }
          />
        ) : null}

        {agentRecording ? (
          <div
            className={`record-bar agent-record-bar${agentRecording.active ? ' is-recording' : ''}`}
            role="group"
            aria-label="Agent 录制"
          >
            {agentRecording.active ? (
              <>
                <span className="record-dot" aria-hidden />
                <span className="record-label">Agent 录制中 · {agentRecording.stepCount} 步</span>
                <Button size="small" type="primary" onClick={onStopAgentRecording}>
                  结束录制
                </Button>
                <Button size="small" danger onClick={onDiscardAgentRecording}>
                  丢弃
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="small"
                  onClick={onStartAgentRecording}
                  disabled={agentRecording.startDisabled || agentRecording.busy}
                  loading={agentRecording.busy}
                >
                  开始 Agent 录制
                </Button>
                <span className="record-hint">
                  {agentRecording.lastSaved
                    ? `已保存「${agentRecording.lastSaved.name}」共 ${agentRecording.lastSaved.stepCount} 步`
                    : '记录本轮对话里的手机操作（仅 Agent 来源）'}
                </span>
              </>
            )}
          </div>
        ) : null}

        {prompts.length > 0 ? (
          <Suggestion
            items={(info?: string) => buildSuggestionItems(prompts, info || inputValue)}
            onSelect={handleSuggestionSelect}
          >
            {({ onTrigger, onKeyDown, open: _open }) => {
              triggerRef.current = onTrigger;

              return (
                <Sender
                  className="review-sender"
                  value={inputValue}
                  placeholder={
                    inputDisabled
                      ? '手动录制中，结束录制后才能发送消息'
                      : '输入 / 唤起快捷命令，或直接描述审查目标'
                  }
                  disabled={inputDisabled || undefined}
                  submitType="enter"
                  onChange={handleInputChange}
                  onSubmit={(value) => onSubmit(value)}
                  onCancel={onCancel}
                  loading={isRunning}
                  onKeyDown={onKeyDown}
                  suffix={(_, { components }) => {
                    const ActionButton = isRunning
                      ? components.LoadingButton
                      : components.SendButton;

                    return (
                      <>
                        <components.ClearButton aria-label="清空" />
                        <Tooltip title={isRunning ? '停止当前审查' : '发送给审查助手'}>
                          <ActionButton aria-label={isRunning ? '停止' : '发送'} />
                        </Tooltip>
                      </>
                    );
                  }}
                  autoSize={{ minRows: 2, maxRows: 4 }}
                />
              );
            }}
          </Suggestion>
        ) : (
          <Sender
            className="review-sender"
            value={inputValue}
            placeholder={
              inputDisabled
                ? '手动录制中，结束录制后才能发送消息'
                : '输入审查目标，例如：检查支付页按钮和错误态'
            }
            disabled={inputDisabled || undefined}
            submitType="enter"
            onChange={(value) => onInputChange(value)}
            onSubmit={(value) => onSubmit(value)}
            onCancel={onCancel}
            loading={isRunning}
            suffix={(_, { components }) => {
              const ActionButton = isRunning ? components.LoadingButton : components.SendButton;

              return (
                <>
                  <components.ClearButton aria-label="清空" />
                  <Tooltip title={isRunning ? '停止当前审查' : '发送给审查助手'}>
                    <ActionButton aria-label={isRunning ? '停止' : '发送'} />
                  </Tooltip>
                </>
              );
            }}
            autoSize={{ minRows: 2, maxRows: 4 }}
          />
        )}
      </div>
    </section>
  );
}

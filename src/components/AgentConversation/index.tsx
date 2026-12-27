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
import { useI18n, type MessageKey, type TranslateFn } from '@/i18n';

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

const RISK_KEYS: Record<string, MessageKey> = {
  read: 'agent.risk.read',
  interactive: 'agent.risk.interactive',
  high: 'agent.risk.high',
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

function buildSuggestionItems(
  prompts: PromptTemplate[],
  filterText: string,
  t: TranslateFn,
): SuggestionItem[] {
  const allItems: SuggestionItem[] = prompts.map((p) => ({
    label: p.argumentHint ? `${p.name} ${p.argumentHint}` : p.name,
    value: p.name,
    description:
      p.description || (p.filePath ? t('agent.promptFrom', { path: p.filePath }) : undefined),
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
  const { t } = useI18n();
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
          <Tooltip
            title={
              sidebarCollapsed
                ? t('agent.expandSidebarShortcut')
                : t('agent.collapseSidebarShortcut')
            }
          >
            <button
              type="button"
              className="icon-btn thread-toggle-btn"
              aria-label={sidebarCollapsed ? t('agent.expandSidebar') : t('agent.collapseSidebar')}
              onClick={onToggleSidebar}
            >
              <LeftSquareOutlined />
            </button>
          </Tooltip>
        ) : null}
        <div className="thread-heading">
          <h1 className="thread-title" title={title}>
            {title ?? t('agent.titleFallback')}
          </h1>
          {onRenameTitle ? (
            <Tooltip title={t('agent.renameTopic')}>
              <button
                type="button"
                className="icon-btn thread-rename-btn"
                aria-label={t('agent.renameTopic')}
                onClick={onRenameTitle}
              >
                <EditOutlined />
              </button>
            </Tooltip>
          ) : null}
        </div>
        <span className="thread-header-spacer" />
        {onTogglePhonePane ? (
          <Tooltip
            title={
              phonePaneCollapsed ? t('agent.expandPhoneShortcut') : t('agent.collapsePhoneShortcut')
            }
          >
            <button
              type="button"
              className="icon-btn thread-toggle-btn"
              aria-label={phonePaneCollapsed ? t('agent.expandPhone') : t('agent.collapsePhone')}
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
            title={t('agent.approvalTitle', { summary: pendingApproval.summary })}
            description={
              <div className="approval-detail">
                <span>
                  {t('agent.approvalDetail', {
                    tool: pendingApproval.tool.name,
                    risk: RISK_KEYS[pendingApproval.risk]
                      ? t(RISK_KEYS[pendingApproval.risk]!)
                      : pendingApproval.risk,
                  })}
                </span>
                <Space size={8}>
                  <Button size="small" type="primary" onClick={() => onRespondApproval?.(true)}>
                    {t('agent.approve')}
                  </Button>
                  <Button size="small" danger onClick={() => onRespondApproval?.(false)}>
                    {t('agent.reject')}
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
            aria-label={t('agent.recordingGroup')}
          >
            {agentRecording.active ? (
              <>
                <span className="record-dot" aria-hidden />
                <span className="record-label">
                  {t('agent.recordingActive', { count: agentRecording.stepCount })}
                </span>
                <Button size="small" type="primary" onClick={onStopAgentRecording}>
                  {t('agent.stopRecording')}
                </Button>
                <Button size="small" danger onClick={onDiscardAgentRecording}>
                  {t('agent.discardRecording')}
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
                  {t('agent.startRecording')}
                </Button>
                <span className="record-hint">
                  {agentRecording.lastSaved
                    ? t('agent.recordingSaved', {
                        name: agentRecording.lastSaved.name,
                        count: agentRecording.lastSaved.stepCount,
                      })
                    : t('agent.recordingHint')}
                </span>
              </>
            )}
          </div>
        ) : null}

        {prompts.length > 0 ? (
          <Suggestion
            items={(info?: string) => buildSuggestionItems(prompts, info || inputValue, t)}
            onSelect={handleSuggestionSelect}
          >
            {({ onTrigger, onKeyDown, open: _open }) => {
              triggerRef.current = onTrigger;

              return (
                <Sender
                  className="review-sender"
                  value={inputValue}
                  placeholder={
                    inputDisabled ? t('agent.composerLocked') : t('agent.composerWithPrompts')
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
                        <components.ClearButton aria-label={t('agent.clear')} />
                        <Tooltip title={isRunning ? t('agent.stopRun') : t('agent.sendTo')}>
                          <ActionButton
                            aria-label={isRunning ? t('agent.stop') : t('agent.send')}
                          />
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
            placeholder={inputDisabled ? t('agent.composerLocked') : t('agent.composerPlaceholder')}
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
                  <components.ClearButton aria-label={t('agent.clear')} />
                  <Tooltip title={isRunning ? t('agent.stopRun') : t('agent.sendTo')}>
                    <ActionButton aria-label={isRunning ? t('agent.stop') : t('agent.send')} />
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

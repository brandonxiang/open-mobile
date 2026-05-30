import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ClearOutlined,
  FormOutlined,
  InfoCircleOutlined,
  PlusOutlined,
  RobotOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Bubble, Sender, Suggestion, Think } from '@ant-design/x';
import type { BubbleItemType } from '@ant-design/x';
import { Avatar, Tooltip } from 'antd';
import type { AgentRunStatus } from '@/agent/types';

// SuggestionItem 类型来自 @ant-design/x，但 barrel export 未导出，本地定义
interface SuggestionItem {
  label: ReactNode;
  value: string;
  icon?: ReactNode;
  children?: SuggestionItem[];
  description?: ReactNode;
}

// pi 导出的 prompt template
export interface PiPromptTemplate {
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
  onNewConversation?: () => void;
  prompts?: PiPromptTemplate[];
  thinking?: string | null;
}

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

function buildSuggestionItems(prompts: PiPromptTemplate[], filterText: string): SuggestionItem[] {
  const allItems: SuggestionItem[] = prompts.map((p) => ({
    label: p.argumentHint ? `${p.name} ${p.argumentHint}` : p.name,
    value: p.name,
    description: p.description || (p.filePath ? `来自 ${p.filePath}` : undefined),
    icon: COMMAND_ICONS[p.name] ?? <FormOutlined />,
  }));

  if (!filterText) return allItems;

  const lower = filterText.toLowerCase();
  return allItems.filter(
    (item) => item.label?.toString().toLowerCase().includes(lower) || item.value.includes(lower),
  );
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
  onNewConversation,
  prompts = [],
  thinking = null,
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
        variant: 'shadow' as const,
        shape: 'corner' as const,
        avatar: (
          <Avatar
            className="agent-avatar"
            icon={<RobotOutlined />}
            style={{ backgroundColor: '#18b47d', color: '#ffffff' }}
          />
        ),
      },
      user: {
        placement: 'end' as const,
        variant: 'filled' as const,
        shape: 'corner' as const,
        avatar: (
          <Avatar
            className="user-avatar"
            icon={<UserOutlined />}
            style={{ backgroundColor: '#ffd27a', color: '#4c2c04' }}
          />
        ),
      },
    }),
    [],
  );

  const isThinking = runStatus === 'thinking' && thinking != null;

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
      <div className="conversation-frame">
        {isThinking ? (
          <div className="thinking-panel">
            <Think
              title="深度思考中…"
              loading={true}
              defaultExpanded={true}
            >
              {thinking}
            </Think>
          </div>
        ) : null}
        <Bubble.List className="conversation-list" items={messages} role={bubbleRoles} autoScroll />
      </div>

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
                placeholder="输入 / 唤起快捷命令，或直接描述审查目标"
                submitType="enter"
                onChange={handleInputChange}
                onSubmit={(value) => onSubmit(value)}
                onCancel={onCancel}
                loading={isRunning}
                onKeyDown={onKeyDown}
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
            );
          }}
        </Suggestion>
      ) : (
        <Sender
          className="review-sender"
          value={inputValue}
          placeholder="输入审查目标，例如：检查支付页按钮和错误态"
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
    </section>
  );
}

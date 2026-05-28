import { useMemo } from 'react';
import { ControlOutlined, RobotOutlined, StopOutlined, UserOutlined } from '@ant-design/icons';
import { Bubble, Sender } from '@ant-design/x';
import type { BubbleItemType } from '@ant-design/x';
import { Avatar, Badge, Button, Input, Tooltip } from 'antd';
import type { AgentRunStatus } from '@/agent/types';
import { type AgentProviderConfig } from '@/agent/providers/config';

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
  providerConfig: AgentProviderConfig;
  onProviderConfigChange: (config: AgentProviderConfig) => void;
  runStatus?: AgentRunStatus;
}

export function AgentConversation({
  messages,
  inputValue,
  onInputChange,
  onSubmit,
  onCancel,
  providerConfig,
  onProviderConfigChange,
  runStatus = 'idle',
}: AgentConversationProps) {
  const isRunning =
    runStatus === 'thinking' ||
    runStatus === 'executing-tool' ||
    runStatus === 'waiting-for-approval';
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

  return (
    <section className="assistant-pane" aria-label="AI review conversation">
      <div className="pane-header">
        <div>
          <span className="eyebrow">OpenMobile</span>
          <h1>移动端实时审查台</h1>
        </div>
        <div className="agent-run-actions">
          <Badge status={isRunning ? 'processing' : 'default'} text="Live session" />
          {isRunning && onCancel && (
            <Button
              aria-label="取消当前 agent run"
              icon={<StopOutlined />}
              onClick={onCancel}
              size="small"
            />
          )}
        </div>
      </div>

      <div className="provider-config" aria-label="Agent provider 配置">
        <span className="provider-label">Pi Agent</span>
        <Input
          aria-label="AI model"
          placeholder="claude-sonnet-4-5"
          value={providerConfig.model}
          onChange={(event) =>
            onProviderConfigChange({ ...providerConfig, model: event.target.value })
          }
        />
        <span className="provider-hint">
          使用 Pi Agent SDK 管理凭据和模型，支持 Anthropic / OpenAI / DeepSeek / GitHub Copilot 等
        </span>
      </div>

      <div className="conversation-frame">
        <Bubble.List className="conversation-list" items={messages} role={bubbleRoles} autoScroll />
      </div>

      <Sender
        className="review-sender"
        value={inputValue}
        placeholder="输入审查目标，例如：检查支付页按钮和错误态"
        submitType="enter"
        onChange={(value) => onInputChange(value)}
        onSubmit={(value) => onSubmit(value)}
        onCancel={onCancel}
        loading={isRunning}
        prefix={<ControlOutlined />}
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
    </section>
  );
}

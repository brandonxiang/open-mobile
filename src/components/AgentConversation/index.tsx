import { useMemo } from 'react';
import {
  BugOutlined,
  CodeOutlined,
  ControlOutlined,
  RadarChartOutlined,
  RobotOutlined,
  SendOutlined,
  StopOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Bubble, Prompts, Sender } from '@ant-design/x';
import type { BubbleItemType, PromptsItemType } from '@ant-design/x';
import { Avatar, Badge, Button, Input, Select, Space, Tooltip } from 'antd';
import type { AgentRunStatus } from '@/agent/types';
import type { AgentProviderConfig } from '@/agent/providers/config';

export type ReviewMessage = BubbleItemType & {
  key: string;
  role: 'ai' | 'user';
};

export interface AgentConversationProps {
  messages: ReviewMessage[];
  inputValue: string;
  onInputChange: (value: string) => void;
  onPromptClick: (event: { data: PromptsItemType }) => void;
  onSubmit: (value: string) => void;
  onCancel?: () => void;
  providerConfig: AgentProviderConfig;
  onProviderConfigChange: (config: AgentProviderConfig) => void;
  runStatus?: AgentRunStatus;
}

const prompts: PromptsItemType[] = [
  {
    key: 'inspect',
    icon: <RadarChartOutlined />,
    label: '开始页面巡检',
    description: '布局、可访问性、控制台',
  },
  {
    key: 'issue',
    icon: <BugOutlined />,
    label: '提炼高风险问题',
    description: '按影响程度排序',
  },
  {
    key: 'action',
    icon: <CodeOutlined />,
    label: '生成修复建议',
    description: '形成可执行任务',
  },
];

export function AgentConversation({
  messages,
  inputValue,
  onInputChange,
  onPromptClick,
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
  const canSubmit = inputValue.trim().length > 0;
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
            style={{ backgroundColor: '#69d5ab', color: '#07120f' }}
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
            style={{ backgroundColor: '#f0b35b', color: '#1f1304' }}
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
        <Select
          aria-label="选择 Agent provider"
          className="provider-select"
          value={providerConfig.kind}
          options={[
            { label: '本地命令', value: 'command' },
            { label: 'OpenAI', value: 'openai' },
          ]}
          onChange={(kind) => onProviderConfigChange({ ...providerConfig, kind })}
        />
        <Input
          aria-label="AI model"
          disabled={providerConfig.kind === 'command'}
          placeholder="gpt-4.1-mini"
          value={providerConfig.model}
          onChange={(event) =>
            onProviderConfigChange({ ...providerConfig, model: event.target.value })
          }
        />
        <span className="provider-hint">
          {providerConfig.kind === 'command'
            ? '不需要 key，规则解析后直接控制手机'
            : 'Key 读取 Electron/Node 环境变量，不进入前端'}
        </span>
      </div>

      <div className="conversation-frame">
        <Bubble.List className="conversation-list" items={messages} role={bubbleRoles} autoScroll />
      </div>

      <Prompts className="prompt-strip" items={prompts} onItemClick={onPromptClick} wrap />

      <Sender
        className="review-sender"
        value={inputValue}
        placeholder="输入审查目标，例如：检查支付页按钮和错误态"
        submitType="enter"
        onChange={onInputChange}
        onSubmit={onSubmit}
        prefix={<ControlOutlined />}
        suffix={
          <Tooltip title="发送给审查助手">
            <SendOutlined />
          </Tooltip>
        }
        autoSize={{ minRows: 2, maxRows: 4 }}
      />

      <div className="conversation-action-row" aria-label="对话操作">
        <Space.Compact>
          <Button aria-label="清空" disabled={!inputValue} onClick={() => onInputChange('')}>
            清空
          </Button>
          {isRunning && onCancel && (
            <Button aria-label="停止" danger icon={<StopOutlined />} onClick={onCancel}>
              停止
            </Button>
          )}
          <Button
            aria-label="发送"
            disabled={!canSubmit}
            icon={<SendOutlined />}
            onClick={() => onSubmit(inputValue)}
            type="primary"
          >
            发送
          </Button>
        </Space.Compact>
      </div>
    </section>
  );
}

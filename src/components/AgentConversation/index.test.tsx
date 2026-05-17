import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { AgentConversation } from './index';
import { DEFAULT_AGENT_PROVIDER_CONFIG } from '@/agent/providers/config';

const baseProps = {
  providerConfig: DEFAULT_AGENT_PROVIDER_CONFIG,
  onProviderConfigChange: vi.fn(),
  onPromptClick: vi.fn(),
  onSubmit: vi.fn(),
};

describe('components/AgentConversation', () => {
  it('renders the existing assistant conversation controls', () => {
    render(
      <AgentConversation
        {...baseProps}
        messages={[
          {
            key: 'intro',
            role: 'ai',
            content: '先连接一台开启 USB 调试的 Android 手机。',
          },
        ]}
        inputValue=""
        onInputChange={vi.fn()}
      />,
    );

    expect(screen.getByText('OpenMobile')).toBeInTheDocument();
    expect(screen.getByText('移动端实时审查台')).toBeInTheDocument();
    expect(screen.getByText('开始页面巡检')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('输入审查目标，例如：检查支付页按钮和错误态'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('选择 Agent provider')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
  });

  it('submits and clears the current chat input from visible buttons', () => {
    const handleInputChange = vi.fn();
    const handleSubmit = vi.fn();

    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue="检查当前页面"
        onInputChange={handleInputChange}
        onSubmit={handleSubmit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(handleSubmit).toHaveBeenCalledWith('检查当前页面');

    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(handleInputChange).toHaveBeenCalledWith('');
  });

  it('shows a stop button while the agent is running', () => {
    const handleCancel = vi.fn();

    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue="继续审查"
        onCancel={handleCancel}
        onInputChange={vi.fn()}
        runStatus="thinking"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '停止' }));
    expect(handleCancel).toHaveBeenCalledOnce();
  });
});

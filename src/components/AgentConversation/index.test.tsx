import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { AgentConversation } from './index';

describe('components/AgentConversation', () => {
  it('renders the existing assistant conversation controls', () => {
    render(
      <AgentConversation
        messages={[
          {
            key: 'intro',
            role: 'ai',
            content: '先连接一台开启 USB 调试的 Android 手机。',
          },
        ]}
        inputValue=""
        onInputChange={vi.fn()}
        onPromptClick={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByText('OpenMobile')).toBeInTheDocument();
    expect(screen.getByText('移动端实时审查台')).toBeInTheDocument();
    expect(screen.getByText('开始页面巡检')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('输入审查目标，例如：检查支付页按钮和错误态'),
    ).toBeInTheDocument();
  });
});

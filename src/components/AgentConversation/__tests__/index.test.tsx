import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { AgentConversation } from '../index';

const baseProps = {
  onSubmit: vi.fn(),
};

describe('components/AgentConversation', () => {
  it('renders the message list and input', () => {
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

    expect(screen.getByText('先连接一台开启 USB 调试的 Android 手机。')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('输入审查目标，例如：检查支付页按钮和错误态'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
  });

  it('locks the composer while a manual recording owns the channel', () => {
    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        inputDisabled
      />,
    );

    const textarea = screen.getByPlaceholderText('手动录制中，结束录制后才能发送消息');
    expect(textarea).toBeDisabled();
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

  it('renders an approval card and reports the decision', () => {
    const handleRespond = vi.fn();

    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        onRespondApproval={handleRespond}
        pendingApproval={{
          requestId: 'approval-1',
          toolCallId: 'call-1',
          tool: { name: 'adbShell', arguments: { command: 'pm uninstall com.foo' } },
          risk: 'high',
          summary: '执行 adb shell：pm uninstall com.foo',
        }}
        runStatus="waiting-for-approval"
      />,
    );

    expect(
      screen.getByText('需要你确认：执行 adb shell：pm uninstall com.foo'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '允许执行' }));
    expect(handleRespond).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: /拒\s*绝/ }));
    expect(handleRespond).toHaveBeenCalledWith(false);
  });

  it('shows the thread title above the conversation and triggers rename', () => {
    const handleRename = vi.fn();

    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        onRenameTitle={handleRename}
        title="检查支付页按钮和错误态"
      />,
    );

    expect(screen.getByRole('heading', { name: '检查支付页按钮和错误态' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重命名话题' }));
    expect(handleRename).toHaveBeenCalledOnce();
  });

  it('starts agent recording and shows the step counter with stop/discard actions', () => {
    const onStartAgentRecording = vi.fn();
    const onStopAgentRecording = vi.fn();
    const onDiscardAgentRecording = vi.fn();

    const { rerender } = render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        agentRecording={{ active: false, busy: false, stepCount: 0 }}
        onStartAgentRecording={onStartAgentRecording}
        onStopAgentRecording={onStopAgentRecording}
        onDiscardAgentRecording={onDiscardAgentRecording}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '开始 Agent 录制' }));
    expect(onStartAgentRecording).toHaveBeenCalledTimes(1);

    rerender(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        agentRecording={{ active: true, busy: false, stepCount: 3 }}
        onStartAgentRecording={onStartAgentRecording}
        onStopAgentRecording={onStopAgentRecording}
        onDiscardAgentRecording={onDiscardAgentRecording}
      />,
    );
    expect(screen.getByText('Agent 录制中 · 3 步')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '结束录制' }));
    fireEvent.click(screen.getByRole('button', { name: /丢\s*弃/ }));
    expect(onStopAgentRecording).toHaveBeenCalledTimes(1);
    expect(onDiscardAgentRecording).toHaveBeenCalledTimes(1);
  });

  it('disables starting an agent recording while the manual recorder owns the channel', () => {
    render(
      <AgentConversation
        {...baseProps}
        messages={[]}
        inputValue=""
        onInputChange={vi.fn()}
        agentRecording={{ active: false, busy: false, stepCount: 0, startDisabled: true }}
      />,
    );

    expect(screen.getByRole('button', { name: '开始 Agent 录制' })).toBeDisabled();
  });
});

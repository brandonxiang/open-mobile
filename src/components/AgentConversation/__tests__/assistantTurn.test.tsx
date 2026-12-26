import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { AssistantTurn } from '../AssistantTurn';
import type { AgentAssistantTurn } from '@/agent/types';

function createMessage(overrides: Partial<AgentAssistantTurn> = {}): AgentAssistantTurn {
  return {
    id: 'assistant-1',
    role: 'assistant',
    kind: 'assistant',
    thinking: '先打开设置，再找 WLAN。',
    text: '已经帮你打开 WLAN 设置页。',
    tools: [
      {
        id: 'call-1',
        name: 'ui',
        arguments: {},
        status: 'done',
        summary: '控件树 5 个节点',
      },
      {
        id: 'call-2',
        name: 'tap',
        arguments: { node: 2 },
        status: 'failed',
        summary: '节点不存在',
        error: '节点不存在',
      },
    ],
    ...overrides,
  };
}

describe('AssistantTurn', () => {
  it('shows the answer and keeps the process collapsed by default', () => {
    render(<AssistantTurn message={createMessage()} />);

    expect(screen.getByText('已经帮你打开 WLAN 设置页。')).toBeInTheDocument();
    const summary = screen.getByText('思考与操作 · 2 步');
    expect(summary).toBeInTheDocument();
    const header = summary.closest('.ant-collapse-header');
    expect(header).toHaveAttribute('aria-expanded', 'false');
  });

  it('expands the process block to reveal thinking and tool steps', () => {
    render(<AssistantTurn message={createMessage()} />);

    const summary = screen.getByText('思考与操作 · 2 步');
    fireEvent.click(summary.closest('.ant-collapse-header')!);

    expect(summary.closest('.ant-collapse-header')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('先打开设置，再找 WLAN。')).toBeInTheDocument();
    expect(screen.getByText('读取控件树')).toBeInTheDocument();
    expect(screen.getByText('控件树 5 个节点')).toBeInTheDocument();
    expect(screen.getByText('点击')).toBeInTheDocument();
    expect(screen.getByText('节点不存在')).toBeInTheDocument();
  });

  it('shows a pending placeholder before any content arrives', () => {
    render(<AssistantTurn message={createMessage({ thinking: '', text: '', tools: [] })} />);
    expect(screen.getByText('…')).toBeInTheDocument();
    expect(screen.queryByText(/思考与操作/)).toBeNull();
  });

  it('marks running tools in the summary', () => {
    render(
      <AssistantTurn
        message={createMessage({
          tools: [{ id: 'call-1', name: 'ui', arguments: {}, status: 'running' }],
        })}
      />,
    );
    expect(screen.getByText('思考与操作 · 1 步（进行中）')).toBeInTheDocument();
  });
});

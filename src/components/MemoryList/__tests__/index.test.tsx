import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Memory } from '../../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../../server/memory/replay-history';
import { MemoryList } from '../index';

function memory(overrides: Partial<Memory> = {}): Memory {
  return {
    id: 'm1',
    name: '每日签到',
    source: 'manual',
    steps: [
      { id: 's1', title: '点击 签到', action: { tool: 'tap', x: 1, y: 2 } },
      { id: 's2', title: '按键 back', action: { tool: 'key', key: 'back' } },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function run(overrides: Partial<ReplayRunResult> = {}): ReplayRunResult {
  return {
    id: 'r1',
    memoryId: 'm1',
    status: 'ok',
    startedAt: '2026-01-02T00:00:00.000Z',
    finishedAt: '2026-01-02T00:00:03.000Z',
    steps: [],
    ...overrides,
  };
}

describe('components/MemoryList', () => {
  it('shows an empty state when there are no memories', () => {
    render(<MemoryList items={[]} onSelect={vi.fn()} />);
    expect(screen.getByText(/还没有记忆/)).toBeInTheDocument();
  });

  it('renders name, source badge, steps, last run and next run', () => {
    render(
      <MemoryList
        items={[
          {
            memory: memory({ nextRunAt: '2026-01-03T01:30:00.000Z' }),
            lastRun: run({ status: 'failed' }),
          },
        ]}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('每日签到')).toBeInTheDocument();
    expect(screen.getByText('手动录制')).toBeInTheDocument();
    expect(screen.getByText('2 步')).toBeInTheDocument();
    expect(screen.getByText('上次失败')).toBeInTheDocument();
    expect(screen.getByText(/下次 /)).toBeInTheDocument();
  });

  it('labels agent memories and memories that never ran', () => {
    render(
      <MemoryList
        items={[{ memory: memory({ id: 'm2', name: 'Agent 流程', source: 'agent' }) }]}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText('Agent 录制')).toBeInTheDocument();
    expect(screen.getByText('未运行')).toBeInTheDocument();
    expect(screen.getByText('未调度')).toBeInTheDocument();
  });

  it('selects a memory on click and marks the active one', () => {
    const onSelect = vi.fn();
    render(
      <MemoryList
        items={[{ memory: memory() }, { memory: memory({ id: 'm2', name: '第二条' }) }]}
        activeId="m2"
        onSelect={onSelect}
      />,
    );

    const second = screen.getByRole('button', { name: /第二条/ });
    expect(second).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByRole('button', { name: /每日签到/ }));
    expect(onSelect).toHaveBeenCalledWith('m1');
  });

  it('renders a compact rail when the sidebar is collapsed', () => {
    const onSelect = vi.fn();
    render(<MemoryList items={[{ memory: memory() }]} collapsed onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: '每日签到' }));
    expect(onSelect).toHaveBeenCalledWith('m1');
  });
});

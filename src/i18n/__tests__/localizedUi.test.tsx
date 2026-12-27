import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { MemoryList } from '@/components/MemoryList';
import type { Memory } from '../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../server/memory/replay-history';
import { setLocale } from '../index';

const memory: Memory = {
  id: 'm1',
  name: '每日签到',
  source: 'manual',
  steps: [{ id: 's1', title: '点击 签到', action: { tool: 'tap', x: 1, y: 2 } }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const failedRun: ReplayRunResult = {
  id: 'r1',
  memoryId: 'm1',
  status: 'failed',
  startedAt: '2026-01-02T00:00:00.000Z',
  finishedAt: '2026-01-02T00:00:01.000Z',
  steps: [],
};

afterEach(() => {
  setLocale('zh', { persist: false });
});

describe('localized UI', () => {
  it('renders Chinese by default and switches to English live', () => {
    render(<MemoryList items={[{ memory, lastRun: failedRun }]} onSelect={() => undefined} />);
    expect(screen.getByText('手动录制')).toBeInTheDocument();
    expect(screen.getByText('1 步')).toBeInTheDocument();
    expect(screen.getByText('上次失败')).toBeInTheDocument();
    expect(screen.getByText('未调度')).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });

    expect(screen.getByText('Manual')).toBeInTheDocument();
    expect(screen.getByText('1 steps')).toBeInTheDocument();
    expect(screen.getByText('Last run failed')).toBeInTheDocument();
    expect(screen.getByText('No schedule')).toBeInTheDocument();
    expect(screen.queryByText('手动录制')).toBeNull();
  });
});

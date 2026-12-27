import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Memory } from '../../../../server/memory/memory-model';
import { RecordingReviewModal } from '../index';

const REL_BOUNDS = { left: 0.1, top: 0.2, right: 0.9, bottom: 0.3 };

function memory(overrides: Partial<Memory> = {}): Memory {
  return {
    id: 'm1',
    name: '手动录制 01-02 03:04',
    source: 'manual',
    steps: [
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: { text: '签到', relBounds: REL_BOUNDS },
      },
      { id: 's2', title: '按键 back', action: { tool: 'key', key: 'back' } },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('components/RecordingReviewModal', () => {
  it('shows the recorded steps and lets the user keep or discard', () => {
    const onConfirm = vi.fn();
    const onDiscard = vi.fn();
    render(<RecordingReviewModal memory={memory()} onConfirm={onConfirm} onDiscard={onDiscard} />);

    expect(screen.getByText('录制完成')).toBeInTheDocument();
    expect(screen.getByText('手动录制 01-02 03:04')).toBeInTheDocument();
    expect(screen.getByText('手动录制')).toBeInTheDocument();
    expect(screen.getByText('2 步')).toBeInTheDocument();
    expect(screen.getByText('1. 点击 签到')).toBeInTheDocument();
    expect(screen.getByText('2. 按键 back')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /丢弃并删除/ }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('warns about steps that may repeat side effects', () => {
    render(
      <RecordingReviewModal
        memory={memory({
          steps: [
            {
              id: 's1',
              title: '点击 立即支付',
              action: { tool: 'tap', x: 540, y: 600 },
              anchor: { text: '立即支付', relBounds: REL_BOUNDS },
            },
          ],
        })}
        onConfirm={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    expect(screen.getByText(/可能重复产生副作用的步骤/)).toBeInTheDocument();
    expect(screen.getByText(/第 1 步：立即支付（支付）/)).toBeInTheDocument();
  });

  it('notes when nothing was recorded', () => {
    render(
      <RecordingReviewModal
        memory={memory({ steps: [] })}
        onConfirm={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );
    expect(screen.getByText('这次录制没有记录到任何步骤。')).toBeInTheDocument();
  });

  it('renders nothing until a memory is provided', () => {
    render(<RecordingReviewModal memory={undefined} onConfirm={vi.fn()} onDiscard={vi.fn()} />);
    expect(screen.queryByText('这次录制没有记录到任何步骤。')).toBeNull();
    expect(screen.queryByRole('button', { name: '确认保存' })).toBeNull();
  });
});

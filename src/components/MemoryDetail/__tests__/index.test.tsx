import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Memory } from '../../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../../server/memory/replay-history';
import type { ReplayRunSnapshot } from '../../../../server/memory/replay-runs';
import { MemoryDetail } from '../index';

const api = vi.hoisted(() => ({
  deleteMemory: vi.fn(),
  getMemory: vi.fn(),
  listMemoryRuns: vi.fn(),
  renameMemory: vi.fn(),
  replaceMemorySteps: vi.fn(),
  startMemoryRun: vi.fn(),
  getMemoryRun: vi.fn(),
  cancelMemoryRun: vi.fn(),
  updateMemorySchedule: vi.fn(),
}));

vi.mock('@/services/memoryApi', () => api);

function memory(overrides: Partial<Memory> = {}): Memory {
  return {
    id: 'm1',
    name: '每日签到',
    source: 'manual',
    packageName: 'com.demo',
    steps: [
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: {
          id: 'com.demo:id/checkin',
          text: '签到',
          relBounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.3 },
        },
      },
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
    steps: [
      { stepId: 's1', index: 0, title: '点击 签到', status: 'ok', durationMs: 800 },
      { stepId: 's2', index: 1, title: '按键 back', status: 'ok', durationMs: 100 },
    ],
    ...overrides,
  };
}

function finishedSnapshot(result: ReplayRunResult): ReplayRunSnapshot {
  const snapshot: ReplayRunSnapshot = {
    runId: result.id,
    memoryId: result.memoryId,
    status: result.status,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    steps: result.steps,
    result,
  };
  if (result.error) snapshot.error = result.error;
  return snapshot;
}

async function confirmPopconfirmDelete() {
  const button = await waitFor(() => {
    const match = screen
      .getAllByRole('button', { name: /删\s*除/ })
      .find((item) => item.closest('.ant-popconfirm'));
    if (!match) throw new Error('popconfirm not open');
    return match;
  });
  fireEvent.click(button);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getMemory.mockResolvedValue(memory());
  api.listMemoryRuns.mockResolvedValue([]);
  api.startMemoryRun.mockImplementation(async () => finishedSnapshot(run()));
  api.getMemoryRun.mockResolvedValue(finishedSnapshot(run()));
  api.cancelMemoryRun.mockResolvedValue(undefined);
  api.updateMemorySchedule.mockImplementation(async (_id: string, schedule) =>
    memory({ schedule }),
  );
  api.renameMemory.mockImplementation(async (_id: string, name: string) => memory({ name }));
  api.replaceMemorySteps.mockImplementation(async (_id: string, steps) => memory({ steps }));
  api.deleteMemory.mockResolvedValue(true);
});

describe('components/MemoryDetail', () => {
  it('loads and renders steps, schedule state and empty history', async () => {
    api.getMemory.mockResolvedValue(
      memory({
        schedule: { enabled: true, rule: { kind: 'daily', at: '09:00' } },
        nextRunAt: '2026-01-03T09:00:00.000Z',
      }),
    );
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: '每日签到' })).toBeInTheDocument();
    expect(screen.getByText('手动录制')).toBeInTheDocument();
    expect(screen.getByText('动作列表（2 步）')).toBeInTheDocument();
    expect(screen.getByText('点击 签到')).toBeInTheDocument();
    expect(screen.getByText('按键 back')).toBeInTheDocument();
    expect(screen.getByText(/当前：每天 09:00/)).toBeInTheDocument();
    expect(screen.getByText('还没有运行记录。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回记忆列表' })).toBeInTheDocument();
  });

  it('runs the memory and shows a failure panel with screenshot and error', async () => {
    api.startMemoryRun.mockResolvedValue(
      finishedSnapshot(
        run({
          status: 'failed',
          failedStepIndex: 0,
          error: '找不到目标节点：点击 签到',
          screenshotBase64: 'ZmFrZS1wbmc=',
          steps: [
            {
              stepId: 's1',
              index: 0,
              title: '点击 签到',
              status: 'failed',
              durationMs: 500,
              error: '找不到目标节点：点击 签到',
            },
          ],
        }),
      ),
    );
    const onChanged = vi.fn();
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} onChanged={onChanged} />);
    await screen.findByRole('heading', { name: '每日签到' });

    fireEvent.click(screen.getByRole('button', { name: '立即运行' }));

    expect(await screen.findByText(/第 1 步失败：找不到目标节点/)).toBeInTheDocument();
    expect(api.startMemoryRun).toHaveBeenCalledWith('m1', {});
    expect(screen.getByRole('img', { name: '失败时的屏幕截图' })).toHaveAttribute(
      'src',
      'data:image/png;base64,ZmFrZS1wbmc=',
    );
    expect(screen.getByText('运行历史（1）')).toBeInTheDocument();
    expect(screen.getByText('失败（第 1 步）')).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it('retries from the failed step and starts a new recording from the failure panel', async () => {
    api.listMemoryRuns.mockResolvedValue([
      run({
        status: 'failed',
        failedStepIndex: 1,
        error: '找不到目标节点：按键 back',
        steps: [
          { stepId: 's1', index: 0, title: '点击 签到', status: 'ok', durationMs: 300 },
          {
            stepId: 's2',
            index: 1,
            title: '按键 back',
            status: 'failed',
            durationMs: 400,
            error: '找不到目标节点：按键 back',
          },
        ],
      }),
    ]);
    const onRerecord = vi.fn();
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} onRerecord={onRerecord} />);
    await screen.findByRole('heading', { name: '每日签到' });

    api.startMemoryRun.mockResolvedValueOnce(finishedSnapshot(run({ id: 'r2' })));

    fireEvent.click(await screen.findByRole('button', { name: /重\s*录/ }));
    expect(onRerecord).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /重试此步/ }));
    await waitFor(() => expect(api.startMemoryRun).toHaveBeenCalledWith('m1', { fromStep: 1 }));
  });

  it('shows live progress and cancels a running replay', async () => {
    const running: ReplayRunSnapshot = {
      runId: 'run-live',
      memoryId: 'm1',
      status: 'running',
      startedAt: '2026-01-02T00:00:00.000Z',
      currentStepIndex: 0,
      steps: [],
    };
    const doneStep = {
      stepId: 's1',
      index: 0,
      title: '点击 签到',
      status: 'ok' as const,
      durationMs: 300,
    };
    const runningSecond: ReplayRunSnapshot = {
      ...running,
      currentStepIndex: 1,
      steps: [doneStep],
    };
    const cancelledResult = run({
      id: 'run-live',
      status: 'cancelled',
      error: '已取消',
      steps: [doneStep],
    });
    const cancelled: ReplayRunSnapshot = {
      runId: 'run-live',
      memoryId: 'm1',
      status: 'cancelled',
      startedAt: running.startedAt,
      finishedAt: '2026-01-02T00:00:01.000Z',
      steps: [doneStep],
      result: cancelledResult,
      error: '已取消',
    };
    api.startMemoryRun.mockResolvedValueOnce(running);
    api.getMemoryRun.mockResolvedValueOnce(runningSecond).mockResolvedValueOnce(cancelled);

    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} />);
    await screen.findByRole('heading', { name: '每日签到' });

    fireEvent.click(screen.getByRole('button', { name: '立即运行' }));
    expect(await screen.findByText(/正在运行/)).toBeInTheDocument();
    expect(screen.getByText(/已完成 0 步/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '取消运行' }));
    await waitFor(() => expect(api.cancelMemoryRun).toHaveBeenCalledWith('m1', 'run-live'));

    await waitFor(() => expect(screen.getAllByText('已取消').length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(await screen.findByRole('button', { name: '立即运行' })).toBeInTheDocument();
    expect(api.getMemoryRun).toHaveBeenCalledTimes(2);
  }, 8000);

  it('saves a daily schedule edit', async () => {
    api.getMemory.mockResolvedValue(
      memory({ schedule: { enabled: true, rule: { kind: 'daily', at: '09:00' } } }),
    );
    const onChanged = vi.fn();
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} onChanged={onChanged} />);
    await screen.findByRole('heading', { name: '每日签到' });

    const timeInput = screen.getByRole('textbox', { name: '计划时间' });
    fireEvent.change(timeInput, { target: { value: '10:30' } });
    fireEvent.click(screen.getByRole('button', { name: /保存计划/ }));

    await waitFor(() =>
      expect(api.updateMemorySchedule).toHaveBeenCalledWith('m1', {
        enabled: true,
        rule: { kind: 'daily', at: '10:30' },
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('disables a weekly schedule and validates the time format', async () => {
    api.getMemory.mockResolvedValue(
      memory({ schedule: { enabled: true, rule: { kind: 'weekly', days: [1, 3], at: '08:00' } } }),
    );
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} />);
    await screen.findByRole('heading', { name: '每日签到' });

    const timeInput = screen.getByRole('textbox', { name: '计划时间' });
    fireEvent.change(timeInput, { target: { value: '8点' } });
    fireEvent.click(screen.getByRole('button', { name: /保存计划/ }));
    expect(await screen.findByText('计划时间格式应为 HH:mm')).toBeInTheDocument();
    expect(api.updateMemorySchedule).not.toHaveBeenCalled();

    fireEvent.change(timeInput, { target: { value: '08:00' } });
    fireEvent.click(screen.getByRole('switch', { name: '启用计划' }));
    fireEvent.click(screen.getByRole('button', { name: /保存计划/ }));

    await waitFor(() =>
      expect(api.updateMemorySchedule).toHaveBeenCalledWith('m1', {
        enabled: false,
        rule: { kind: 'weekly', days: [1, 3], at: '08:00' },
      }),
    );
  });

  it('renames the memory from the header', async () => {
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} />);
    await screen.findByRole('heading', { name: '每日签到' });

    fireEvent.click(screen.getByRole('button', { name: '重命名记忆' }));
    const input = await screen.findByRole('textbox', { name: '记忆名称' });
    fireEvent.change(input, { target: { value: '每天签到' } });
    fireEvent.click(screen.getByRole('button', { name: /确\s*认/ }));

    await waitFor(() => expect(api.renameMemory).toHaveBeenCalledWith('m1', '每天签到'));
    expect(await screen.findByRole('heading', { name: '每天签到' })).toBeInTheDocument();
  });

  it('deletes the memory after confirmation', async () => {
    const onBack = vi.fn();
    const onChanged = vi.fn();
    render(<MemoryDetail memoryId="m1" onBack={onBack} onChanged={onChanged} />);
    await screen.findByRole('heading', { name: '每日签到' });

    fireEvent.click(screen.getByRole('button', { name: '删除记忆' }));
    await confirmPopconfirmDelete();

    await waitFor(() => expect(api.deleteMemory).toHaveBeenCalledWith('m1'));
    expect(onChanged).toHaveBeenCalled();
    expect(onBack).toHaveBeenCalled();
  });

  it('reorders and removes steps', async () => {
    render(<MemoryDetail memoryId="m1" onBack={vi.fn()} />);
    await screen.findByRole('heading', { name: '每日签到' });

    fireEvent.click(screen.getByRole('button', { name: '上移第 2 步' }));
    await waitFor(() => expect(api.replaceMemorySteps).toHaveBeenCalledTimes(1));
    const reordered = api.replaceMemorySteps.mock.calls[0]?.[1] as Array<{ id: string }>;
    expect(reordered.map((step) => step.id)).toEqual(['s2', 's1']);

    fireEvent.click(screen.getByRole('button', { name: '删除第 1 步' }));
    await confirmPopconfirmDelete();
    await waitFor(() => expect(api.replaceMemorySteps).toHaveBeenCalledTimes(2));
    const removed = api.replaceMemorySteps.mock.calls[1]?.[1] as Array<{ id: string }>;
    expect(removed.map((step) => step.id)).toEqual(['s1']);
  });

  it('navigates back to the memory list', async () => {
    const onBack = vi.fn();
    render(<MemoryDetail memoryId="m1" onBack={onBack} />);
    await screen.findByRole('heading', { name: '每日签到' });
    fireEvent.click(screen.getByRole('button', { name: '返回记忆列表' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

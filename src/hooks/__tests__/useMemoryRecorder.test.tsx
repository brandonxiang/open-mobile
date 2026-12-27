import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useMemoryRecorder } from '../useMemoryRecorder';
import type { Memory, MemoryStepInput } from '../../../server/memory/memory-model';

const api = vi.hoisted(() => ({
  appendMemorySteps: vi.fn(),
  createMemory: vi.fn(),
  deleteMemory: vi.fn(),
  fetchDeviceUi: vi.fn(),
  getMemory: vi.fn(),
  lockMemoryRecording: vi.fn(),
  replaceMemorySteps: vi.fn(),
  unlockMemoryRecording: vi.fn(),
}));

vi.mock('@/services/memoryApi', () => api);

const SCREEN = { width: 1080, height: 2400 };
const VIDEO = { width: 540, height: 1200 };

function memory(overrides: Partial<Memory> = {}): Memory {
  return {
    id: 'mem-1',
    name: '手动录制 01-02 03:04',
    source: 'manual',
    steps: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const NODES = [
  {
    index: 0,
    id: 'com.demo:id/checkin',
    text: '签到',
    className: 'Button',
    bounds: { left: 100, top: 500, right: 980, bottom: 700 },
    clickable: true,
    longClickable: false,
    scrollable: false,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.createMemory.mockResolvedValue(memory());
  api.fetchDeviceUi.mockResolvedValue({ nodes: NODES, packageName: 'com.demo', screen: SCREEN });
  api.appendMemorySteps.mockImplementation(
    async (id: string, _source: unknown, steps: MemoryStepInput[]) =>
      memory({
        id,
        steps: steps.map((step) => ({ id: 's', title: step.title ?? '', action: step.action })),
      }),
  );
  api.deleteMemory.mockResolvedValue(true);
  api.lockMemoryRecording.mockResolvedValue(undefined);
  api.unlockMemoryRecording.mockResolvedValue(undefined);
  api.getMemory.mockResolvedValue(
    memory({
      steps: [{ id: 's-stored', title: '按键 home', action: { tool: 'key', key: 'home' } }],
    }),
  );
  api.replaceMemorySteps.mockImplementation(async (id: string, steps: MemoryStepInput[]) =>
    memory({
      id,
      steps: steps.map((step) => ({ id: 's', title: step.title ?? '', action: step.action })),
    }),
  );
});

function setup(options: { serial?: string; videoSize?: { width: number; height: number } } = {}) {
  const onError = vi.fn();
  const hook = renderHook(() =>
    useMemoryRecorder({
      getSerial: () => options.serial ?? 'serial-1',
      getVideoSize: () => options.videoSize ?? VIDEO,
      onError,
    }),
  );
  return { ...hook, onError };
}

async function startRecording(hook: ReturnType<typeof setup>['result']) {
  await act(async () => {
    await hook.current.start();
  });
  expect(hook.current.status.active).toBe(true);
}

describe('useMemoryRecorder', () => {
  it('refuses to start without a connected device', async () => {
    const onError = vi.fn();
    const hook = renderHook(() =>
      useMemoryRecorder({
        getSerial: () => undefined,
        getVideoSize: () => undefined,
        onError,
      }),
    );
    await act(async () => {
      await hook.result.current.start();
    });
    expect(hook.result.current.status.active).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('连接 Android 设备'));
    expect(api.createMemory).not.toHaveBeenCalled();
  });

  it('creates a manual memory with the foreground package and screen size on start', async () => {
    const { result } = setup();
    await startRecording(result);

    expect(api.createMemory).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'manual',
        packageName: 'com.demo',
        screen: SCREEN,
        device: { serial: 'serial-1' },
      }),
    );
    expect(result.current.status.stepCount).toBe(0);
  });

  it('records a tap with an anchor resolved from the control tree captured before the touch', async () => {
    const { result } = setup();
    await startRecording(result);

    await act(async () => {
      result.current.recordPointer({
        type: 'pointerdown',
        point: { x: 100, y: 300 },
        timeStamp: 1000,
      });
      result.current.recordPointer({
        type: 'pointerup',
        point: { x: 101, y: 301 },
        timeStamp: 1080,
      });
    });

    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(1));
    const [id, source, steps] = api.appendMemorySteps.mock.calls[0] as unknown as [
      string,
      string,
      MemoryStepInput[],
    ];
    expect(id).toBe('mem-1');
    expect(source).toBe('manual');
    expect(steps[0]?.action).toEqual({ tool: 'tap', x: 200, y: 600 });
    expect(steps[0]?.anchor).toMatchObject({ id: 'com.demo:id/checkin', text: '签到' });
    expect(steps[0]?.title).toBe('点击 签到');
    expect(steps[0]?.point).toEqual({ x: 200, y: 600 });
    await waitFor(() => expect(result.current.status.stepCount).toBe(1));
  });

  it('records a long press with a duration and a swipe with start/end points', async () => {
    const { result } = setup();
    await startRecording(result);

    await act(async () => {
      result.current.recordPointer({
        type: 'pointerdown',
        point: { x: 100, y: 300 },
        timeStamp: 1000,
      });
      result.current.recordPointer({
        type: 'pointerup',
        point: { x: 100, y: 300 },
        timeStamp: 1800,
      });
    });
    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(1));
    const longPress = (
      api.appendMemorySteps.mock.calls[0] as unknown as [string, string, MemoryStepInput[]]
    )[2][0];
    expect(longPress?.action).toEqual({ tool: 'tap', x: 200, y: 600, durationMs: 800 });

    await act(async () => {
      result.current.recordPointer({
        type: 'pointerdown',
        point: { x: 270, y: 900 },
        timeStamp: 2000,
      });
      result.current.recordPointer({
        type: 'pointermove',
        point: { x: 270, y: 600 },
        timeStamp: 2200,
      });
      result.current.recordPointer({
        type: 'pointerup',
        point: { x: 270, y: 300 },
        timeStamp: 2400,
      });
    });
    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(2));
    const swipe = (
      api.appendMemorySteps.mock.calls[1] as unknown as [string, string, MemoryStepInput[]]
    )[2][0];
    expect(swipe?.action).toEqual({
      tool: 'swipe',
      fromX: 540,
      fromY: 1800,
      toX: 540,
      toY: 600,
      durationMs: 400,
    });
  });

  it('records key and text steps without an anchor', async () => {
    const { result } = setup();
    await startRecording(result);

    act(() => {
      result.current.recordKey('back');
      result.current.recordText('13800000000');
    });

    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(2));
    const keyStep = (
      api.appendMemorySteps.mock.calls[0] as unknown as [string, string, MemoryStepInput[]]
    )[2][0];
    const textStep = (
      api.appendMemorySteps.mock.calls[1] as unknown as [string, string, MemoryStepInput[]]
    )[2][0];
    expect(keyStep?.action).toEqual({ tool: 'key', key: 'back' });
    expect(keyStep?.anchor).toBeUndefined();
    expect(textStep?.action).toEqual({ tool: 'type', text: '13800000000' });
    expect(textStep?.title).toBe('输入文本「13800000000」');
  });

  it('stops recording, reports the saved summary and ignores later input', async () => {
    const { result } = setup();
    await startRecording(result);
    act(() => {
      result.current.recordKey('home');
    });
    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.stop();
    });
    expect(result.current.status.active).toBe(false);
    expect(result.current.status.lastSaved).toEqual({
      id: 'mem-1',
      name: '手动录制 01-02 03:04',
      stepCount: 1,
    });
    expect(api.lockMemoryRecording).toHaveBeenCalledWith('mem-1', 'serial-1');
    expect(api.unlockMemoryRecording).toHaveBeenCalledWith('mem-1', 'serial-1');

    act(() => {
      result.current.recordKey('back');
    });
    expect(api.appendMemorySteps).toHaveBeenCalledTimes(1);
  });

  it('cleans empty taps and reports the cleaned step count on stop', async () => {
    const { result } = setup();
    await startRecording(result);

    // Tap that hits no node, then a key step.
    api.fetchDeviceUi.mockResolvedValue({ nodes: NODES, packageName: 'com.demo', screen: SCREEN });
    await act(async () => {
      result.current.recordPointer({
        type: 'pointerdown',
        point: { x: 20, y: 20 }, // outside the checkin node
        timeStamp: 1000,
      });
      result.current.recordPointer({
        type: 'pointerup',
        point: { x: 20, y: 20 },
        timeStamp: 1080,
      });
    });
    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.recordKey('home');
    });
    await waitFor(() => expect(api.appendMemorySteps).toHaveBeenCalledTimes(2));

    api.getMemory.mockResolvedValueOnce(
      memory({
        steps: [
          { id: 's-tap', title: '点击 (40, 40)', action: { tool: 'tap', x: 40, y: 40 } },
          { id: 's-key', title: '按键 home', action: { tool: 'key', key: 'home' } },
        ],
      }),
    );

    await act(async () => {
      await result.current.stop();
    });
    expect(api.replaceMemorySteps).toHaveBeenCalledWith('mem-1', [
      expect.objectContaining({ id: 's-key' }),
    ]);
    expect(result.current.status.lastSaved?.stepCount).toBe(1);
  });

  it('drops the new memory and reports the error when the device is busy', async () => {
    const { result, onError } = setup();
    api.lockMemoryRecording.mockRejectedValueOnce(
      new Error('设备 serial-1 正在被 Agent 操作占用，请稍后再试。'),
    );

    await act(async () => {
      await result.current.start();
    });

    expect(api.createMemory).toHaveBeenCalledTimes(1);
    expect(api.deleteMemory).toHaveBeenCalledWith('mem-1');
    expect(result.current.status.active).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Agent 操作占用'));
  });

  it('deletes the memory when the recording is discarded', async () => {
    const { result } = setup();
    await startRecording(result);

    await act(async () => {
      await result.current.discard();
    });
    expect(api.unlockMemoryRecording).toHaveBeenCalledWith('mem-1', 'serial-1');
    expect(api.deleteMemory).toHaveBeenCalledWith('mem-1');
    expect(result.current.status.active).toBe(false);
    expect(result.current.status.lastSaved).toBeUndefined();
  });
});

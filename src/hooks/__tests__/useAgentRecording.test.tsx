import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useAgentRecording } from '../useAgentRecording';

const api = vi.hoisted(() => ({
  getAgentRecording: vi.fn(),
  startAgentRecording: vi.fn(),
  stopAgentRecording: vi.fn(),
  discardAgentRecording: vi.fn(),
}));

vi.mock('@/services/memoryApi', () => api);

beforeEach(() => {
  vi.clearAllMocks();
  api.getAgentRecording.mockResolvedValue({ active: false, stepCount: 0 });
  api.startAgentRecording.mockResolvedValue({
    active: true,
    stepCount: 0,
    memoryId: 'm1',
    memoryName: 'Agent 录制 01-02 03:04',
  });
  api.stopAgentRecording.mockResolvedValue({
    active: false,
    stepCount: 0,
    lastSaved: { id: 'm1', name: 'Agent 录制 01-02 03:04', stepCount: 3 },
  });
  api.discardAgentRecording.mockResolvedValue({ active: false, stepCount: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useAgentRecording', () => {
  it('loads the current recording state for the conversation on mount', async () => {
    api.getAgentRecording.mockResolvedValue({
      active: true,
      stepCount: 4,
      memoryId: 'm1',
      memoryName: 'Agent 录制',
      runId: 'run-1',
    });

    const { result } = renderHook(() => useAgentRecording('conv-1'));
    await waitFor(() => expect(result.current.status.active).toBe(true));
    expect(result.current.status.stepCount).toBe(4);
    expect(result.current.status.memoryName).toBe('Agent 录制');
    expect(api.getAgentRecording).toHaveBeenCalledWith('conv-1');
  });

  it('starts and stops recording through the api', async () => {
    const { result } = renderHook(() => useAgentRecording('conv-1'));
    await waitFor(() => expect(api.getAgentRecording).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.start();
    });
    expect(api.startAgentRecording).toHaveBeenCalledWith('conv-1');
    expect(result.current.status.active).toBe(true);
    expect(result.current.status.memoryId).toBe('m1');

    await act(async () => {
      await result.current.stop();
    });
    expect(api.stopAgentRecording).toHaveBeenCalledWith('conv-1');
    expect(result.current.status.active).toBe(false);
    expect(result.current.status.lastSaved).toEqual({
      id: 'm1',
      name: 'Agent 录制 01-02 03:04',
      stepCount: 3,
    });
  });

  it('discards the recording and surfaces api errors', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useAgentRecording('conv-1', { onError }));
    await waitFor(() => expect(api.getAgentRecording).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await result.current.discard();
    });
    expect(api.discardAgentRecording).toHaveBeenCalledWith('conv-1');
    expect(result.current.status.active).toBe(false);

    api.startAgentRecording.mockRejectedValueOnce(new Error('当前会话已经在录制 Agent 操作'));
    await act(async () => {
      await result.current.start();
    });
    expect(onError).toHaveBeenCalledWith('当前会话已经在录制 Agent 操作');
    expect(result.current.status.busy).toBe(false);
  });

  it('polls while active and picks up auto-finish when the run ends', async () => {
    vi.useFakeTimers();
    api.getAgentRecording.mockResolvedValueOnce({ active: true, stepCount: 1, memoryId: 'm1' });
    api.getAgentRecording.mockResolvedValueOnce({ active: true, stepCount: 2, memoryId: 'm1' });
    api.getAgentRecording.mockResolvedValueOnce({
      active: false,
      stepCount: 0,
      lastSaved: { id: 'm1', name: 'Agent 录制', stepCount: 2 },
    });

    const { result } = renderHook(() => useAgentRecording('conv-1'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status.stepCount).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.status.stepCount).toBe(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.status.active).toBe(false);
    expect(result.current.status.lastSaved?.stepCount).toBe(2);
  });

  it('resets and reloads when switching conversations', async () => {
    api.getAgentRecording.mockResolvedValueOnce({ active: false, stepCount: 0 });
    api.getAgentRecording.mockResolvedValueOnce({
      active: false,
      stepCount: 0,
      lastSaved: { id: 'm2', name: 'Agent 录制 B', stepCount: 1 },
    });

    const { result, rerender } = renderHook(({ id }) => useAgentRecording(id), {
      initialProps: { id: 'conv-1' },
    });
    await waitFor(() => expect(api.getAgentRecording).toHaveBeenCalledWith('conv-1'));

    rerender({ id: 'conv-2' });
    await waitFor(() => expect(api.getAgentRecording).toHaveBeenCalledWith('conv-2'));
    await waitFor(() => expect(result.current.status.lastSaved?.id).toBe('m2'));
  });
});

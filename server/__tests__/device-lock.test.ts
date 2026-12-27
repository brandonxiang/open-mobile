// @vitest-environment node
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  acquireDeviceLock,
  deviceLockKindLabel,
  formatDeviceBusyError,
  getDeviceLock,
  isDeviceLockedByOther,
  releaseDeviceLock,
  resetDeviceLocksForTests,
} from '../device-lock';

afterEach(() => {
  resetDeviceLocksForTests();
});

describe('device lock', () => {
  it('grants the device to one holder and rejects others with the current owner', () => {
    const first = acquireDeviceLock('serial-1', {
      holderId: 'manual-recording:m1',
      kind: 'manual-recording',
      memoryId: 'm1',
    });
    expect(first.ok).toBe(true);
    expect(getDeviceLock('serial-1')).toMatchObject({
      holderId: 'manual-recording:m1',
      kind: 'manual-recording',
      memoryId: 'm1',
    });

    const second = acquireDeviceLock('serial-1', {
      holderId: 'replay:run-1',
      kind: 'replay',
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.current.holderId).toBe('manual-recording:m1');
      expect(formatDeviceBusyError('serial-1', second.current)).toBe(
        '设备 serial-1 正在被手动录制占用，请稍后再试。',
      );
    }
  });

  it('is idempotent for the same holder and independent per device', () => {
    const first = acquireDeviceLock('serial-1', { holderId: 'agent-run:r1', kind: 'agent-run' });
    const again = acquireDeviceLock('serial-1', { holderId: 'agent-run:r1', kind: 'agent-run' });
    expect(first.ok && again.ok).toBe(true);

    const otherDevice = acquireDeviceLock('serial-2', { holderId: 'replay:run-2', kind: 'replay' });
    expect(otherDevice.ok).toBe(true);
    expect(isDeviceLockedByOther('serial-1', 'replay:run-2')).toBe(true);
    expect(isDeviceLockedByOther('serial-1', 'agent-run:r1')).toBe(false);
    expect(isDeviceLockedByOther('serial-3')).toBe(false);
  });

  it('only releases for the owning holder', () => {
    acquireDeviceLock('serial-1', { holderId: 'replay:run-1', kind: 'replay' });
    expect(releaseDeviceLock('serial-1', 'someone-else')).toBe(false);
    expect(getDeviceLock('serial-1')?.holderId).toBe('replay:run-1');

    expect(releaseDeviceLock('serial-1', 'replay:run-1')).toBe(true);
    expect(getDeviceLock('serial-1')).toBeUndefined();
    expect(releaseDeviceLock('serial-1', 'replay:run-1')).toBe(false);

    const next = acquireDeviceLock('serial-1', { holderId: 'scheduled:m1:1', kind: 'scheduled' });
    expect(next.ok).toBe(true);
  });

  it('drops an abandoned manual recording lock after an hour', () => {
    const start = new Date('2026-01-02T00:00:00.000Z');
    acquireDeviceLock(
      'serial-1',
      { holderId: 'manual-recording:m1', kind: 'manual-recording' },
      start,
    );
    const fresh = acquireDeviceLock(
      'serial-1',
      { holderId: 'replay:run-1', kind: 'replay' },
      new Date('2026-01-02T00:30:00.000Z'),
    );
    expect(fresh.ok).toBe(false);

    const stale = acquireDeviceLock(
      'serial-1',
      { holderId: 'replay:run-2', kind: 'replay' },
      new Date('2026-01-02T01:01:00.000Z'),
    );
    expect(stale.ok).toBe(true);
    expect(getDeviceLock('serial-1')?.holderId).toBe('replay:run-2');
  });

  it('labels every lock kind', () => {
    expect(deviceLockKindLabel('replay')).toBe('回放');
    expect(deviceLockKindLabel('scheduled')).toBe('定时任务');
    expect(deviceLockKindLabel('manual-recording')).toBe('手动录制');
    expect(deviceLockKindLabel('agent-run')).toBe('Agent 操作');
  });
});

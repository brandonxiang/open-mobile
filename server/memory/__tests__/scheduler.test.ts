// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import { acquireDeviceLock, resetDeviceLocksForTests } from '../../device/device-lock';
import { createMemory, readMemory, updateMemorySchedule } from '../memory-store';
import type { ReplayRunResult } from '../replay-history';
import { listReplayRuns } from '../replay-history';
import { normalizeSchedule } from '../schedule';
import { createScheduler } from '../scheduler';

let tmpDir: string;
let previousDir: string | undefined;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-scheduler-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
  resetDeviceLocksForTests();
});

afterEach(() => {
  resetDeviceLocksForTests();
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

function createFakeAdb(devices = [{ serial: 'serial-1', state: 'device' as const }]) {
  const commands: string[] = [];
  const shell = vi.fn(async (_serial: string, command: string) => {
    commands.push(command);
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const shellArgs = vi.fn(async (_serial: string, args: string[]) => {
    commands.push(`args:${args.join(' ')}`);
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const adb = {
    listDevices: vi.fn(async () => devices),
    shell,
    shellArgs,
    execOut: vi.fn(async () => Buffer.from('')),
  } as unknown as AdbClient;
  return { adb, commands };
}

function createScheduledMemory(everyMinutes = 5, now = new Date(2026, 0, 5, 8, 0, 0)) {
  const memory = createMemory({
    name: '每日签到',
    source: 'manual',
    steps: [{ action: { tool: 'key', key: 'back' } }],
  });
  updateMemorySchedule(
    memory.id,
    normalizeSchedule({ enabled: true, rule: { kind: 'interval', everyMinutes } }),
    now,
  );
  return memory.id;
}

describe('scheduler', () => {
  it('skips memories that are not due yet and runs them once due', async () => {
    const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
    let clock = start;
    const { adb, commands } = createFakeAdb();
    const memoryId = createScheduledMemory(5, new Date(start));
    const scheduler = createScheduler({ adb, now: () => clock });

    clock = start + 60_000;
    expect(await scheduler.tick()).toEqual([]);
    expect(commands).toEqual([]);

    clock = start + 5 * 60_000 + 1_000;
    const summaries = await scheduler.tick();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ memoryId, memoryName: '每日签到', status: 'ok' });
    expect(commands).toContain('input keyevent KEYCODE_BACK');

    const updated = readMemory(memoryId);
    expect(updated?.nextRunAt).toBe(new Date(clock + 5 * 60_000).toISOString());
    expect(listReplayRuns(memoryId)).toHaveLength(1);
    expect(listReplayRuns(memoryId)[0]?.status).toBe('ok');

    // A second tick at the same instant is a no-op.
    expect(await scheduler.tick()).toEqual([]);
  });

  it('records a failed run when no device is connected', async () => {
    const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
    let clock = start + 6 * 60_000;
    const { adb } = createFakeAdb([]);
    const memoryId = createScheduledMemory(5, new Date(start));
    const scheduler = createScheduler({ adb, now: () => clock });

    const summaries = await scheduler.tick();
    expect(summaries[0]).toMatchObject({
      memoryId,
      status: 'failed',
      error: '设备未连接',
    });

    const runs = listReplayRuns(memoryId);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'failed', error: '设备未连接', steps: [] });

    const updated = readMemory(memoryId);
    expect(updated?.nextRunAt).toBe(new Date(clock + 5 * 60_000).toISOString());
  });

  it('defers a due run while the device is busy and retries on the next tick', async () => {
    const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
    const clock = start + 6 * 60_000;
    const { adb, commands } = createFakeAdb();
    const memoryId = createScheduledMemory(5, new Date(start));
    acquireDeviceLock('serial-1', { holderId: 'agent-run:r1', kind: 'agent-run' });
    const scheduler = createScheduler({ adb, now: () => clock });

    expect(await scheduler.tick()).toEqual([]);
    expect(commands).toEqual([]);
    expect(readMemory(memoryId)?.nextRunAt).toBe(new Date(start + 5 * 60_000).toISOString());

    resetDeviceLocksForTests();
    const summaries = await scheduler.tick();
    expect(summaries[0]).toMatchObject({ memoryId, status: 'ok' });
    expect(commands).toContain('input keyevent KEYCODE_BACK');
  });

  it('does not run memory without a schedule', async () => {
    const now = new Date(2026, 0, 5, 8, 0, 0);
    createMemory({ name: '未调度', source: 'manual' });
    const { adb } = createFakeAdb();
    const scheduler = createScheduler({ adb, now: () => now.getTime() + 10 * 60_000 });

    expect(await scheduler.tick()).toEqual([]);
  });

  it('replays on any ready device when the recorded serial is gone', async () => {
    const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
    const clock = start + 6 * 60_000;
    const { adb, commands } = createFakeAdb([{ serial: 'serial-2', state: 'device' }]);
    const memory = createMemory({
      name: '签到',
      source: 'manual',
      device: { serial: 'serial-1' },
      steps: [{ action: { tool: 'key', key: 'home' } }],
    });
    updateMemorySchedule(
      memory.id,
      normalizeSchedule({ enabled: true, rule: { kind: 'interval', everyMinutes: 5 } }),
      new Date(start),
    );
    const scheduler = createScheduler({ adb, now: () => clock });

    const summaries = await scheduler.tick();
    expect(summaries[0]?.status).toBe('ok');
    expect(commands).toContain('input keyevent KEYCODE_HOME');
  });

  it('does not start the same memory twice while a run is in flight', async () => {
    const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
    const clock = start + 6 * 60_000;
    const { adb } = createFakeAdb();
    const memoryId = createScheduledMemory(5, new Date(start));
    let finishReplay: ((result: ReplayRunResult) => void) | undefined;
    const replay = vi.fn(
      () =>
        new Promise<ReplayRunResult>((resolve) => {
          finishReplay = resolve;
        }),
    );
    const scheduler = createScheduler({ adb, replay, now: () => clock });

    const first = scheduler.runMemory(memoryId);
    await vi.waitFor(() => expect(replay).toHaveBeenCalledTimes(1));
    expect(await scheduler.runMemory(memoryId)).toBeUndefined();

    finishReplay?.({
      id: 'run-1',
      memoryId,
      status: 'ok',
      startedAt: new Date(clock).toISOString(),
      finishedAt: new Date(clock).toISOString(),
      steps: [],
    });
    expect(await first).toMatchObject({ status: 'ok', runId: 'run-1' });
  });

  it('starts and stops its timer', () => {
    const { adb } = createFakeAdb();
    const scheduler = createScheduler({ adb, intervalMs: 60_000 });
    expect(scheduler.isRunning()).toBe(false);
    scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });
});

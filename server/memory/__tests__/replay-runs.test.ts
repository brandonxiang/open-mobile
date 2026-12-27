// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import {
  acquireDeviceLock,
  getDeviceLock,
  resetDeviceLocksForTests,
} from '../../device/device-lock';
import { createMemory, readMemory } from '../memory-store';
import type { Memory } from '../memory-model';
import { listReplayRuns } from '../replay-history';
import {
  cancelReplayRun,
  findActiveRunForMemory,
  getReplayRunSnapshot,
  resetReplayRunsForTests,
  startReplayRun,
} from '../replay-runs';

let tmpDir: string;
let previousDir: string | undefined;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-replay-runs-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
  resetReplayRunsForTests();
  resetDeviceLocksForTests();
});

afterEach(() => {
  resetReplayRunsForTests();
  resetDeviceLocksForTests();
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

function createFakeAdb(onKey?: (command: string) => Promise<void>) {
  const commands: string[] = [];
  const shell = vi.fn(async (_serial: string, command: string) => {
    commands.push(command);
    if (onKey && command.startsWith('input keyevent')) await onKey(command);
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const adb = {
    shell,
    shellArgs: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
    execOut: vi.fn(async () => Buffer.from('')),
  } as unknown as AdbClient;
  return { adb, commands };
}

function createKeyMemory(steps: number): Memory {
  return createMemory({
    name: '两步按键',
    source: 'manual',
    steps: Array.from({ length: steps }, (_, index) => ({
      action: { tool: 'key', key: index === 0 ? 'back' : 'home' },
    })),
  });
}

async function waitForFinished(runId: string, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const snapshot = getReplayRunSnapshot(runId);
    if (snapshot && snapshot.status !== 'running') return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('回放超时未结束');
}

describe('replay run manager', () => {
  it('starts a run in the background, reports progress and persists the result', async () => {
    const { adb, commands } = createFakeAdb();
    const memory = createKeyMemory(2);

    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1' });
    expect(snapshot.status).toBe('running');
    expect(snapshot.memoryId).toBe(memory.id);
    expect(snapshot.runId).toMatch(/^run-/);
    expect(findActiveRunForMemory(memory.id)).toBeDefined();

    const finished = await waitForFinished(snapshot.runId);
    expect(finished.status).toBe('ok');
    expect(finished.currentStepIndex).toBeUndefined();
    expect(finished.steps).toHaveLength(2);
    expect(finished.result?.id).toBe(snapshot.runId);
    expect(finished.finishedAt).toBeTruthy();
    expect(commands).toEqual(['input keyevent KEYCODE_BACK', 'input keyevent KEYCODE_HOME']);

    expect(findActiveRunForMemory(memory.id)).toBeUndefined();
    const history = listReplayRuns(memory.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.id).toBe(snapshot.runId);
    expect(readMemory(memory.id)?.steps).toHaveLength(2);
  });

  it('refuses to start the same memory twice while it is running', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { adb } = createFakeAdb(async (command) => {
      if (command === 'input keyevent KEYCODE_BACK') await gate;
    });
    const memory = createKeyMemory(2);

    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1' });
    expect(() => startReplayRun({ memory, adb, serial: 'serial-1' })).toThrow(/正在回放中/);
    release?.();
    await waitForFinished(snapshot.runId);
  });

  it('cancels a running replay between steps and records it as cancelled', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { adb } = createFakeAdb(async (command) => {
      if (command === 'input keyevent KEYCODE_BACK') await gate;
    });
    const memory = createKeyMemory(2);

    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1' });
    await vi.waitFor(() => expect(findActiveRunForMemory(memory.id)).toBeDefined());
    expect(cancelReplayRun(snapshot.runId)).toBe(true);
    release?.();

    const finished = await waitForFinished(snapshot.runId);
    expect(finished.status).toBe('cancelled');
    expect(finished.error).toBe('已取消');
    expect(finished.steps).toHaveLength(1);
    expect(finished.result?.status).toBe('cancelled');
    expect(listReplayRuns(memory.id)[0]?.status).toBe('cancelled');
  });

  it('releases the device lock when the run finishes and refuses to start on a busy device', async () => {
    const { adb } = createFakeAdb();
    const memory = createKeyMemory(1);

    acquireDeviceLock('serial-1', { holderId: 'manual-recording:m1', kind: 'manual-recording' });
    expect(() => startReplayRun({ memory, adb, serial: 'serial-1' })).toThrow(/正在被手动录制占用/);
    expect(getDeviceLock('serial-1')?.holderId).toBe('manual-recording:m1');

    resetDeviceLocksForTests();
    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1' });
    expect(getDeviceLock('serial-1')?.holderId).toBe(`replay:${snapshot.runId}`);
    await waitForFinished(snapshot.runId);
    expect(getDeviceLock('serial-1')).toBeUndefined();
  });

  it('resumes from a requested step', async () => {
    const { adb, commands } = createFakeAdb();
    const memory = createKeyMemory(2);

    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1', fromStep: 1 });
    const finished = await waitForFinished(snapshot.runId);
    expect(finished.status).toBe('ok');
    expect(finished.steps).toHaveLength(1);
    expect(finished.steps[0]?.index).toBe(1);
    expect(commands).toEqual(['input keyevent KEYCODE_HOME']);
  });

  it('reports unknown runs and refuses cancelling finished ones', async () => {
    expect(getReplayRunSnapshot('run-missing')).toBeUndefined();
    expect(cancelReplayRun('run-missing')).toBe(false);

    const { adb } = createFakeAdb();
    const memory = createKeyMemory(1);
    const snapshot = startReplayRun({ memory, adb, serial: 'serial-1' });
    await waitForFinished(snapshot.runId);
    expect(cancelReplayRun(snapshot.runId)).toBe(false);
    // Finished snapshots stay queryable from memory.
    expect(getReplayRunSnapshot(snapshot.runId)?.status).toBe('ok');
  });
});

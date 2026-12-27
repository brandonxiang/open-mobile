// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import type { Memory, MemoryStep, ScreenSize } from '../memory-model';
import { createMemory } from '../memory-store';
import { replayMemory, waitForStableUi } from '../replay-engine';
import { appendReplayRun, listReplayRuns, MAX_RUN_HISTORY } from '../replay-history';

let tmpDir: string;
let previousDir: string | undefined;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-replay-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
});

afterEach(() => {
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

interface FakeNode {
  id?: string;
  text?: string;
  bounds: [number, number, number, number];
  clickable?: boolean;
}

function dumpXml(nodes: FakeNode[]): string {
  const inner = nodes
    .map((node) => {
      const [left, top, right, bottom] = node.bounds;
      return `<node text="${node.text ?? ''}" resource-id="${node.id ?? ''}" class="android.widget.Button" content-desc="" clickable="${node.clickable === false ? 'false' : 'true'}" bounds="[${left},${top}][${right},${bottom}]" />`;
    })
    .join('');
  return `UI hierchary dumped to: /data/local/tmp/window_dump.xml\n<hierarchy rotation="0">${inner}</hierarchy>`;
}

const CHECKIN_NODE: FakeNode = {
  id: 'com.demo:id/checkin',
  text: '签到',
  bounds: [100, 500, 980, 700],
};

interface FakeAdbOptions {
  screens?: FakeNode[][];
  screen?: ScreenSize;
  foreground?: string;
  launchFails?: boolean;
}

function createFakeAdb(options: FakeAdbOptions = {}) {
  const screen = options.screen ?? { width: 1080, height: 2400 };
  const foreground = options.foreground ?? 'com.demo/.MainActivity';
  const screens =
    options.screens && options.screens.length > 0 ? options.screens : [[CHECKIN_NODE]];
  let dumpIndex = 0;
  const events: string[] = [];

  const shell = vi.fn(async (_serial: string, command: string) => {
    if (command.includes('uiautomator dump')) {
      events.push('dump');
      const nodes = screens[Math.min(dumpIndex, screens.length - 1)] ?? [];
      dumpIndex += 1;
      return { exitCode: 0, stdout: dumpXml(nodes), stderr: '' };
    }
    if (command.includes('wm size')) {
      return {
        exitCode: 0,
        stdout: `Physical size: ${screen.width}x${screen.height}\n`,
        stderr: '',
      };
    }
    if (command.includes('dumpsys activity') || command.includes('dumpsys window')) {
      return {
        exitCode: 0,
        stdout: `topResumedActivity=ActivityRecord{1a2b u0 ${foreground} t5}\n`,
        stderr: '',
      };
    }
    events.push(command);
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const shellArgs = vi.fn(async (_serial: string, args: string[]) => {
    events.push(`args:${args.join(' ')}`);
    if (options.launchFails) {
      return { exitCode: 1, stdout: '', stderr: 'Error: No activities found' };
    }
    return { exitCode: 0, stdout: 'Events injected: 1', stderr: '' };
  });
  const execOut = vi.fn(async () => Buffer.from('fake-png'));
  const adb = { shell, shellArgs, execOut } as unknown as AdbClient;
  return { adb, shell, shellArgs, execOut, events };
}

function memoryWith(steps: MemoryStep[]): Memory {
  return createMemory({
    name: '签到',
    source: 'manual',
    packageName: 'com.demo',
    screen: { width: 1080, height: 2400 },
    steps,
  });
}

function timing() {
  let clock = 0;
  return {
    now: () => clock,
    sleep: vi.fn(async (ms: number) => {
      clock += ms;
    }),
  };
}

const anchorCheckin = {
  id: 'com.demo:id/checkin',
  text: '签到',
  relBounds: { left: 100 / 1080, top: 500 / 2400, right: 980 / 1080, bottom: 700 / 2400 },
};

describe('waitForStableUi', () => {
  it('returns once two consecutive control trees are identical', async () => {
    const first: FakeNode[] = [{ text: '加载中', bounds: [0, 0, 1080, 2400] }];
    const second: FakeNode[] = [{ text: '首页', bounds: [0, 0, 1080, 2400] }];
    const { adb } = createFakeAdb({ screens: [first, second, second] });
    const { now, sleep } = timing();

    const state = await waitForStableUi(adb, 'serial-1', {
      now,
      sleep,
      stableTimeoutMs: 10_000,
      stablePollIntervalMs: 100,
    });

    expect(state.nodes[0]?.text).toBe('首页');
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(100);
  });

  it('gives up after the timeout and returns the last observed state', async () => {
    const changing: FakeNode[][] = [
      [{ text: 'A', bounds: [0, 0, 1080, 2400] }],
      [{ text: 'B', bounds: [0, 0, 1080, 2400] }],
      [{ text: 'C', bounds: [0, 0, 1080, 2400] }],
      [{ text: 'D', bounds: [0, 0, 1080, 2400] }],
    ];
    const { adb } = createFakeAdb({ screens: changing });
    const { now, sleep } = timing();

    const state = await waitForStableUi(adb, 'serial-1', {
      now,
      sleep,
      stableTimeoutMs: 300,
      stablePollIntervalMs: 100,
    });

    expect(state.nodes[0]?.text).toBe('D');
    expect(sleep).toHaveBeenCalledTimes(3);
  });
  it('stops waiting when the abort signal is already fired', async () => {
    const { adb } = createFakeAdb();
    const controller = new AbortController();
    controller.abort();
    await expect(waitForStableUi(adb, 'serial-1', { signal: controller.signal })).rejects.toThrow(
      '已取消',
    );
  });
});

describe('replayMemory', () => {
  it('replays tap, swipe, type and key steps and records the run history', async () => {
    const { adb, events } = createFakeAdb();
    const memory = memoryWith([
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
      },
      {
        id: 's2',
        title: '滑动',
        action: { tool: 'swipe', fromX: 540, fromY: 1800, toX: 540, toY: 600, durationMs: 300 },
      },
      { id: 's3', title: '输入文本', action: { tool: 'type', text: '13800000000' } },
      { id: 's4', title: '按键', action: { tool: 'key', key: 'back' } },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });

    expect(result.status).toBe('ok');
    expect(result.steps).toHaveLength(4);
    expect(result.steps.every((step) => step.status === 'ok')).toBe(true);
    expect(result.steps[0]?.point).toEqual({ x: 540, y: 600 });
    expect(events).toContain('input tap 540 600');
    expect(events).toContain('input swipe 540 1800 540 600 300');
    expect(events).toContain('input text 13800000000');
    expect(events).toContain('input keyevent KEYCODE_BACK');

    const runs = listReplayRuns(memory.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.id).toBe(result.id);
    expect(runs[0]?.status).toBe('ok');
  });

  it('waits for the screen to settle before acting', async () => {
    const { adb, events } = createFakeAdb({
      screens: [[{ text: '加载中', bounds: [0, 0, 1080, 2400] }], [CHECKIN_NODE], [CHECKIN_NODE]],
    });
    const memory = memoryWith([
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
      },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(result.status).toBe('ok');
    // First dump hits the loading screen (no matching node yet); replay keeps polling until the
    // tree is stable, then matches the anchor.
    const dumpsBeforeTap = events.indexOf('input tap 540 600');
    expect(events.slice(0, dumpsBeforeTap).filter((event) => event === 'dump')).toHaveLength(3);
  });

  it('resolves anchors against the current resolution when the device screen changed', async () => {
    const { adb, events } = createFakeAdb({
      screen: { width: 720, height: 1600 },
      screens: [
        [
          {
            id: 'com.demo:id/checkin',
            text: '签到',
            bounds: [67, 333, 653, 467],
          },
        ],
      ],
    });
    const memory = memoryWith([
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
      },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(result.status).toBe('ok');
    expect(result.steps[0]?.point).toEqual({ x: 360, y: 400 });
    expect(events).toContain('input tap 360 400');
  });

  it('falls back to the recorded point scaled to the current screen when no node matches', async () => {
    const { adb, events } = createFakeAdb({
      screen: { width: 720, height: 1600 },
      screens: [[{ text: '别的东西', bounds: [0, 0, 720, 100] }]],
    });
    const memory = memoryWith([
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
        point: { x: 540, y: 600 },
      },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(result.status).toBe('ok');
    expect(result.steps[0]?.point).toEqual({ x: 360, y: 400 });
    expect(events).toContain('input tap 360 400');
  });

  it('stops at the first unresolvable step, keeps a screenshot and skips later steps', async () => {
    const { adb, execOut, events } = createFakeAdb({
      screens: [[{ text: '别的东西', bounds: [0, 0, 1080, 100] }]],
    });
    const memory = memoryWith([
      {
        id: 's1',
        title: '点击 签到',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
      },
      { id: 's2', title: '按键', action: { tool: 'key', key: 'back' } },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });

    expect(result.status).toBe('failed');
    expect(result.failedStepIndex).toBe(0);
    expect(result.error).toMatch(/找不到目标节点/);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.status).toBe('failed');
    expect(result.screenshotBase64).toBe(Buffer.from('fake-png').toString('base64'));
    expect(execOut).toHaveBeenCalledWith('serial-1', 'screencap -p');
    expect(events).not.toContain('input keyevent KEYCODE_BACK');
    expect(listReplayRuns(memory.id)[0]?.status).toBe('failed');
  });

  it('resumes from the requested step and keeps original step indices', async () => {
    const { adb, events } = createFakeAdb();
    const memory = memoryWith([
      { id: 's1', title: '按键 back', action: { tool: 'key', key: 'back' } },
      { id: 's2', title: '按键 home', action: { tool: 'key', key: 'home' } },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, {
      adb,
      serial: 'serial-1',
      now,
      sleep,
      fromStep: 1,
    });

    expect(result.status).toBe('ok');
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.index).toBe(1);
    expect(events).not.toContain('input keyevent KEYCODE_BACK');
    expect(events).toContain('input keyevent KEYCODE_HOME');
  });

  it('launches the recorded app when it is not in the foreground', async () => {
    const { adb, shellArgs, events } = createFakeAdb({ foreground: 'com.other/.Main' });
    const memory = memoryWith([]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });

    expect(result.status).toBe('ok');
    expect(shellArgs).toHaveBeenCalledWith('serial-1', [
      'monkey',
      '-p',
      'com.demo',
      '-c',
      'android.intent.category.LAUNCHER',
      '1',
    ]);
    expect(events).toContain('args:monkey -p com.demo -c android.intent.category.LAUNCHER 1');
  });

  it('does not relaunch the app when it is already in the foreground', async () => {
    const { adb, shellArgs } = createFakeAdb();
    const memory = memoryWith([]);
    const { now, sleep } = timing();

    await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(shellArgs).not.toHaveBeenCalled();
  });

  it('captures a screenshot when the app cannot be launched before any step runs', async () => {
    const { adb, execOut } = createFakeAdb({
      foreground: 'com.other/.Main',
      launchFails: true,
    });
    const memory = memoryWith([]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/设备上没有可启动的应用 com\.demo/);
    expect(execOut).toHaveBeenCalledWith('serial-1', 'screencap -p');
    expect(result.screenshotBase64).toBe(Buffer.from('fake-png').toString('base64'));
  });

  it('fails the step when typed text is not ASCII', async () => {
    const { adb } = createFakeAdb();
    const memory = memoryWith([
      { id: 's1', title: '输入', action: { tool: 'type', text: '中文' } },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, { adb, serial: 'serial-1', now, sleep });
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/ASCII/);
  });

  it('marks the run as cancelled when aborted before any step', async () => {
    const { adb, events } = createFakeAdb();
    const memory = memoryWith([
      { id: 's1', title: '按键 back', action: { tool: 'key', key: 'back' } },
      { id: 's2', title: '按键 home', action: { tool: 'key', key: 'home' } },
    ]);
    const { now, sleep } = timing();
    const controller = new AbortController();
    controller.abort();

    const result = await replayMemory(memory, {
      adb,
      serial: 'serial-1',
      now,
      sleep,
      signal: controller.signal,
    });

    expect(result.status).toBe('cancelled');
    expect(result.error).toBe('已取消');
    expect(result.steps).toEqual([]);
    expect(events).not.toContain('input keyevent KEYCODE_BACK');
    expect(listReplayRuns(memory.id)[0]?.status).toBe('cancelled');
  });

  it('reports progress before and after each step', async () => {
    const { adb } = createFakeAdb();
    const memory = memoryWith([
      { id: 's1', title: '按键 back', action: { tool: 'key', key: 'back' } },
      { id: 's2', title: '按键 home', action: { tool: 'key', key: 'home' } },
    ]);
    const { now, sleep } = timing();
    const progress: Array<{ steps: number; currentStepIndex?: number }> = [];

    const result = await replayMemory(memory, {
      adb,
      serial: 'serial-1',
      now,
      sleep,
      runId: 'run-fixed',
      onProgress: (update) =>
        progress.push({
          steps: update.steps.length,
          ...(update.currentStepIndex !== undefined
            ? { currentStepIndex: update.currentStepIndex }
            : {}),
        }),
    });

    expect(result.id).toBe('run-fixed');
    expect(progress).toEqual([
      { steps: 0, currentStepIndex: 0 },
      { steps: 1, currentStepIndex: 1 },
      { steps: 2 },
    ]);
  });
  it('reports failures in the requested language', async () => {
    const { adb } = createFakeAdb({
      screens: [[{ text: 'something else', bounds: [0, 0, 1080, 100] }]],
    });
    const memory = memoryWith([
      {
        id: 's1',
        title: 'Tap check-in',
        action: { tool: 'tap', x: 540, y: 600 },
        anchor: anchorCheckin,
      },
    ]);
    const { now, sleep } = timing();

    const result = await replayMemory(memory, {
      adb,
      serial: 'serial-1',
      now,
      sleep,
      locale: 'en',
    });

    expect(result.status).toBe('failed');
    expect(result.error).toBe('Target node not found: Tap check-in');
    expect(listReplayRuns(memory.id)[0]?.error).toBe('Target node not found: Tap check-in');
  });
});

describe('replay history', () => {
  it('keeps only the most recent runs, newest first', () => {
    for (let index = 0; index < MAX_RUN_HISTORY + 5; index += 1) {
      appendReplayRun({
        id: `run-${index}`,
        memoryId: 'mem-history',
        status: 'ok',
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:01.000Z',
        steps: [],
      });
    }
    const runs = listReplayRuns('mem-history');
    expect(runs).toHaveLength(MAX_RUN_HISTORY);
    expect(runs[0]?.id).toBe(`run-${MAX_RUN_HISTORY + 4}`);
  });

  it('returns an empty list for unknown or unsafe memory ids', () => {
    expect(listReplayRuns('missing')).toEqual([]);
    expect(listReplayRuns('../escape')).toEqual([]);
    expect(
      appendReplayRun({
        id: 'r1',
        memoryId: '../escape',
        status: 'ok',
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:01.000Z',
        steps: [],
      }),
    ).toEqual([]);
  });
});

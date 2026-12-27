// @vitest-environment node
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import {
  bindAgentRecordingRun,
  discardAgentRecording,
  finishAgentRecordingForRun,
  getAgentRecordingStatus,
  recordAgentToolExecution,
  resetAgentRecordingsForTests,
  startAgentRecording,
  stopAgentRecording,
} from '../agent-recording';
import { readMemory } from '../../memory/memory-store';
import type { ToolExecutionRecord } from '../phone-tools';
import { createAgentMiddleware } from '../../http/routes';
import type { UiNode } from '../../device/ui-tree';

let tmpDir: string;
let previousDir: string | undefined;
let server: http.Server | undefined;

const NODES: UiNode[] = [
  {
    index: 0,
    id: 'com.demo:id/root',
    className: 'FrameLayout',
    bounds: { left: 0, top: 0, right: 1080, bottom: 2400 },
    clickable: false,
    longClickable: false,
    scrollable: false,
  },
  {
    index: 1,
    id: 'com.demo:id/checkin',
    text: '签到',
    className: 'Button',
    bounds: { left: 100, top: 500, right: 980, bottom: 700 },
    clickable: true,
    longClickable: false,
    scrollable: false,
  },
];

const fakeAdb = {
  shell: vi.fn(async () => ({ exitCode: 0, stdout: 'Physical size: 1080x2400\n', stderr: '' })),
} as unknown as AdbClient;

function record(overrides: Partial<ToolExecutionRecord> = {}): ToolExecutionRecord {
  return {
    name: 'tap',
    args: { x: 540, y: 600 },
    nodes: NODES,
    adb: fakeAdb,
    serial: 'serial-1',
    ...overrides,
  };
}

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-agent-recording-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
  resetAgentRecordingsForTests();
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
  resetAgentRecordingsForTests();
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

async function startRouteServer() {
  const middleware = createAgentMiddleware();
  const instance = http.createServer((req, res) => middleware(req, res, () => res.end()));
  await new Promise<void>((resolve) => instance.listen(0, '127.0.0.1', resolve));
  server = instance;
  const port = (instance.address() as { port: number }).port;
  return `http://127.0.0.1:${port}`;
}

describe('agent recording module', () => {
  it('starts a recording bound to the active run and creates an agent memory', () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    expect(memory.source).toBe('agent');
    expect(memory.name).toContain('Agent 录制');
    expect(memory.device).toEqual({ serial: 'serial-1' });

    const status = getAgentRecordingStatus('conv-1');
    expect(status).toMatchObject({
      active: true,
      stepCount: 0,
      runId: 'run-1',
      memoryId: memory.id,
    });
    expect(() => startAgentRecording('conv-1')).toThrow(/已经在录制/);
  });

  it('records tap/swipe/key/type/app-launch steps and skips read-only tools', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });

    await recordAgentToolExecution('conv-1', 'run-1', record());
    await recordAgentToolExecution('conv-1', 'run-1', record({ name: 'ui', args: {} }));
    await recordAgentToolExecution('conv-1', 'run-1', record({ name: 'screenshot', args: {} }));
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'adbShell', args: { command: 'ls' } }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'app', args: { action: 'current' } }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({
        name: 'swipe',
        args: { fromX: 540, fromY: 1800, toX: 540, toY: 600, durationMs: 400 },
      }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'key', args: { key: 'back' } }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'type', args: { text: '13800000000' } }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'app', args: { action: 'launch', packageName: 'com.demo' } }),
    );

    const saved = readMemory(memory.id);
    expect(saved?.steps).toHaveLength(5);
    expect(saved?.steps.every((step) => step.id && step.title)).toBe(true);

    const [tap, swipe, key, type, launch] = saved?.steps ?? [];
    expect(tap?.action).toEqual({ tool: 'tap', x: 540, y: 600 });
    expect(tap?.anchor).toMatchObject({ id: 'com.demo:id/checkin', text: '签到' });
    expect(tap?.title).toBe('点击 签到');
    expect(tap?.point).toEqual({ x: 540, y: 600 });
    expect(swipe?.action).toMatchObject({ tool: 'swipe', fromX: 540, fromY: 1800, toY: 600 });
    expect(swipe?.anchor).toMatchObject({ id: 'com.demo:id/root' });
    expect(key?.action).toEqual({ tool: 'key', key: 'back' });
    expect(key?.anchor).toBeUndefined();
    expect(type?.action).toEqual({ tool: 'type', text: '13800000000' });
    expect(launch?.action).toEqual({ tool: 'app', packageName: 'com.demo' });
    expect(getAgentRecordingStatus('conv-1').stepCount).toBe(5);
  });

  it('resolves the tap point from the node index when the agent taps a node', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ args: { node: 1, durationMs: 700 } }),
    );
    const [step] = readMemory(memory.id)?.steps ?? [];
    expect(step?.action).toEqual({ tool: 'tap', x: 540, y: 600, durationMs: 700 });
    expect(step?.anchor).toMatchObject({ id: 'com.demo:id/checkin' });
  });

  it('ignores tool calls from other runs once bound to one', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await recordAgentToolExecution('conv-1', 'run-2', record());
    expect(readMemory(memory.id)?.steps).toHaveLength(0);
    expect(getAgentRecordingStatus('conv-1').runId).toBe('run-1');
  });

  it('binds a pending recording to the next run and stores its package name', () => {
    const memory = startAgentRecording('conv-1');
    expect(getAgentRecordingStatus('conv-1').runId).toBeUndefined();

    bindAgentRecordingRun('conv-1', 'run-1', 'com.demo');
    expect(getAgentRecordingStatus('conv-1').runId).toBe('run-1');
    expect(readMemory(memory.id)?.packageName).toBe('com.demo');
  });

  it('auto-finishes when its run ends and reports the saved summary', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await recordAgentToolExecution('conv-1', 'run-1', record());

    await finishAgentRecordingForRun('conv-1', 'run-2');
    expect(getAgentRecordingStatus('conv-1').active).toBe(true);

    await finishAgentRecordingForRun('conv-1', 'run-1');
    const status = getAgentRecordingStatus('conv-1');
    expect(status.active).toBe(false);
    expect(status.lastSaved).toEqual({
      id: memory.id,
      name: memory.name,
      stepCount: 1,
    });
  });

  it('stops a recording and returns the saved memory', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await recordAgentToolExecution('conv-1', 'run-1', record());

    const saved = await stopAgentRecording('conv-1');
    expect(saved?.id).toBe(memory.id);
    expect(saved?.steps).toHaveLength(1);
    expect(getAgentRecordingStatus('conv-1').active).toBe(false);
    await expect(stopAgentRecording('conv-1')).rejects.toThrow(/没有进行中/);
  });

  it('cleans empty taps when a recording stops', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ nodes: undefined, args: { x: 5, y: 5 } }),
    );
    await recordAgentToolExecution(
      'conv-1',
      'run-1',
      record({ name: 'key', args: { key: 'back' }, nodes: undefined }),
    );

    const saved = await stopAgentRecording('conv-1');
    expect(saved?.id).toBe(memory.id);
    expect(saved?.steps.map((step) => step.action.tool)).toEqual(['key']);
    expect(getAgentRecordingStatus('conv-1').lastSaved?.stepCount).toBe(1);
  });

  it('discards a recording and deletes its memory', async () => {
    const memory = startAgentRecording('conv-1', {
      activeRun: { runId: 'run-1', serial: 'serial-1' },
    });
    await discardAgentRecording('conv-1');
    expect(readMemory(memory.id)).toBeUndefined();
    expect(getAgentRecordingStatus('conv-1')).toEqual({ active: false, stepCount: 0 });
  });
});

describe('agent recording routes', () => {
  it('starts, reports, stops and discards a recording over HTTP', async () => {
    const baseUrl = await startRouteServer();

    const started = await fetch(`${baseUrl}/api/agent/recording/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-1' }),
    });
    const startedBody = (await started.json()) as {
      ok: boolean;
      recording: { active: boolean; memoryId?: string };
      memory: { id: string; source: string };
    };
    expect(started.status).toBe(200);
    expect(startedBody.recording.active).toBe(true);
    expect(startedBody.memory.source).toBe('agent');

    const status = (await (
      await fetch(`${baseUrl}/api/agent/recording?conversationId=conv-1`)
    ).json()) as { ok: boolean; recording: { active: boolean } };
    expect(status.recording.active).toBe(true);

    const stopped = await fetch(`${baseUrl}/api/agent/recording/stop`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-1' }),
    });
    const stoppedBody = (await stopped.json()) as {
      ok: boolean;
      recording: { active: boolean; lastSaved?: { id: string } };
    };
    expect(stoppedBody.ok).toBe(true);
    expect(stoppedBody.recording.active).toBe(false);
    expect(stoppedBody.recording.lastSaved?.id).toBe(startedBody.memory.id);

    const startAgain = await fetch(`${baseUrl}/api/agent/recording/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-1' }),
    });
    expect(startAgain.status).toBe(200);

    const discarded = await fetch(`${baseUrl}/api/agent/recording/discard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-1' }),
    });
    expect(((await discarded.json()) as { ok: boolean }).ok).toBe(true);
  });

  it('validates the conversation id and reports missing recordings', async () => {
    const baseUrl = await startRouteServer();

    const missing = await fetch(`${baseUrl}/api/agent/recording`);
    expect(missing.status).toBe(400);

    const stopMissing = await fetch(`${baseUrl}/api/agent/recording/stop`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-x' }),
    });
    expect(stopMissing.status).toBe(400);
    expect(((await stopMissing.json()) as { error: string }).error).toMatch(/没有进行中/);
  });
});

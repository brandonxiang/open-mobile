// @vitest-environment node
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import { acquireDeviceLock, resetDeviceLocksForTests } from '../../device/device-lock';
import type { Memory } from '../../memory/memory-model';
import { handleMemoryRequest, isMemoryPath, type MemoryRoutesDeps } from '../memory-routes';
import type { ReplayRunResult } from '../../memory/replay-history';
import { resetReplayRunsForTests } from '../../memory/replay-runs';

let tmpDir: string;
let previousDir: string | undefined;
let server: http.Server | undefined;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), 'openmob-memory-routes-'));
  previousDir = process.env.OPENMOB_MEMORIES_DIR;
  process.env.OPENMOB_MEMORIES_DIR = tmpDir;
  resetReplayRunsForTests();
  resetDeviceLocksForTests();
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
  if (previousDir === undefined) {
    delete process.env.OPENMOB_MEMORIES_DIR;
  } else {
    process.env.OPENMOB_MEMORIES_DIR = previousDir;
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

async function startServer(deps: MemoryRoutesDeps = {}) {
  const instance = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleMemoryRequest(url.pathname, req, res, deps);
  });
  await new Promise<void>((resolve) => instance.listen(0, '127.0.0.1', resolve));
  server = instance;
  const port = (instance.address() as { port: number }).port;
  return `http://127.0.0.1:${port}`;
}

describe('memory routes', () => {
  it('matches the memories path prefix', () => {
    expect(isMemoryPath('/api/memories')).toBe(true);
    expect(isMemoryPath('/api/memories/abc/steps')).toBe(true);
    expect(isMemoryPath('/api/memoriesX')).toBe(false);
    expect(isMemoryPath('/api/agent/run')).toBe(false);
  });

  it('creates, lists, reads and deletes a memory', async () => {
    const baseUrl = await startServer();

    const created = await fetch(`${baseUrl}/api/memories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: '每日签到',
        source: 'manual',
        packageName: 'com.demo',
        screen: { width: 1080, height: 2400 },
      }),
    });
    const createdBody = (await created.json()) as { ok: boolean; memory: Memory };
    expect(created.status).toBe(200);
    expect(createdBody.ok).toBe(true);
    const id = createdBody.memory.id;

    const listBody = (await (await fetch(`${baseUrl}/api/memories`)).json()) as {
      ok: boolean;
      memories: Memory[];
    };
    expect(listBody.memories.map((memory) => memory.id)).toEqual([id]);

    const readBody = (await (await fetch(`${baseUrl}/api/memories/${id}`)).json()) as {
      memory: Memory;
    };
    expect(readBody.memory.name).toBe('每日签到');

    const deleted = (await (
      await fetch(`${baseUrl}/api/memories/${id}`, { method: 'DELETE' })
    ).json()) as { ok: boolean; deleted: boolean };
    expect(deleted.deleted).toBe(true);

    const missing = await fetch(`${baseUrl}/api/memories/${id}`);
    expect(missing.status).toBe(404);
  });

  it('appends steps to the same source and rejects mixing sources', async () => {
    const baseUrl = await startServer();
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '签到',
          source: 'manual',
          screen: { width: 1080, height: 2400 },
        }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;

    const appended = await fetch(`${baseUrl}/api/memories/${id}/steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source: 'manual',
        steps: [
          {
            action: { tool: 'tap', x: 540, y: 1200 },
            anchor: { text: '签到', relBounds: { left: 0.1, top: 0.4, right: 0.9, bottom: 0.6 } },
            point: { x: 540, y: 1200 },
          },
        ],
      }),
    });
    const appendedBody = (await appended.json()) as { ok: boolean; memory: Memory };
    expect(appended.status).toBe(200);
    expect(appendedBody.memory.steps).toHaveLength(1);
    expect(appendedBody.memory.steps[0]?.title).toBe('点击 签到');

    const mixed = await fetch(`${baseUrl}/api/memories/${id}/steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'agent', steps: [{ action: { tool: 'key', key: 'back' } }] }),
    });
    expect(mixed.status).toBe(409);
  });

  it('replays a memory on the device and returns its run history', async () => {
    const xml = `<hierarchy><node text="签到" resource-id="com.demo:id/checkin" class="android.widget.Button" clickable="true" bounds="[100,500][980,700]" /></hierarchy>`;
    const shell = vi.fn(async (_serial: string, command: string) => {
      if (command.includes('uiautomator dump')) return { exitCode: 0, stdout: xml, stderr: '' };
      if (command.includes('wm size')) {
        return { exitCode: 0, stdout: 'Physical size: 1080x2400\n', stderr: '' };
      }
      if (command.includes('dumpsys activity')) {
        return {
          exitCode: 0,
          stdout: 'topResumedActivity=ActivityRecord{1 u0 com.demo/.Main t1}\n',
          stderr: '',
        };
      }
      return { exitCode: 0, stdout: '', stderr: '' };
    });
    const adb = {
      listDevices: vi.fn(async () => [{ serial: 'serial-1', state: 'device' }]),
      shell,
      shellArgs: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
      execOut: vi.fn(async () => Buffer.from('')),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });

    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '签到',
          source: 'manual',
          packageName: 'com.demo',
          screen: { width: 1080, height: 2400 },
          steps: [
            {
              action: { tool: 'tap', x: 540, y: 600 },
              anchor: {
                id: 'com.demo:id/checkin',
                text: '签到',
                relBounds: {
                  left: 100 / 1080,
                  top: 500 / 2400,
                  right: 980 / 1080,
                  bottom: 700 / 2400,
                },
              },
            },
          ],
        }),
      })
    ).json()) as { memory: Memory };

    const runResponse = await fetch(`${baseUrl}/api/memories/${created.memory.id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    const runBody = (await runResponse.json()) as { ok: boolean; run: ReplayRunResult };
    expect(runResponse.status).toBe(200);
    expect(runBody.ok).toBe(true);
    expect(runBody.run.status).toBe('ok');
    expect(runBody.run.steps).toHaveLength(1);
    expect(shell).toHaveBeenCalledWith('serial-1', 'input tap 540 600');

    const runsBody = (await (
      await fetch(`${baseUrl}/api/memories/${created.memory.id}/runs`)
    ).json()) as { ok: boolean; runs: ReplayRunResult[] };
    expect(runsBody.runs).toHaveLength(1);
    expect(runsBody.runs[0]?.id).toBe(runBody.run.id);
  });

  it('reports 409 when replaying without a connected device', async () => {
    const adb = {
      listDevices: vi.fn(async () => []),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '签到', source: 'manual' }),
      })
    ).json()) as { memory: Memory };

    const response = await fetch(`${baseUrl}/api/memories/${created.memory.id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: string }).error).toMatch(
      /没有已连接的 Android 设备/,
    );
  });

  it('stores a schedule and recomputes nextRunAt', async () => {
    const baseUrl = await startServer();
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '签到', source: 'manual' }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;

    const before = Date.now();
    const scheduled = await fetch(`${baseUrl}/api/memories/${id}/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, rule: { kind: 'interval', everyMinutes: 10 } }),
    });
    const scheduledBody = (await scheduled.json()) as { ok: boolean; memory: Memory };
    expect(scheduled.status).toBe(200);
    expect(scheduledBody.memory.schedule).toEqual({
      enabled: true,
      rule: { kind: 'interval', everyMinutes: 10 },
    });
    expect(Date.parse(scheduledBody.memory.nextRunAt ?? '')).toBeGreaterThanOrEqual(
      before + 10 * 60_000 - 1000,
    );

    const invalid = await fetch(`${baseUrl}/api/memories/${id}/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true, rule: { kind: 'interval', everyMinutes: 0 } }),
    });
    expect(invalid.status).toBe(400);

    const disabled = await fetch(`${baseUrl}/api/memories/${id}/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false, rule: { kind: 'interval', everyMinutes: 10 } }),
    });
    const disabledBody = (await disabled.json()) as { memory: Memory };
    expect(disabledBody.memory.schedule?.enabled).toBe(false);
    expect(disabledBody.memory.nextRunAt).toBeUndefined();
  });

  it('resumes a replay from a given step and validates fromStep', async () => {
    const commands: string[] = [];
    const shell = vi.fn(async (_serial: string, command: string) => {
      commands.push(command);
      return { exitCode: 0, stdout: '', stderr: '' };
    });
    const adb = {
      listDevices: vi.fn(async () => [{ serial: 'serial-1', state: 'device' }]),
      shell,
      shellArgs: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
      execOut: vi.fn(async () => Buffer.from('')),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '两步',
          source: 'manual',
          steps: [
            { action: { tool: 'key', key: 'back' } },
            { action: { tool: 'key', key: 'home' } },
          ],
        }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;

    const resumed = await fetch(`${baseUrl}/api/memories/${id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1', fromStep: 1 }),
    });
    const resumedBody = (await resumed.json()) as { ok: boolean; run: ReplayRunResult };
    expect(resumed.status).toBe(200);
    expect(resumedBody.run.status).toBe('ok');
    expect(resumedBody.run.steps).toHaveLength(1);
    expect(resumedBody.run.steps[0]?.index).toBe(1);
    expect(commands).toContain('input keyevent KEYCODE_HOME');
    expect(commands).not.toContain('input keyevent KEYCODE_BACK');

    const outOfRange = await fetch(`${baseUrl}/api/memories/${id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1', fromStep: 5 }),
    });
    expect(outOfRange.status).toBe(400);

    const negative = await fetch(`${baseUrl}/api/memories/${id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1', fromStep: -1 }),
    });
    expect(negative.status).toBe(400);
  });

  it('renames a memory and replaces its steps', async () => {
    const baseUrl = await startServer();
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '旧名',
          source: 'manual',
          steps: [
            { action: { tool: 'key', key: 'back' } },
            { action: { tool: 'key', key: 'home' } },
          ],
        }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;
    const [first, second] = created.memory.steps;

    const renamed = await fetch(`${baseUrl}/api/memories/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '新名字' }),
    });
    expect(((await renamed.json()) as { memory: Memory }).memory.name).toBe('新名字');

    const replaced = await fetch(`${baseUrl}/api/memories/${id}/steps`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ steps: [second] }),
    });
    const replacedBody = (await replaced.json()) as { ok: boolean; memory: Memory };
    expect(replaced.status).toBe(200);
    expect(replacedBody.memory.steps.map((step) => step.id)).toEqual([second!.id]);
    expect(replacedBody.memory.source).toBe('manual');
    expect(first!.id).not.toBe(second!.id);

    const missingSteps = await fetch(`${baseUrl}/api/memories/${id}/steps`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingSteps.status).toBe(400);

    const missingName = await fetch(`${baseUrl}/api/memories/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingName.status).toBe(400);
  });

  it('starts a background replay, reports progress and validates cancellation', async () => {
    const commands: string[] = [];
    const shell = vi.fn(async (_serial: string, command: string) => {
      commands.push(command);
      return { exitCode: 0, stdout: '', stderr: '' };
    });
    const adb = {
      listDevices: vi.fn(async () => [{ serial: 'serial-1', state: 'device' }]),
      shell,
      shellArgs: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
      execOut: vi.fn(async () => Buffer.from('')),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '两步',
          source: 'manual',
          steps: [
            { action: { tool: 'key', key: 'back' } },
            { action: { tool: 'key', key: 'home' } },
          ],
        }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;

    const started = await fetch(`${baseUrl}/api/memories/${id}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    const startedBody = (await started.json()) as {
      ok: boolean;
      run: { runId: string; status: string };
    };
    expect(started.status).toBe(200);
    expect(startedBody.ok).toBe(true);
    expect(startedBody.run.runId).toMatch(/^run-/);

    let snapshot: { runId: string; status: string; steps?: unknown[]; error?: string } =
      startedBody.run;
    const deadline = Date.now() + 2000;
    while (snapshot.status === 'running' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      const polled = (await (
        await fetch(`${baseUrl}/api/memories/${id}/runs/${snapshot.runId}`)
      ).json()) as { run: { runId: string; status: string; steps?: unknown[] } };
      snapshot = polled.run;
    }
    expect(snapshot.status).toBe('ok');
    expect(snapshot.steps).toHaveLength(2);
    expect(commands).toEqual(['input keyevent KEYCODE_BACK', 'input keyevent KEYCODE_HOME']);

    const missingRun = await fetch(`${baseUrl}/api/memories/${id}/runs/run-missing`);
    expect(missingRun.status).toBe(404);

    const cancelFinished = await fetch(
      `${baseUrl}/api/memories/${id}/runs/${snapshot.runId}/cancel`,
      { method: 'POST' },
    );
    expect(cancelFinished.status).toBe(409);

    const badFrom = await fetch(`${baseUrl}/api/memories/${id}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1', fromStep: -1 }),
    });
    expect(badFrom.status).toBe(400);
  });

  it('locks and unlocks the device for a manual recording and rejects busy devices', async () => {
    const baseUrl = await startServer();
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '录制', source: 'manual' }),
      })
    ).json()) as { memory: Memory };
    const id = created.memory.id;

    const lockFirst = await fetch(`${baseUrl}/api/memories/${id}/record/lock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    expect(lockFirst.status).toBe(200);

    const lockSecond = await fetch(`${baseUrl}/api/memories/${id}/record/lock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    // Same holder re-acquiring is idempotent.
    expect(lockSecond.status).toBe(200);

    const unlock = await fetch(`${baseUrl}/api/memories/${id}/record/unlock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    expect(((await unlock.json()) as { ok: boolean; released: boolean }).released).toBe(true);

    acquireDeviceLock('serial-1', { holderId: 'replay:other', kind: 'replay' });
    const blocked = await fetch(`${baseUrl}/api/memories/${id}/record/lock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: string }).error).toMatch(/正在被回放占用/);

    const missingSerial = await fetch(`${baseUrl}/api/memories/${id}/record/lock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingSerial.status).toBe(400);
  });

  it('rejects an immediate run while the device is busy', async () => {
    const adb = {
      listDevices: vi.fn(async () => [{ serial: 'serial-1', state: 'device' }]),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });
    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '签到', source: 'manual' }),
      })
    ).json()) as { memory: Memory };

    acquireDeviceLock('serial-1', {
      holderId: 'manual-recording:m9',
      kind: 'manual-recording',
    });
    const busySync = await fetch(`${baseUrl}/api/memories/${created.memory.id}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    expect(busySync.status).toBe(409);
    expect(((await busySync.json()) as { error: string }).error).toMatch(/正在被手动录制占用/);

    const busyAsync = await fetch(`${baseUrl}/api/memories/${created.memory.id}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    expect(busyAsync.status).toBe(409);
  });

  it('returns localized errors when the request asks for English', async () => {
    const adb = {
      listDevices: vi.fn(async () => []),
    } as unknown as AdbClient;
    const baseUrl = await startServer({ adb });
    const headers = { 'content-type': 'application/json', 'x-openmob-locale': 'en' };

    const bad = await fetch(`${baseUrl}/api/memories`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'manual' }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('Missing name parameter');

    const created = (await (
      await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'check-in', source: 'manual' }),
      })
    ).json()) as { memory: Memory };

    const run = await fetch(`${baseUrl}/api/memories/${created.memory.id}/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    expect(run.status).toBe(409);
    expect(((await run.json()) as { error: string }).error).toBe('No connected Android device');

    const missing = await fetch(`${baseUrl}/api/memories/missing`, { headers });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toBe('Memory not found');

    const noLocale = await fetch(`${baseUrl}/api/memories/missing`);
    expect(((await noLocale.json()) as { error: string }).error).toBe('记忆不存在');
  });

  it('validates request bodies', async () => {
    const baseUrl = await startServer();
    const noSource = await fetch(`${baseUrl}/api/memories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(noSource.status).toBe(400);

    const noName = await fetch(`${baseUrl}/api/memories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'agent' }),
    });
    expect(noName.status).toBe(400);

    const badSteps = await fetch(`${baseUrl}/api/memories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x', source: 'manual', steps: [{ action: { tool: 'nope' } }] }),
    });
    expect(badSteps.status).toBe(400);

    const badId = await fetch(`${baseUrl}/api/memories/bad%20id`);
    expect(badId.status).toBe(400);

    const stepsForMissing = await fetch(`${baseUrl}/api/memories/missing/steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'manual', steps: [{ action: { tool: 'key', key: 'back' } }] }),
    });
    expect(stepsForMissing.status).toBe(404);
  });
});

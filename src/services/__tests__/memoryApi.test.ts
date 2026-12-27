import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  appendMemorySteps,
  createMemory,
  deleteMemory,
  discardAgentRecording,
  fetchDeviceUi,
  getAgentRecording,
  getMemory,
  listMemories,
  listMemoryRuns,
  lockMemoryRecording,
  renameMemory,
  replaceMemorySteps,
  runMemory,
  startMemoryRun,
  getMemoryRun,
  cancelMemoryRun,
  unlockMemoryRecording,
  startAgentRecording,
  stopAgentRecording,
  updateMemorySchedule,
} from '../memoryApi';

function bodyJson(init: RequestInit) {
  return JSON.parse(typeof init.body === 'string' ? init.body : '');
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('memoryApi', () => {
  it('lists memories from the memories endpoint', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ ok: true, memories: [{ id: 'm1' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const memories = await listMemories();
    expect(memories).toEqual([{ id: 'm1' }]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/memories');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get('x-openmob-locale')).toBe('zh');
  });

  it('posts a create request with JSON body', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ ok: true, memory: { id: 'm1', source: 'manual' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const memory = await createMemory({
      name: '签到',
      source: 'manual',
      packageName: 'com.demo',
      screen: { width: 1080, height: 2400 },
    });
    expect(memory).toEqual({ id: 'm1', source: 'manual' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/memories');
    expect(init.method).toBe('POST');
    expect(bodyJson(init)).toMatchObject({ name: '签到', source: 'manual' });
  });

  it('appends steps and surfaces server errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, memory: { id: 'm1', steps: [] } }))
      .mockResolvedValueOnce(jsonResponse({ ok: false, error: '不能混合录制来源' }, 409));
    vi.stubGlobal('fetch', fetchMock);

    const memory = await appendMemorySteps('m1', 'manual', [
      { action: { tool: 'key', key: 'back' } },
    ]);
    expect(memory.id).toBe('m1');

    await expect(
      appendMemorySteps('m1', 'agent', [{ action: { tool: 'key', key: 'home' } }]),
    ).rejects.toThrow(/不能混合录制来源/);
  });

  it('reads a single memory and throws on 404', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, memory: { id: 'm1' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: false, error: '记忆不存在' }, 404));
    vi.stubGlobal('fetch', fetchMock);

    expect((await getMemory('m1')).id).toBe('m1');
    await expect(getMemory('missing')).rejects.toThrow(/记忆不存在/);
  });

  it('deletes a memory and reports the deleted flag', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, deleted: true }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await deleteMemory('m1')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/memories/m1');
    expect(init.method).toBe('DELETE');
  });

  it('fetches the device UI snapshot for the given serial', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        ok: true,
        nodes: [{ index: 0, bounds: { left: 0, top: 0, right: 1, bottom: 1 }, clickable: true }],
        packageName: 'com.demo',
        screen: { width: 1080, height: 2400 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const snapshot = await fetchDeviceUi('serial-1');
    expect(snapshot.packageName).toBe('com.demo');
    expect(snapshot.screen).toEqual({ width: 1080, height: 2400 });
    expect(snapshot.nodes).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/device/ui');
    expect(bodyJson(init)).toEqual({ serial: 'serial-1' });
  });
});

describe('agent recording api', () => {
  it('starts, stops, discards and reads agent recording state', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ ok: true, recording: { active: true, stepCount: 0, memoryId: 'm1' } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          recording: {
            active: false,
            stepCount: 0,
            lastSaved: { id: 'm1', name: 'Agent 录制', stepCount: 2 },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true, recording: { active: false, stepCount: 0 } }))
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          recording: {
            active: false,
            stepCount: 0,
            lastSaved: { id: 'm2', name: 'Agent 录制', stepCount: 1 },
          },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const started = await startAgentRecording('conv-1');
    expect(started.active).toBe(true);
    const [startUrl, startInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(startUrl).toBe('/api/agent/recording/start');
    expect(bodyJson(startInit)).toEqual({ conversationId: 'conv-1' });

    const stopped = await stopAgentRecording('conv-1');
    expect(stopped.lastSaved).toEqual({ id: 'm1', name: 'Agent 录制', stepCount: 2 });

    const discarded = await discardAgentRecording('conv-1');
    expect(discarded.active).toBe(false);

    const fetched = await getAgentRecording('conv-1');
    expect(fetched.lastSaved?.id).toBe('m2');
    const [getUrl] = fetchMock.mock.calls[3] as unknown as [string];
    expect(getUrl).toBe('/api/agent/recording?conversationId=conv-1');
  });
});

describe('memory replay and schedule api', () => {
  it('saves a schedule, runs a memory and lists its runs', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, memory: { id: 'm1' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, run: { id: 'r1', status: 'ok' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, runs: [{ id: 'r1' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const memory = await updateMemorySchedule('m1', {
      enabled: true,
      rule: { kind: 'daily', at: '09:00' },
    });
    expect(memory.id).toBe('m1');
    const [scheduleUrl, scheduleInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(scheduleUrl).toBe('/api/memories/m1/schedule');
    expect(bodyJson(scheduleInit)).toEqual({
      enabled: true,
      rule: { kind: 'daily', at: '09:00' },
    });

    const run = await runMemory('m1', { serial: 'serial-2', fromStep: 1 });
    expect(run.id).toBe('r1');
    const [runUrl, runInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(runUrl).toBe('/api/memories/m1/run');
    expect(bodyJson(runInit)).toEqual({ serial: 'serial-2', fromStep: 1 });

    const runs = await listMemoryRuns('m1');
    expect(runs).toEqual([{ id: 'r1' }]);
    const [runsUrl] = fetchMock.mock.calls[2] as unknown as [string];
    expect(runsUrl).toBe('/api/memories/m1/runs');
  });

  it('surfaces replay errors from the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ ok: false, error: '没有已连接的 Android 设备' }, 409)),
    );
    await expect(runMemory('m1')).rejects.toThrow(/没有已连接的 Android 设备/);
  });
});

describe('memory editing api', () => {
  it('renames a memory and replaces its steps', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, memory: { id: 'm1', name: '新名字' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, memory: { id: 'm1', steps: [] } }));
    vi.stubGlobal('fetch', fetchMock);

    const renamed = await renameMemory('m1', '新名字');
    expect(renamed.name).toBe('新名字');
    const [renameUrl, renameInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(renameUrl).toBe('/api/memories/m1');
    expect(renameInit.method).toBe('PATCH');
    expect(bodyJson(renameInit)).toEqual({ name: '新名字' });

    const replaced = await replaceMemorySteps('m1', []);
    expect(replaced.steps).toEqual([]);
    const [stepsUrl, stepsInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(stepsUrl).toBe('/api/memories/m1/steps');
    expect(stepsInit.method).toBe('PUT');
    expect(bodyJson(stepsInit)).toEqual({ steps: [] });
  });
});

describe('async memory run api', () => {
  it('starts, polls and cancels a run', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          run: { runId: 'run-1', memoryId: 'm1', status: 'running', startedAt: 't', steps: [] },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          run: { runId: 'run-1', memoryId: 'm1', status: 'ok', startedAt: 't', steps: [] },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    const started = await startMemoryRun('m1', { fromStep: 1 });
    expect(started.status).toBe('running');
    const [startUrl, startInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(startUrl).toBe('/api/memories/m1/runs');
    expect(bodyJson(startInit)).toEqual({ fromStep: 1 });

    const polled = await getMemoryRun('m1', 'run-1');
    expect(polled.status).toBe('ok');
    const [pollUrl] = fetchMock.mock.calls[1] as unknown as [string];
    expect(pollUrl).toBe('/api/memories/m1/runs/run-1');

    await cancelMemoryRun('m1', 'run-1');
    const [cancelUrl, cancelInit] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect(cancelUrl).toBe('/api/memories/m1/runs/run-1/cancel');
    expect(cancelInit.method).toBe('POST');
  });
});

describe('memory recording lock api', () => {
  it('locks and unlocks the device for a manual recording', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, released: true }));
    vi.stubGlobal('fetch', fetchMock);

    await lockMemoryRecording('m1', 'serial-1');
    const [lockUrl, lockInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(lockUrl).toBe('/api/memories/m1/record/lock');
    expect(bodyJson(lockInit)).toEqual({ serial: 'serial-1' });

    await unlockMemoryRecording('m1', 'serial-1');
    const [unlockUrl] = fetchMock.mock.calls[1] as unknown as [string];
    expect(unlockUrl).toBe('/api/memories/m1/record/unlock');
  });

  it('surfaces a busy device error when the lock is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { ok: false, error: '设备 serial-1 正在被 Agent 操作占用，请稍后再试。' },
          409,
        ),
      ),
    );
    await expect(lockMemoryRecording('m1', 'serial-1')).rejects.toThrow(/Agent 操作占用/);
  });
});

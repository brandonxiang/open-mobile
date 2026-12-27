import type {
  Memory,
  MemorySource,
  MemoryStepInput,
  ScreenSize,
} from '../../server/memory/memory-model';
import type { MemorySchedule } from '../../server/memory/schedule';
import type { ReplayRunResult } from '../../server/memory/replay-history';
import type { ReplayRunSnapshot } from '../../server/memory/replay-runs';
import type { UiNode } from '../../server/device/ui-tree';
import { getLocale, translate } from '@/i18n';

export interface DeviceUiSnapshot {
  nodes: UiNode[];
  packageName?: string;
  screen?: ScreenSize;
}

export interface CreateMemoryRequest {
  name: string;
  source: MemorySource;
  packageName?: string;
  screen?: ScreenSize;
  device?: { serial?: string; model?: string };
}

interface MemoryResponse {
  ok: boolean;
  memory: Memory;
  error?: string;
}

async function requestJson<T extends { error?: string }>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('x-openmob-locale', getLocale());
  const response = await fetch(url, { ...init, headers });
  const payload = (await response.json().catch(() => undefined)) as T | undefined;
  if (!response.ok || !payload || payload.error) {
    throw new Error(
      payload?.error || translate('memoryApi.requestFailed', { status: response.status }),
    );
  }
  return payload;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export async function listMemories(): Promise<Memory[]> {
  const payload = await requestJson<{ ok: boolean; memories?: Memory[]; error?: string }>(
    '/api/memories',
  );
  return payload.memories ?? [];
}

export async function createMemory(input: CreateMemoryRequest): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>('/api/memories', jsonInit('POST', input));
  return payload.memory;
}

export async function getMemory(id: string): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>(`/api/memories/${encodeURIComponent(id)}`);
  return payload.memory;
}

export async function deleteMemory(id: string): Promise<boolean> {
  const payload = await requestJson<{ ok: boolean; deleted: boolean; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  return payload.deleted === true;
}

export async function appendMemorySteps(
  id: string,
  source: MemorySource,
  steps: MemoryStepInput[],
): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>(
    `/api/memories/${encodeURIComponent(id)}/steps`,
    jsonInit('POST', { source, steps }),
  );
  return payload.memory;
}

export async function fetchDeviceUi(serial: string): Promise<DeviceUiSnapshot> {
  const payload = await requestJson<DeviceUiSnapshot & { ok: boolean; error?: string }>(
    '/api/device/ui',
    jsonInit('POST', { serial }),
  );
  return { nodes: payload.nodes, packageName: payload.packageName, screen: payload.screen };
}

export interface AgentRecordingState {
  active: boolean;
  stepCount: number;
  memoryId?: string;
  memoryName?: string;
  runId?: string;
  error?: string;
  lastSaved?: { id: string; name: string; stepCount: number };
}

type AgentRecordingPayload = { ok: boolean; recording: AgentRecordingState; error?: string };

export async function getAgentRecording(conversationId: string): Promise<AgentRecordingState> {
  const payload = await requestJson<AgentRecordingPayload>(
    `/api/agent/recording?conversationId=${encodeURIComponent(conversationId)}`,
  );
  return payload.recording;
}

export async function startAgentRecording(conversationId: string): Promise<AgentRecordingState> {
  const payload = await requestJson<AgentRecordingPayload>(
    '/api/agent/recording/start',
    jsonInit('POST', { conversationId }),
  );
  return payload.recording;
}

export async function stopAgentRecording(conversationId: string): Promise<AgentRecordingState> {
  const payload = await requestJson<AgentRecordingPayload>(
    '/api/agent/recording/stop',
    jsonInit('POST', { conversationId }),
  );
  return payload.recording;
}

export async function discardAgentRecording(conversationId: string): Promise<AgentRecordingState> {
  const payload = await requestJson<AgentRecordingPayload>(
    '/api/agent/recording/discard',
    jsonInit('POST', { conversationId }),
  );
  return payload.recording;
}

export async function renameMemory(id: string, name: string): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>(`/api/memories/${encodeURIComponent(id)}`, {
    ...jsonInit('PATCH', { name }),
  });
  return payload.memory;
}

/** Replaces the whole step list (reorder / delete); the recording source is unchanged. */
export async function replaceMemorySteps(id: string, steps: MemoryStepInput[]): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>(
    `/api/memories/${encodeURIComponent(id)}/steps`,
    jsonInit('PUT', { steps }),
  );
  return payload.memory;
}

export async function updateMemorySchedule(id: string, schedule: MemorySchedule): Promise<Memory> {
  const payload = await requestJson<MemoryResponse>(
    `/api/memories/${encodeURIComponent(id)}/schedule`,
    jsonInit('POST', schedule),
  );
  return payload.memory;
}

export interface RunMemoryOptions {
  serial?: string;
  /** 0-based step index to resume from (retry from a failed step). */
  fromStep?: number;
}

export async function runMemory(
  id: string,
  options: RunMemoryOptions = {},
): Promise<ReplayRunResult> {
  const body: Record<string, unknown> = {};
  if (options.serial) body.serial = options.serial;
  if (typeof options.fromStep === 'number') body.fromStep = options.fromStep;
  const payload = await requestJson<{ ok: boolean; run?: ReplayRunResult; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/run`,
    jsonInit('POST', body),
  );
  if (!payload.run) throw new Error(translate('memoryApi.noRunResult'));
  return payload.run;
}

export async function lockMemoryRecording(id: string, serial: string): Promise<void> {
  await requestJson<{ ok: boolean; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/record/lock`,
    jsonInit('POST', { serial }),
  );
}

export async function unlockMemoryRecording(id: string, serial: string): Promise<void> {
  await requestJson<{ ok: boolean; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/record/unlock`,
    jsonInit('POST', { serial }),
  );
}

export async function startMemoryRun(
  id: string,
  options: RunMemoryOptions = {},
): Promise<ReplayRunSnapshot> {
  const body: Record<string, unknown> = {};
  if (options.serial) body.serial = options.serial;
  if (typeof options.fromStep === 'number') body.fromStep = options.fromStep;
  const payload = await requestJson<{ ok: boolean; run?: ReplayRunSnapshot; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/runs`,
    jsonInit('POST', body),
  );
  if (!payload.run) throw new Error(translate('memoryApi.noRunResult'));
  return payload.run;
}

export async function getMemoryRun(id: string, runId: string): Promise<ReplayRunSnapshot> {
  const payload = await requestJson<{ ok: boolean; run?: ReplayRunSnapshot; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`,
  );
  if (!payload.run) throw new Error(translate('memoryApi.runNotFound'));
  return payload.run;
}

export async function cancelMemoryRun(id: string, runId: string): Promise<void> {
  await requestJson<{ ok: boolean; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/cancel`,
    jsonInit('POST'),
  );
}

export async function listMemoryRuns(id: string): Promise<ReplayRunResult[]> {
  const payload = await requestJson<{ ok: boolean; runs?: ReplayRunResult[]; error?: string }>(
    `/api/memories/${encodeURIComponent(id)}/runs`,
  );
  return payload.runs ?? [];
}

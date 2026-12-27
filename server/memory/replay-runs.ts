import { randomUUID } from 'node:crypto';
import type { AdbClient } from '../device/adb';
import { LocaleError, localizeErrorMessage, type ServerLocale } from '../i18n';
import type { Memory } from './memory-model';
import { replayMemory } from './replay-engine';
import { acquireDeviceLock, deviceLockKindLabel, releaseDeviceLock } from '../device/device-lock';
import { appendReplayRun, type ReplayRunResult, type ReplayStepResult } from './replay-history';

export type LiveRunStatus = 'running' | 'ok' | 'failed' | 'cancelled';

/** Snapshot of a live or recently finished replay run, polled by the UI. */
export interface ReplayRunSnapshot {
  runId: string;
  memoryId: string;
  status: LiveRunStatus;
  startedAt: string;
  finishedAt?: string;
  /** 0-based index of the step currently executing while the run is live. */
  currentStepIndex?: number;
  steps: ReplayStepResult[];
  error?: string;
  /** Present once the run finished (same shape as the persisted history entry). */
  result?: ReplayRunResult;
}

export interface StartReplayRunOptions {
  memory: Memory;
  adb: AdbClient;
  serial: string;
  fromStep?: number;
  locale?: ServerLocale;
}

interface ActiveRun {
  snapshot: ReplayRunSnapshot;
  controller: AbortController;
}

const MAX_FINISHED_SNAPSHOTS = 20;

const activeRuns = new Map<string, ActiveRun>();
const finishedRuns = new Map<string, ReplayRunSnapshot>();

function cloneSnapshot(snapshot: ReplayRunSnapshot): ReplayRunSnapshot {
  const clone: ReplayRunSnapshot = {
    runId: snapshot.runId,
    memoryId: snapshot.memoryId,
    status: snapshot.status,
    startedAt: snapshot.startedAt,
    steps: snapshot.steps.map((step) => ({ ...step })),
  };
  if (snapshot.finishedAt) clone.finishedAt = snapshot.finishedAt;
  if (snapshot.currentStepIndex !== undefined) clone.currentStepIndex = snapshot.currentStepIndex;
  if (snapshot.error) clone.error = snapshot.error;
  if (snapshot.result) clone.result = snapshot.result;
  return clone;
}

function rememberFinished(snapshot: ReplayRunSnapshot) {
  finishedRuns.set(snapshot.runId, snapshot);
  while (finishedRuns.size > MAX_FINISHED_SNAPSHOTS) {
    const oldest = finishedRuns.keys().next().value;
    if (oldest === undefined) break;
    finishedRuns.delete(oldest);
  }
}

/** Active (still running) snapshot of the given memory, if any. */
export function findActiveRunForMemory(memoryId: string): ReplayRunSnapshot | undefined {
  for (const active of activeRuns.values()) {
    if (active.snapshot.memoryId === memoryId && active.snapshot.status === 'running') {
      return cloneSnapshot(active.snapshot);
    }
  }
  return undefined;
}

/**
 * Starts a replay in the background and returns immediately so the UI can poll progress
 * (`getReplayRunSnapshot`) and cancel (`cancelReplayRun`). The final result is appended to the
 * memory's run history by the replay engine, exactly like the synchronous endpoint.
 */
export function startReplayRun(options: StartReplayRunOptions): ReplayRunSnapshot {
  const { memory, adb, serial, fromStep } = options;
  const locale = options.locale ?? 'zh';
  if (findActiveRunForMemory(memory.id)) {
    throw new LocaleError('replay.runningAlready', undefined, locale);
  }
  const runId = `run-${randomUUID()}`;
  const holderId = `replay:${runId}`;
  const lock = acquireDeviceLock(serial, { holderId, kind: 'replay', memoryId: memory.id });
  if (!lock.ok) {
    throw new LocaleError(
      'lock.busy',
      { serial, kind: deviceLockKindLabel(lock.current.kind, locale) },
      locale,
    );
  }
  const controller = new AbortController();
  const snapshot: ReplayRunSnapshot = {
    runId,
    memoryId: memory.id,
    status: 'running',
    startedAt: new Date().toISOString(),
    steps: [],
  };
  if (typeof fromStep === 'number') snapshot.currentStepIndex = fromStep;
  const active: ActiveRun = { snapshot, controller };
  activeRuns.set(runId, active);

  void (async () => {
    try {
      const result = await replayMemory(memory, {
        adb,
        serial,
        fromStep,
        runId,
        locale,
        signal: controller.signal,
        onProgress: (progress) => {
          if (snapshot.status !== 'running') return;
          snapshot.steps = progress.steps.map((step) => ({ ...step }));
          if (progress.currentStepIndex === undefined) delete snapshot.currentStepIndex;
          else snapshot.currentStepIndex = progress.currentStepIndex;
        },
      });
      snapshot.status = result.status;
      snapshot.steps = result.steps.map((step) => ({ ...step }));
      snapshot.result = result;
      snapshot.finishedAt = result.finishedAt;
      if (result.error) snapshot.error = result.error;
      delete snapshot.currentStepIndex;
    } catch (error) {
      const message = localizeErrorMessage(error, locale);
      const finishedAt = new Date().toISOString();
      const result: ReplayRunResult = {
        id: runId,
        memoryId: memory.id,
        status: 'failed',
        startedAt: snapshot.startedAt,
        finishedAt,
        serial,
        steps: snapshot.steps,
        error: message,
      };
      appendReplayRun(result);
      snapshot.status = 'failed';
      snapshot.error = message;
      snapshot.finishedAt = finishedAt;
      snapshot.result = result;
      delete snapshot.currentStepIndex;
    } finally {
      activeRuns.delete(runId);
      rememberFinished(snapshot);
      releaseDeviceLock(serial, holderId);
    }
  })();

  return cloneSnapshot(snapshot);
}

export function getReplayRunSnapshot(runId: string): ReplayRunSnapshot | undefined {
  const active = activeRuns.get(runId);
  if (active) return cloneSnapshot(active.snapshot);
  const finished = finishedRuns.get(runId);
  return finished ? cloneSnapshot(finished) : undefined;
}

/** Requests cancellation; returns false when the run is unknown or already finished. */
export function cancelReplayRun(runId: string): boolean {
  const active = activeRuns.get(runId);
  if (!active) return false;
  active.controller.abort();
  return true;
}

/** Test helper: forget every tracked run. */
export function resetReplayRunsForTests() {
  activeRuns.clear();
  finishedRuns.clear();
}

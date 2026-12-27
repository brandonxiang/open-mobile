import { randomUUID } from 'node:crypto';
import { createAdbClient, type AdbClient } from '../device/adb';
import { resolveDeviceSerial } from '../device/device-context';
import { acquireDeviceLock, releaseDeviceLock } from '../device/device-lock';
import type { Memory } from './memory-model';
import { listMemories, readMemory, writeMemory } from './memory-store';
import { replayMemory } from './replay-engine';
import { appendReplayRun, type ReplayRunResult } from './replay-history';
import { t, type ServerLocale } from '../i18n';
import { computeNextRunAt } from './schedule';

const DEFAULT_INTERVAL_MS = 30_000;

type ReplayFn = (
  memory: Memory,
  deps: { adb: AdbClient; serial: string; now?: () => number; locale?: ServerLocale },
) => Promise<ReplayRunResult>;

export interface SchedulerDeps {
  adb?: AdbClient;
  now?: () => number;
  intervalMs?: number;
  /** Language for scheduled run failures stored in history (default zh). */
  locale?: ServerLocale;
  /** Injectable replay implementation for tests. */
  replay?: ReplayFn;
}

export interface ScheduledRunSummary {
  memoryId: string;
  memoryName: string;
  runId: string;
  status: 'ok' | 'failed' | 'cancelled';
  error?: string;
}

export function createScheduler(deps: SchedulerDeps = {}) {
  const adb = deps.adb ?? createAdbClient();
  const now = deps.now ?? (() => Date.now());
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS;
  const locale = deps.locale ?? 'zh';
  const replay: ReplayFn = deps.replay ?? replayMemory;
  const inFlight = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;

  async function runMemory(memoryId: string): Promise<ScheduledRunSummary | undefined> {
    if (inFlight.has(memoryId)) return undefined;
    const memory = readMemory(memoryId);
    if (!memory?.schedule?.enabled) return undefined;
    inFlight.add(memoryId);
    try {
      let serial: string | undefined;
      try {
        serial = await resolveDeviceSerial(adb, memory.device?.serial);
      } catch {
        // The recorded device is gone; fall back to any ready device before giving up.
        serial = await resolveDeviceSerial(adb).catch(() => undefined);
      }

      let result: ReplayRunResult;
      if (!serial) {
        const timestamp = new Date(now()).toISOString();
        result = {
          id: randomUUID(),
          memoryId: memory.id,
          status: 'failed',
          startedAt: timestamp,
          finishedAt: timestamp,
          steps: [],
          error: t(locale, 'schedule.deviceOffline'),
        };
        appendReplayRun(result);
      } else {
        // The device may be busy with a manual recording, an agent run or another replay;
        // defer to the next tick without advancing nextRunAt.
        const holderId = `scheduled:${memoryId}:${randomUUID()}`;
        const lock = acquireDeviceLock(serial, { holderId, kind: 'scheduled', memoryId });
        if (!lock.ok) return undefined;
        try {
          result = await replay(memory, { adb, serial, now, locale });
        } finally {
          releaseDeviceLock(serial, holderId);
        }
      }

      const latest = readMemory(memoryId) ?? memory;
      const schedule = latest.schedule ?? memory.schedule;
      const at = new Date(now()).toISOString();
      const updated: Memory = { ...latest, updatedAt: at };
      const nextRunAt = schedule ? computeNextRunAt(schedule, new Date(now())) : undefined;
      if (nextRunAt) updated.nextRunAt = nextRunAt;
      else delete updated.nextRunAt;
      writeMemory(updated);

      const summary: ScheduledRunSummary = {
        memoryId,
        memoryName: memory.name,
        runId: result.id,
        status: result.status,
      };
      if (result.error) summary.error = result.error;
      return summary;
    } finally {
      inFlight.delete(memoryId);
    }
  }

  /** Runs every due memory once. Due means: no nextRunAt yet, or nextRunAt <= now. */
  async function tick(): Promise<ScheduledRunSummary[]> {
    const current = now();
    const summaries: ScheduledRunSummary[] = [];
    for (const memory of listMemories()) {
      if (!memory.schedule?.enabled) continue;
      const due = memory.nextRunAt ? Date.parse(memory.nextRunAt) <= current : true;
      if (!due) continue;
      const summary = await runMemory(memory.id);
      if (summary) summaries.push(summary);
    }
    return summaries;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      void tick().catch(() => undefined);
    }, intervalMs);
    timer.unref?.();
    void tick().catch(() => undefined);
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
  }

  return { tick, runMemory, start, stop, isRunning: () => timer !== undefined };
}

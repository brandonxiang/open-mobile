import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MemoryPoint } from './memory-model';
import { isValidMemoryId, memoriesRootDir } from './memory-store';

export interface ReplayStepResult {
  stepId: string;
  index: number;
  title: string;
  status: 'ok' | 'failed';
  durationMs: number;
  error?: string;
  point?: MemoryPoint;
}

export interface ReplayRunResult {
  id: string;
  memoryId: string;
  status: 'ok' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt: string;
  serial?: string;
  steps: ReplayStepResult[];
  failedStepIndex?: number;
  screenshotBase64?: string;
  error?: string;
}

export const MAX_RUN_HISTORY = 20;

export function runsFileFor(memoryId: string) {
  return path.join(memoriesRootDir(), `${memoryId}.runs.json`);
}

/** Replay runs of a memory, newest first. */
export function listReplayRuns(memoryId: string): ReplayRunResult[] {
  if (!isValidMemoryId(memoryId)) return [];
  const file = runsFileFor(memoryId);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ReplayRunResult =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ReplayRunResult).id === 'string',
    );
  } catch {
    return [];
  }
}

/** Prepends a run result to the memory's history, keeping the most recent entries. */
export function appendReplayRun(result: ReplayRunResult): ReplayRunResult[] {
  if (!isValidMemoryId(result.memoryId)) return [];
  const dir = memoriesRootDir();
  mkdirSync(dir, { recursive: true });
  const next = [result, ...listReplayRuns(result.memoryId)].slice(0, MAX_RUN_HISTORY);
  writeFileSync(runsFileFor(result.memoryId), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

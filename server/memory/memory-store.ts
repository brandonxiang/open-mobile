import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendSteps,
  describeAction,
  type Memory,
  type MemorySource,
  type MemoryStep,
  type MemoryStepInput,
  type ScreenSize,
} from './memory-model';
import { LocaleError } from '../i18n';
import { computeNextRunAt, type MemorySchedule } from './schedule';

const MEMORY_ID_PATTERN = /^[\w.-]+$/;

export function memoriesRootDir() {
  return process.env.OPENMOB_MEMORIES_DIR || path.join(os.homedir(), '.openmob', 'memories');
}

function fileFor(id: string) {
  return path.join(memoriesRootDir(), `${id}.json`);
}

export function isValidMemoryId(id: string): boolean {
  return MEMORY_ID_PATTERN.test(id);
}

export function listMemories(): Memory[] {
  const dir = memoriesRootDir();
  if (!existsSync(dir)) return [];
  const memories: Memory[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const memory = readMemoryFile(path.join(dir, name));
    if (memory) memories.push(memory);
  }
  return memories.sort((left, right) => (left.updatedAt < right.updatedAt ? 1 : -1));
}

export function readMemory(id: string): Memory | undefined {
  if (!isValidMemoryId(id)) return undefined;
  return readMemoryFile(fileFor(id));
}

export interface CreateMemoryInput {
  id?: string;
  name: string;
  source: MemorySource;
  packageName?: string;
  screen?: ScreenSize;
  device?: { serial?: string; model?: string };
  steps?: MemoryStepInput[];
  schedule?: MemorySchedule;
}

export function createMemory(input: CreateMemoryInput): Memory {
  const name = input.name.trim();
  if (!name) {
    throw new LocaleError('memory.nameEmpty');
  }
  if (input.source !== 'manual' && input.source !== 'agent') {
    throw new LocaleError('memory.sourceUnsupported', { source: String(input.source) });
  }
  const id = input.id && isValidMemoryId(input.id) ? input.id : randomUUID();
  const now = new Date().toISOString();
  const memory: Memory = {
    id,
    name,
    source: input.source,
    steps: [],
    createdAt: now,
    updatedAt: now,
  };
  if (input.packageName) memory.packageName = input.packageName;
  if (input.screen) memory.screen = input.screen;
  if (input.device) memory.device = input.device;
  if (input.steps && input.steps.length > 0) {
    memory.steps = input.steps.map(normalizeStep);
  }
  if (input.schedule) {
    memory.schedule = input.schedule;
    const nextRunAt = computeNextRunAt(input.schedule, new Date(now));
    if (nextRunAt) memory.nextRunAt = nextRunAt;
  }
  writeMemory(memory);
  return memory;
}

export function writeMemory(memory: Memory) {
  const dir = memoriesRootDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(fileFor(memory.id), `${JSON.stringify(memory, null, 2)}\n`, 'utf8');
}

/** Appends steps to an existing memory; throws when the source differs from the memory's source. */
export function updateMemorySteps(
  id: string,
  source: MemorySource,
  steps: MemoryStepInput[],
): Memory {
  const memory = readMemory(id);
  if (!memory) {
    throw new LocaleError('memory.notFound', { id });
  }
  const updated = appendSteps(memory, source, steps.map(normalizeStep));
  writeMemory(updated);
  return updated;
}

/** Renames a memory; the source stays untouched. */
export function renameMemory(id: string, name: string, now = new Date()): Memory {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new LocaleError('memory.nameEmpty');
  }
  const memory = readMemory(id);
  if (!memory) {
    throw new LocaleError('memory.notFound', { id });
  }
  const next: Memory = { ...memory, name: trimmed, updatedAt: now.toISOString() };
  writeMemory(next);
  return next;
}

/** Replaces the whole step list (reorder / delete), keeping the memory's recording source. */
export function replaceMemorySteps(id: string, steps: MemoryStepInput[], now = new Date()): Memory {
  const memory = readMemory(id);
  if (!memory) {
    throw new LocaleError('memory.notFound', { id });
  }
  const next: Memory = {
    ...memory,
    steps: steps.map(normalizeStep),
    updatedAt: now.toISOString(),
  };
  writeMemory(next);
  return next;
}

/** Replaces the replay schedule and recomputes the next due run. */
export function updateMemorySchedule(
  id: string,
  schedule: MemorySchedule,
  now = new Date(),
): Memory {
  const memory = readMemory(id);
  if (!memory) {
    throw new LocaleError('memory.notFound', { id });
  }
  const next: Memory = { ...memory, schedule, updatedAt: now.toISOString() };
  const nextRunAt = computeNextRunAt(schedule, now);
  if (nextRunAt) next.nextRunAt = nextRunAt;
  else delete next.nextRunAt;
  writeMemory(next);
  return next;
}

export function deleteMemory(id: string): boolean {
  if (!isValidMemoryId(id)) return false;
  const file = fileFor(id);
  if (!existsSync(file)) return false;
  rmSync(file, { force: true });
  return true;
}

function normalizeStep(input: MemoryStepInput): MemoryStep {
  const step: MemoryStep = {
    id: input.id && input.id.trim() ? input.id : randomUUID(),
    title: input.title?.trim() || describeAction(input.action, input.anchor),
    action: input.action,
  };
  if (input.anchor) step.anchor = input.anchor;
  if (input.point) step.point = input.point;
  return step;
}

function readMemoryFile(file: string): Memory | undefined {
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Memory>;
    if (
      typeof parsed?.id !== 'string' ||
      typeof parsed.name !== 'string' ||
      (parsed.source !== 'manual' && parsed.source !== 'agent') ||
      !Array.isArray(parsed.steps)
    ) {
      return undefined;
    }
    return parsed as Memory;
  } catch {
    return undefined;
  }
}

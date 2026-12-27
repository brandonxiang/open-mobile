import { readScreenSize } from '../device/device-context';
import { LocaleError, localizeErrorMessage, t, type ServerLocale } from '../i18n';
import {
  anchorFromPoint,
  describeAction,
  type Memory,
  type MemoryAction,
  type MemoryAnchor,
  type MemoryPoint,
  type MemoryStepInput,
  type ScreenSize,
} from '../memory/memory-model';
import {
  createMemory,
  deleteMemory,
  readMemory,
  updateMemorySteps,
  writeMemory,
} from '../memory/memory-store';
import type { ToolExecutionRecord } from './phone-tools';
import { cleanRecordedSteps } from '../memory/recording-cleanup';
import { nodeCenter } from '../device/ui-tree';

/** A recording is bound to one conversation and one run; it never spans turns. */
interface ActiveRecording {
  memoryId: string;
  memoryName: string;
  conversationId: string;
  locale: ServerLocale;
  runId?: string;
  screen?: ScreenSize;
  stepCount: number;
  error?: string;
  queue: Promise<void>;
}

export interface AgentRecordingStatus {
  active: boolean;
  stepCount: number;
  memoryId?: string;
  memoryName?: string;
  runId?: string;
  error?: string;
  lastSaved?: { id: string; name: string; stepCount: number };
}

export interface StartAgentRecordingOptions {
  activeRun?: { runId: string; serial?: string };
  locale?: ServerLocale;
}

const recordings = new Map<string, ActiveRecording>();
const finished = new Map<string, { id: string; name: string; stepCount: number }>();

function agentMemoryName(locale: ServerLocale, now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return t(locale, 'agent.recordingName', { time });
}

/** Drops empty clicks and merges duplicate swipes once the recording ends. */
function applyStepCleanup(recording: ActiveRecording) {
  const memory = readMemory(recording.memoryId);
  if (!memory) return;
  const cleaned = cleanRecordedSteps(memory.steps);
  if (cleaned.length === memory.steps.length) return;
  writeMemory({ ...memory, steps: cleaned, updatedAt: new Date().toISOString() });
  recording.stepCount = cleaned.length;
}

export function startAgentRecording(
  conversationId: string,
  options: StartAgentRecordingOptions = {},
): Memory {
  const locale = options.locale ?? 'zh';
  if (recordings.has(conversationId)) {
    throw new LocaleError('agent.alreadyRecording', undefined, locale);
  }
  const memory = createMemory({
    name: agentMemoryName(locale),
    source: 'agent',
    device: options.activeRun?.serial ? { serial: options.activeRun.serial } : undefined,
  });
  const recording: ActiveRecording = {
    memoryId: memory.id,
    memoryName: memory.name,
    conversationId,
    locale,
    stepCount: 0,
    queue: Promise.resolve(),
  };
  if (options.activeRun) recording.runId = options.activeRun.runId;
  recordings.set(conversationId, recording);
  finished.delete(conversationId);
  return memory;
}

export function getAgentRecordingStatus(conversationId: string): AgentRecordingStatus {
  const recording = recordings.get(conversationId);
  if (recording) {
    const status: AgentRecordingStatus = {
      active: true,
      stepCount: recording.stepCount,
      memoryId: recording.memoryId,
      memoryName: recording.memoryName,
    };
    if (recording.runId) status.runId = recording.runId;
    if (recording.error) status.error = recording.error;
    return status;
  }
  const saved = finished.get(conversationId);
  return saved
    ? { active: false, stepCount: 0, lastSaved: saved }
    : { active: false, stepCount: 0 };
}

/** Binds a pending recording to the run that is starting now (so it records that run only). */
export function bindAgentRecordingRun(conversationId: string, runId: string, packageName?: string) {
  const recording = recordings.get(conversationId);
  if (!recording) return;
  if (recording.runId === undefined) recording.runId = runId;
  if (recording.runId !== runId) return;
  if (!packageName) return;
  const memory = readMemory(recording.memoryId);
  if (memory && !memory.packageName) {
    writeMemory({ ...memory, packageName, updatedAt: new Date().toISOString() });
  }
}

/** Records one successful phone-tool execution into the conversation's active recording. */
export function recordAgentToolExecution(
  conversationId: string,
  runId: string,
  record: ToolExecutionRecord,
): Promise<void> | undefined {
  const recording = recordings.get(conversationId);
  if (!recording) return undefined;
  if (recording.runId === undefined) recording.runId = runId;
  if (recording.runId !== runId) return undefined;

  const stepPromise = buildAgentStep(recording, record);
  recording.queue = recording.queue
    .then(async () => {
      const step = await stepPromise;
      if (!step) return;
      updateMemorySteps(recording.memoryId, 'agent', [step]);
      recording.stepCount += 1;
    })
    .catch((error) => {
      recording.error = localizeErrorMessage(error, recording.locale);
    });
  return recording.queue;
}

export async function stopAgentRecording(conversationId: string): Promise<Memory | undefined> {
  const recording = recordings.get(conversationId);
  if (!recording) throw new LocaleError('agent.noRecording');
  await recording.queue;
  applyStepCleanup(recording);
  recordings.delete(conversationId);
  finished.set(conversationId, {
    id: recording.memoryId,
    name: recording.memoryName,
    stepCount: recording.stepCount,
  });
  return readMemory(recording.memoryId);
}

export async function discardAgentRecording(conversationId: string): Promise<void> {
  const recording = recordings.get(conversationId);
  if (!recording) throw new LocaleError('agent.noRecording');
  await recording.queue;
  recordings.delete(conversationId);
  finished.delete(conversationId);
  deleteMemory(recording.memoryId);
}

/** Auto-finishes the recording when its bound run completes. */
export async function finishAgentRecordingForRun(conversationId: string, runId: string) {
  const recording = recordings.get(conversationId);
  if (!recording || recording.runId !== runId) return;
  await recording.queue;
  if (recordings.get(conversationId) !== recording) return;
  applyStepCleanup(recording);
  recordings.delete(conversationId);
  finished.set(conversationId, {
    id: recording.memoryId,
    name: recording.memoryName,
    stepCount: recording.stepCount,
  });
}

interface ParsedStepAction {
  action: MemoryAction;
  /** Point used to resolve a semantic anchor from the cached control tree. */
  anchorPoint?: MemoryPoint;
  /** Absolute device-pixel point kept as last-resort replay fallback. */
  point?: MemoryPoint;
}

function numberArg(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function stringArg(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseStepAction(record: ToolExecutionRecord): ParsedStepAction | undefined {
  const { name, args, nodes } = record;
  if (name === 'tap') {
    let point: MemoryPoint | undefined;
    const nodeArg = numberArg(args.node);
    if (nodeArg !== undefined) {
      const node = nodes?.[Math.round(nodeArg)];
      if (node) point = nodeCenter(node);
    } else {
      const x = numberArg(args.x);
      const y = numberArg(args.y);
      if (x !== undefined && y !== undefined) {
        point = { x: Math.round(x), y: Math.round(y) };
      }
    }
    if (!point) return undefined;
    const durationMs = numberArg(args.durationMs);
    const action: MemoryAction =
      durationMs && durationMs > 0
        ? { tool: 'tap', x: point.x, y: point.y, durationMs: Math.round(durationMs) }
        : { tool: 'tap', x: point.x, y: point.y };
    return { action, anchorPoint: point, point };
  }

  if (name === 'swipe') {
    const fromX = numberArg(args.fromX);
    const fromY = numberArg(args.fromY);
    const toX = numberArg(args.toX);
    const toY = numberArg(args.toY);
    if (fromX === undefined || fromY === undefined || toX === undefined || toY === undefined) {
      return undefined;
    }
    const durationMs = numberArg(args.durationMs);
    const action: MemoryAction = {
      tool: 'swipe',
      fromX: Math.round(fromX),
      fromY: Math.round(fromY),
      toX: Math.round(toX),
      toY: Math.round(toY),
      durationMs: Math.max(1, Math.round(durationMs ?? 300)),
    };
    const start = { x: action.fromX, y: action.fromY };
    return { action, anchorPoint: start, point: start };
  }

  if (name === 'type') {
    const text = stringArg(args.text);
    return text ? { action: { tool: 'type', text } } : undefined;
  }

  if (name === 'key') {
    const key = stringArg(args.key);
    return key ? { action: { tool: 'key', key } } : undefined;
  }

  if (name === 'app' && args.action === 'launch') {
    const action: MemoryAction = { tool: 'app' };
    const packageName = stringArg(args.packageName);
    const appName = stringArg(args.appName);
    const activityName = stringArg(args.activityName);
    if (packageName) action.packageName = packageName;
    if (appName) action.appName = appName;
    if (activityName) action.activityName = activityName;
    return { action };
  }

  return undefined;
}

async function buildAgentStep(
  recording: ActiveRecording,
  record: ToolExecutionRecord,
): Promise<MemoryStepInput | undefined> {
  const parsed = parseStepAction(record);
  if (!parsed) return undefined;
  if (!recording.screen) {
    recording.screen = await readScreenSize(record.adb, record.serial).catch(() => undefined);
  }
  let anchor: MemoryAnchor | undefined;
  if (parsed.anchorPoint && recording.screen && record.nodes && record.nodes.length > 0) {
    anchor = anchorFromPoint(record.nodes, parsed.anchorPoint, recording.screen);
  }
  const step: MemoryStepInput = {
    action: parsed.action,
    title: describeAction(parsed.action, anchor, recording.locale),
  };
  if (anchor) step.anchor = anchor;
  if (parsed.point) step.point = parsed.point;
  return step;
}

/** Test helper: forget every in-memory recording. */
export function resetAgentRecordingsForTests() {
  recordings.clear();
  finished.clear();
}

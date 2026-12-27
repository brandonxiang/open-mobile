import { createHash, randomUUID } from 'node:crypto';
import { LocaleError, localizeErrorMessage, t, type ServerLocale } from '../i18n';
import { escapeShellArg, type AdbClient } from '../device/adb';
import { launchAndroidApp, type ShellRunner } from '../device/app-launcher';
import { readForegroundApp } from '../device/device-context';
import {
  resolveAnchor,
  type Memory,
  type MemoryPoint,
  type MemoryStep,
  type ScreenSize,
} from './memory-model';
import { readMemory } from './memory-store';
import { resolveKeyCode } from '../agent/phone-tools';
import { appendReplayRun, type ReplayRunResult, type ReplayStepResult } from './replay-history';
import { readUiState, type DeviceUiState } from '../device/ui-state';
import { nodeCenter, type UiNode } from '../device/ui-tree';

const MAX_TEXT_INPUT_LENGTH = 500;
const MAX_SCREENSHOT_BYTES = 6 * 1024 * 1024;
const DEFAULT_STABLE_TIMEOUT_MS = 4000;
const DEFAULT_STABLE_POLL_INTERVAL_MS = 250;

export interface ReplayOptions {
  /** How long to wait for two identical control-tree dumps before acting anyway. */
  stableTimeoutMs?: number;
  stablePollIntervalMs?: number;
  /** Injectable timing for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Capture a screenshot when a step fails (default true). */
  captureScreenshot?: boolean;
  /** 0-based step index to resume from; earlier steps are skipped (step indices stay original). */
  fromStep?: number;
  /** Cancels the replay; checked between steps and while waiting for the screen to settle. */
  signal?: AbortSignal;
  /** Live progress callback fired before/after each step. */
  onProgress?: (progress: ReplayProgress) => void;
  /** Overrides the generated run id (used by the live run manager). */
  runId?: string;
  /** Language for user-facing errors and progress recorded in this run (default zh). */
  locale?: ServerLocale;
}

export interface ReplayProgress {
  steps: ReplayStepResult[];
  /** 0-based index of the step about to run; undefined once all steps finished. */
  currentStepIndex?: number;
}

/** Thrown internally when a replay is cancelled through its AbortSignal. */
export class ReplayCancelledError extends Error {
  constructor() {
    super('已取消');
    this.name = 'ReplayCancelledError';
  }
}

export interface ReplayDeps extends ReplayOptions {
  adb: AdbClient;
  serial: string;
}

export function uiSignature(nodes: UiNode[]): string {
  const digest = createHash('sha1');
  for (const node of nodes) {
    digest.update(
      [
        node.id ?? '',
        node.text ?? '',
        node.desc ?? '',
        node.className ?? '',
        node.bounds.left,
        node.bounds.top,
        node.bounds.right,
        node.bounds.bottom,
        node.clickable ? 1 : 0,
      ].join('|'),
    );
    digest.update('\n');
  }
  return digest.digest('hex');
}

/**
 * Polls the control tree until two consecutive dumps are identical (the screen settled) or the
 * timeout elapses. Returns the last observed state either way.
 */
export async function waitForStableUi(
  adb: AdbClient,
  serial: string,
  options: ReplayOptions = {},
): Promise<DeviceUiState> {
  const now = options.now ?? (() => Date.now());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeoutMs = options.stableTimeoutMs ?? DEFAULT_STABLE_TIMEOUT_MS;
  const intervalMs = options.stablePollIntervalMs ?? DEFAULT_STABLE_POLL_INTERVAL_MS;

  if (options.signal?.aborted) throw new ReplayCancelledError();
  let last = await readUiState(adb, serial);
  let lastSignature = uiSignature(last.nodes);
  let stableReads = 1;
  const deadline = now() + timeoutMs;

  while (now() < deadline) {
    if (options.signal?.aborted) throw new ReplayCancelledError();
    await sleep(intervalMs);
    if (options.signal?.aborted) throw new ReplayCancelledError();
    const next = await readUiState(adb, serial);
    const signature = uiSignature(next.nodes);
    last = next;
    if (signature === lastSignature) {
      stableReads += 1;
      if (stableReads >= 2) return last;
      continue;
    }
    lastSignature = signature;
    stableReads = 1;
  }
  return last;
}

function scalePoint(point: MemoryPoint, from: ScreenSize | undefined, to: ScreenSize) {
  if (!from || from.width <= 0 || from.height <= 0) {
    return { x: Math.round(point.x), y: Math.round(point.y) };
  }
  return {
    x: Math.round((point.x * to.width) / from.width),
    y: Math.round((point.y * to.height) / from.height),
  };
}

function resolveTapPoint(
  step: MemoryStep,
  ui: DeviceUiState,
  screen: ScreenSize,
  recordedScreen: ScreenSize | undefined,
): MemoryPoint | undefined {
  if (step.anchor) {
    const node = resolveAnchor(ui.nodes, step.anchor, screen);
    if (node) return nodeCenter(node);
  }
  if (step.point) return scalePoint(step.point, recordedScreen, screen);
  return undefined;
}

async function typeText(adb: AdbClient, serial: string, text: string, locale: ServerLocale) {
  if (text.length === 0) throw new Error(t(locale, 'replay.textEmpty'));
  if (text.length > MAX_TEXT_INPUT_LENGTH) {
    throw new Error(t(locale, 'replay.textTooLong', { max: MAX_TEXT_INPUT_LENGTH }));
  }
  if (/[^\x20-\x7E]/.test(text)) {
    throw new Error(t(locale, 'replay.textAsciiOnly'));
  }
  const escaped = text.replace(/ /g, '%s');
  await adb.shell(serial, `input text ${escapeShellArg(escaped)}`);
}

async function ensureTargetApp(
  memory: Memory,
  adb: AdbClient,
  serial: string,
  shell: ShellRunner,
  locale: ServerLocale,
) {
  if (!memory.packageName) return;
  const foreground = await readForegroundApp(adb, serial).catch(() => undefined);
  const current = foreground?.split('/')[0]?.trim();
  if (current === memory.packageName) return;
  await launchAndroidApp(shell, { packageName: memory.packageName }, locale);
}

async function runStep(
  step: MemoryStep,
  memory: Memory,
  deps: ReplayDeps,
  shell: ShellRunner,
  timing: { now: () => number; sleep: (ms: number) => Promise<void> },
): Promise<{ point?: MemoryPoint }> {
  const { adb, serial } = deps;
  const locale = deps.locale ?? 'zh';
  const action = step.action;
  if (deps.signal?.aborted) throw new ReplayCancelledError();

  if (action.tool === 'app') {
    await launchAndroidApp(
      shell,
      {
        packageName: action.packageName,
        appName: action.appName,
        activityName: action.activityName,
      },
      locale,
    );
    return {};
  }

  if (action.tool === 'key') {
    const keyCode = resolveKeyCode(action.key);
    if (!keyCode) throw new Error(t(locale, 'replay.unsupportedKey', { key: action.key }));
    await adb.shell(serial, `input keyevent ${keyCode}`);
    return {};
  }

  if (action.tool === 'type') {
    await typeText(adb, serial, action.text, locale);
    return {};
  }

  const ui = await waitForStableUi(adb, serial, {
    ...deps,
    sleep: timing.sleep,
    now: timing.now,
  });
  const screen = ui.screen ?? memory.screen;
  if (!screen) throw new Error(t(locale, 'replay.noScreenSize'));

  if (action.tool === 'tap') {
    const point = resolveTapPoint(step, ui, screen, memory.screen);
    if (!point) throw new Error(t(locale, 'replay.targetNotFound', { title: step.title }));
    const duration = Math.max(0, Math.round(action.durationMs ?? 0));
    const command =
      duration > 0
        ? `input swipe ${point.x} ${point.y} ${point.x} ${point.y} ${duration}`
        : `input tap ${point.x} ${point.y}`;
    await adb.shell(serial, command);
    return { point };
  }

  const from = scalePoint({ x: action.fromX, y: action.fromY }, memory.screen, screen);
  const to = scalePoint({ x: action.toX, y: action.toY }, memory.screen, screen);
  const duration = Math.max(1, Math.round(action.durationMs ?? 300));
  await adb.shell(serial, `input swipe ${from.x} ${from.y} ${to.x} ${to.y} ${duration}`);
  return { point: from };
}

/**
 * Replays a memory on a device without any model in the loop: confirm the app, wait for the
 * screen to settle, resolve each step's anchor, execute, and stop at the first failure.
 * The run result is appended to the memory's history.
 */
export async function replayMemory(memory: Memory, deps: ReplayDeps): Promise<ReplayRunResult> {
  const locale = deps.locale ?? 'zh';
  const now = deps.now ?? (() => Date.now());
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const startedAt = new Date(now()).toISOString();
  const steps: ReplayStepResult[] = [];
  const result: ReplayRunResult = {
    id: deps.runId ?? randomUUID(),
    memoryId: memory.id,
    status: 'ok',
    startedAt,
    finishedAt: startedAt,
    serial: deps.serial,
    steps,
  };
  const shell: ShellRunner = (args) => deps.adb.shellArgs(deps.serial, args);

  try {
    await ensureTargetApp(memory, deps.adb, deps.serial, shell, locale);
    const startIndex = Math.max(0, Math.floor(deps.fromStep ?? 0));
    deps.onProgress?.({
      steps: [],
      ...(startIndex < memory.steps.length ? { currentStepIndex: startIndex } : {}),
    });
    for (let index = startIndex; index < memory.steps.length; index += 1) {
      if (deps.signal?.aborted) {
        result.status = 'cancelled';
        result.error = t(locale, 'replay.cancelled');
        break;
      }
      const step = memory.steps[index]!;
      const stepStarted = now();
      try {
        const { point } = await runStep(step, memory, deps, shell, { now, sleep });
        const stepResult: ReplayStepResult = {
          stepId: step.id,
          index,
          title: step.title,
          status: 'ok',
          durationMs: Math.max(0, now() - stepStarted),
        };
        if (point) stepResult.point = point;
        steps.push(stepResult);
        deps.onProgress?.({
          steps: [...steps],
          ...(index + 1 < memory.steps.length ? { currentStepIndex: index + 1 } : {}),
        });
      } catch (error) {
        if (error instanceof ReplayCancelledError || deps.signal?.aborted) {
          result.status = 'cancelled';
          result.error = t(locale, 'replay.cancelled');
          break;
        }
        const message = localizeErrorMessage(error, locale);
        const stepResult: ReplayStepResult = {
          stepId: step.id,
          index,
          title: step.title,
          status: 'failed',
          durationMs: Math.max(0, now() - stepStarted),
          error: message,
        };
        steps.push(stepResult);
        result.status = 'failed';
        result.failedStepIndex = index;
        result.error = message;
        if (deps.captureScreenshot !== false) {
          const shot = await captureFailureScreenshot(deps);
          if (shot) result.screenshotBase64 = shot;
        }
        break;
      }
    }
  } catch (error) {
    if (error instanceof ReplayCancelledError || deps.signal?.aborted) {
      result.status = 'cancelled';
      result.error = t(locale, 'replay.cancelled');
    } else {
      result.status = 'failed';
      result.error = localizeErrorMessage(error, locale);
      const shot = await captureFailureScreenshot(deps);
      if (shot) result.screenshotBase64 = shot;
    }
  }

  result.finishedAt = new Date(now()).toISOString();
  appendReplayRun(result);
  return result;
}

async function captureFailureScreenshot(deps: ReplayDeps): Promise<string | undefined> {
  if (deps.captureScreenshot === false) return undefined;
  const shot = await deps.adb.execOut(deps.serial, 'screencap -p').catch(() => undefined);
  if (!shot || shot.length === 0 || shot.length > MAX_SCREENSHOT_BYTES) return undefined;
  return shot.toString('base64');
}

export async function replayMemoryById(
  memoryId: string,
  deps: ReplayDeps,
): Promise<ReplayRunResult> {
  const memory = readMemory(memoryId);
  if (!memory) {
    throw new LocaleError('replay.memoryNotFound', { id: memoryId }, deps.locale ?? 'zh');
  }
  return replayMemory(memory, deps);
}

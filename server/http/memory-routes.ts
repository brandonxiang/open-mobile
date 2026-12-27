import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAdbClient, type AdbClient } from '../device/adb';
import { resolveDeviceSerial } from '../device/device-context';
import { acquireDeviceLock, formatDeviceBusyError, releaseDeviceLock } from '../device/device-lock';
import { LocaleError, localizeErrorMessage, localeFromRequest, t } from '../i18n';
import type { MemoryStepInput, ScreenSize } from '../memory/memory-model';
import {
  createMemory,
  deleteMemory,
  isValidMemoryId,
  listMemories,
  readMemory,
  renameMemory,
  replaceMemorySteps,
  updateMemorySchedule,
  updateMemorySteps,
} from '../memory/memory-store';
import { normalizeSchedule } from '../memory/schedule';
import { replayMemoryById } from '../memory/replay-engine';
import { listReplayRuns } from '../memory/replay-history';
import { cancelReplayRun, getReplayRunSnapshot, startReplayRun } from '../memory/replay-runs';

export const MEMORY_API_PREFIX = '/api/memories';
const MAX_BODY_BYTES = 1024 * 1024;

export interface MemoryRoutesDeps {
  adb?: AdbClient;
}

let defaultAdb: AdbClient | undefined;

export function isMemoryPath(pathname: string) {
  return pathname === MEMORY_API_PREFIX || pathname.startsWith(`${MEMORY_API_PREFIX}/`);
}

/** Handles `/api/memories` CRUD, `POST /api/memories/:id/steps`, `/run` and `/runs`. */
export async function handleMemoryRequest(
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
  deps: MemoryRoutesDeps = {},
): Promise<boolean> {
  const locale = localeFromRequest(req);
  const rest = pathname.slice(MEMORY_API_PREFIX.length).replace(/^\/+/, '');
  const segments = rest ? rest.split('/').map(decodeURIComponent) : [];

  if (segments.length === 0) {
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, memories: listMemories() });
      return true;
    }
    if (req.method === 'POST') {
      const body = await readJson<{
        name?: unknown;
        source?: unknown;
        packageName?: unknown;
        screen?: unknown;
        device?: unknown;
        steps?: unknown;
      }>(req);
      const source = body.source;
      if (source !== 'manual' && source !== 'agent') {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.sourceInvalid') });
        return true;
      }
      if (typeof body.name !== 'string') {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.missingName') });
        return true;
      }
      const steps = parseSteps(body.steps);
      if (!steps) {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidStepAction') });
        return true;
      }
      try {
        const memory = createMemory({
          name: body.name,
          source,
          packageName: typeof body.packageName === 'string' ? body.packageName : undefined,
          screen: parseScreen(body.screen),
          device: parseDevice(body.device),
          steps,
        });
        sendJson(res, 200, { ok: true, memory });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
      }
      return true;
    }
  }

  if (segments.length === 1) {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    if (req.method === 'GET') {
      const memory = readMemory(id);
      if (!memory) {
        sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
        return true;
      }
      sendJson(res, 200, { ok: true, memory });
      return true;
    }
    if (req.method === 'DELETE') {
      sendJson(res, 200, { ok: true, deleted: deleteMemory(id) });
      return true;
    }
    if (req.method === 'PATCH') {
      const body = await readJson<{ name?: unknown }>(req);
      if (typeof body.name !== 'string') {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.missingName') });
        return true;
      }
      try {
        const memory = renameMemory(id, body.name);
        sendJson(res, 200, { ok: true, memory });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
      }
      return true;
    }
  }

  if (segments.length === 2 && segments[1] === 'steps' && req.method === 'PUT') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const body = await readJson<{ steps?: unknown }>(req);
    if (!Array.isArray(body.steps)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.stepsMustBeArray') });
      return true;
    }
    const steps = parseSteps(body.steps);
    if (!steps) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidStepAction') });
      return true;
    }
    if (!readMemory(id)) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    try {
      const memory = replaceMemorySteps(id, steps);
      sendJson(res, 200, { ok: true, memory });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
    }
    return true;
  }

  if (segments.length === 2 && segments[1] === 'steps' && req.method === 'POST') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const body = await readJson<{ source?: unknown; steps?: unknown }>(req);
    const source = body.source;
    if (source !== 'manual' && source !== 'agent') {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.sourceInvalid') });
      return true;
    }
    if (!Array.isArray(body.steps) || body.steps.length === 0) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.stepsMustBeNonEmpty') });
      return true;
    }
    const steps = parseSteps(body.steps);
    if (!steps) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidStepAction') });
      return true;
    }
    if (!readMemory(id)) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    try {
      const memory = updateMemorySteps(id, source, steps);
      sendJson(res, 200, { ok: true, memory });
    } catch (error) {
      const message = localizeErrorMessage(error, locale);
      const conflict = error instanceof LocaleError && error.i18nKey === 'memory.sourceMismatch';
      sendJson(res, conflict ? 409 : 400, { ok: false, error: message });
    }
    return true;
  }

  if (segments.length === 2 && segments[1] === 'schedule' && req.method === 'POST') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const body = await readJson<{ enabled?: unknown; rule?: unknown }>(req);
    let schedule;
    try {
      schedule = normalizeSchedule(body);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
      return true;
    }
    if (!readMemory(id)) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    try {
      const memory = updateMemorySchedule(id, schedule);
      sendJson(res, 200, { ok: true, memory });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
    }
    return true;
  }

  if (segments.length === 2 && segments[1] === 'run' && req.method === 'POST') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const body = await readJson<{ serial?: string; fromStep?: unknown }>(req).catch(
      () => ({}) as { serial?: string; fromStep?: unknown },
    );
    const fromStep = body.fromStep;
    if (
      fromStep !== undefined &&
      (typeof fromStep !== 'number' || !Number.isInteger(fromStep) || fromStep < 0)
    ) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.fromStepInvalid') });
      return true;
    }
    const memory = readMemory(id);
    if (!memory) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    if (typeof fromStep === 'number' && fromStep >= memory.steps.length) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.fromStepOutOfRange') });
      return true;
    }
    try {
      const adb = deps.adb ?? (defaultAdb ??= createAdbClient());
      const serial = await resolveDeviceSerial(adb, body.serial);
      if (!serial) {
        sendJson(res, 409, { ok: false, error: t(locale, 'http.deviceNotConnected') });
        return true;
      }
      const holderId = `replay:${id}:${randomUUID()}`;
      const lock = acquireDeviceLock(serial, { holderId, kind: 'replay', memoryId: id });
      if (!lock.ok) {
        sendJson(res, 409, {
          ok: false,
          error: formatDeviceBusyError(serial, lock.current, locale),
        });
        return true;
      }
      try {
        const run = await replayMemoryById(id, {
          adb,
          serial,
          fromStep: typeof fromStep === 'number' ? fromStep : undefined,
          locale,
        });
        sendJson(res, 200, { ok: true, run });
      } finally {
        releaseDeviceLock(serial, holderId);
      }
    } catch (error) {
      sendJson(res, 400, { ok: false, error: localizeErrorMessage(error, locale) });
    }
    return true;
  }

  if (segments.length === 3 && segments[1] === 'record' && req.method === 'POST') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const action = segments[2];
    if (action !== 'lock' && action !== 'unlock') {
      sendJson(res, 404, {
        ok: false,
        error: t(locale, 'http.unknownMemoryEndpoint', { path: pathname }),
      });
      return true;
    }
    const body = await readJson<{ serial?: unknown }>(req).catch(
      () => ({}) as { serial?: unknown },
    );
    const serial = typeof body.serial === 'string' ? body.serial.trim() : '';
    if (!serial) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.missingSerial') });
      return true;
    }
    if (action === 'unlock') {
      sendJson(res, 200, {
        ok: true,
        released: releaseDeviceLock(serial, `manual-recording:${id}`),
      });
      return true;
    }
    if (!readMemory(id)) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    const lock = acquireDeviceLock(serial, {
      holderId: `manual-recording:${id}`,
      kind: 'manual-recording',
      memoryId: id,
    });
    if (!lock.ok) {
      sendJson(res, 409, {
        ok: false,
        error: formatDeviceBusyError(serial, lock.current, locale),
      });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (segments.length === 2 && segments[1] === 'runs' && req.method === 'POST') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const body = await readJson<{ serial?: unknown; fromStep?: unknown }>(req).catch(
      () => ({}) as { serial?: unknown; fromStep?: unknown },
    );
    const fromStep = parseFromStep(body.fromStep);
    if (fromStep === null) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.fromStepInvalid') });
      return true;
    }
    const serialOverride = typeof body.serial === 'string' ? body.serial.trim() : undefined;
    const memory = readMemory(id);
    if (!memory) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.memoryNotFound') });
      return true;
    }
    if (typeof fromStep === 'number' && fromStep >= memory.steps.length) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.fromStepOutOfRange') });
      return true;
    }
    try {
      const adb = deps.adb ?? (defaultAdb ??= createAdbClient());
      const serial = await resolveDeviceSerial(adb, serialOverride);
      if (!serial) {
        sendJson(res, 409, { ok: false, error: t(locale, 'http.deviceNotConnected') });
        return true;
      }
      const run = startReplayRun({ memory, adb, serial, fromStep, locale });
      sendJson(res, 200, { ok: true, run });
    } catch (error) {
      const message = localizeErrorMessage(error, locale);
      const conflict =
        error instanceof LocaleError &&
        (error.i18nKey === 'replay.runningAlready' || error.i18nKey === 'lock.busy');
      sendJson(res, conflict ? 409 : 400, { ok: false, error: message });
    }
    return true;
  }

  if (segments.length === 3 && segments[1] === 'runs' && req.method === 'GET') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const snapshot = getReplayRunSnapshot(segments[2]!);
    if (!snapshot || snapshot.memoryId !== id) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.runNotFound') });
      return true;
    }
    sendJson(res, 200, { ok: true, run: snapshot });
    return true;
  }

  if (
    segments.length === 4 &&
    segments[1] === 'runs' &&
    segments[3] === 'cancel' &&
    req.method === 'POST'
  ) {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    const snapshot = getReplayRunSnapshot(segments[2]!);
    if (!snapshot || snapshot.memoryId !== id) {
      sendJson(res, 404, { ok: false, error: t(locale, 'http.runNotFound') });
      return true;
    }
    if (!cancelReplayRun(segments[2]!)) {
      sendJson(res, 409, { ok: false, error: t(locale, 'http.runFinished') });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (segments.length === 2 && segments[1] === 'runs' && req.method === 'GET') {
    const id = segments[0]!;
    if (!isValidMemoryId(id)) {
      sendJson(res, 400, { ok: false, error: t(locale, 'http.invalidMemoryId') });
      return true;
    }
    sendJson(res, 200, { ok: true, runs: listReplayRuns(id) });
    return true;
  }

  sendJson(res, 404, {
    ok: false,
    error: t(locale, 'http.unknownMemoryEndpoint', { path: pathname }),
  });
  return true;
}

function parseFromStep(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
  return value;
}

function parseScreen(value: unknown): ScreenSize | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { width, height } = value as { width?: unknown; height?: unknown };
  if (typeof width !== 'number' || typeof height !== 'number') return undefined;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return undefined;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function parseDevice(value: unknown): { serial?: string; model?: string } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { serial, model } = value as { serial?: unknown; model?: unknown };
  const device: { serial?: string; model?: string } = {};
  if (typeof serial === 'string' && serial.trim()) device.serial = serial.trim();
  if (typeof model === 'string' && model.trim()) device.model = model.trim();
  return Object.keys(device).length > 0 ? device : undefined;
}

function isValidAction(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const tool = (value as { tool?: unknown }).tool;
  return tool === 'tap' || tool === 'swipe' || tool === 'type' || tool === 'key' || tool === 'app';
}

function parseSteps(value: unknown): MemoryStepInput[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const steps: MemoryStepInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return undefined;
    const record = item as Record<string, unknown>;
    if (!isValidAction(record.action)) return undefined;
    const step: MemoryStepInput = {
      action: record.action as MemoryStepInput['action'],
    };
    if (typeof record.id === 'string' && record.id.trim()) step.id = record.id;
    if (typeof record.title === 'string' && record.title.trim()) step.title = record.title;
    if (record.anchor && typeof record.anchor === 'object') {
      step.anchor = record.anchor as MemoryStepInput['anchor'];
    }
    if (record.point && typeof record.point === 'object') {
      step.point = record.point as MemoryStepInput['point'];
    }
    steps.push(step);
  }
  return steps;
}

function readJson<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAdbClient, type AdbClient, type AdbDevice } from '../device/adb';
import {
  startScrcpySession,
  type ScrcpySession,
  type StartScrcpySessionOptions,
} from '../device/scrcpy';
import { readUiState } from '../device/ui-state';
import { localizeErrorMessage, localeFromRequest, t, type ServerLocale } from '../i18n';

export const DEVICE_API_PREFIX = '/api/device/';
const MAX_BODY_BYTES = 1024 * 1024;

export const DEVICE_FRAME = {
  metadata: 1,
  video: 2,
  log: 3,
  error: 4,
  phase: 5,
} as const;

export type DeviceFrameType = (typeof DEVICE_FRAME)[keyof typeof DEVICE_FRAME];

export interface DeviceFrameMetadata {
  sessionId: string;
  serial: string;
  codec: number;
  width: number;
  height: number;
  deviceName?: string;
}

export interface DeviceListEntry {
  serial: string;
  state: AdbDevice['state'];
  model?: string;
  product?: string;
  name: string;
}

interface ActiveSession {
  id: string;
  serial: string;
  scrcpy: ScrcpySession;
}

export interface DeviceRoutesDeps {
  adb?: AdbClient;
  startSession?: (
    adb: AdbClient,
    serial: string,
    options?: StartScrcpySessionOptions,
  ) => Promise<ScrcpySession>;
}

const sessions = new Map<string, ActiveSession>();

export function createDeviceRoutes(deps: DeviceRoutesDeps = {}) {
  const adb = deps.adb ?? createAdbClient();
  const startSession = deps.startSession ?? startScrcpySession;

  async function handle(
    pathname: string,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> {
    const subPath = pathname.slice(DEVICE_API_PREFIX.length);
    const locale = localeFromRequest(req);
    if (req.method === 'GET' && subPath === 'devices') {
      const devices = await adb.listDevices();
      sendJson(res, 200, { ok: true, devices: devices.map(toListEntry) });
      return true;
    }

    if (req.method === 'GET' && subPath === 'stream') {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const serial = url.searchParams.get('serial')?.trim() ?? '';
      if (!serial) {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.missingSerial') });
        return true;
      }
      await streamDevice(serial, req, res, locale);
      return true;
    }

    if (req.method === 'POST' && subPath === 'control') {
      const body = await readJson<{ sessionId?: string; messages?: string[] }>(req);
      const active = body.sessionId ? sessions.get(body.sessionId) : undefined;
      if (!active) {
        sendJson(res, 404, { ok: false, error: t(locale, 'http.controlSessionNotFound') });
        return true;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      for (const message of messages) {
        await active.scrcpy.writeControl(Buffer.from(message, 'base64'));
      }
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (req.method === 'POST' && subPath === 'ui') {
      const body = await readJson<{ serial?: string }>(req);
      const serial = body.serial?.trim();
      if (!serial) {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.missingSerial') });
        return true;
      }
      try {
        const state = await readUiState(adb, serial);
        sendJson(res, 200, { ok: true, ...state });
      } catch (error) {
        sendJson(res, 500, { ok: false, error: localizeErrorMessage(error, locale) });
      }
      return true;
    }

    if (req.method === 'POST' && subPath === 'shell') {
      const body = await readJson<{ serial?: string; command?: string; args?: string[] }>(req);
      const serial = body.serial?.trim();
      if (!serial) {
        sendJson(res, 400, { ok: false, error: t(locale, 'http.missingSerial') });
        return true;
      }
      const result = Array.isArray(body.args)
        ? await adb.shellArgs(serial, body.args)
        : await adb.shell(serial, body.command ?? '');
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }

    sendJson(res, 404, {
      ok: false,
      error: t(locale, 'http.unknownDeviceEndpoint', { path: subPath }),
    });
    return true;
  }

  async function streamDevice(
    serial: string,
    req: IncomingMessage,
    res: ServerResponse,
    locale: ServerLocale,
  ) {
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.flushHeaders?.();

    const writeJson = (type: DeviceFrameType, payload: unknown) => {
      writeFrame(res, type, Buffer.from(JSON.stringify(payload), 'utf8'));
    };
    const writeLog = (line: string) => writeJson(DEVICE_FRAME.log, { line });

    let session: ScrcpySession | undefined;
    let sessionId = '';
    let closed = false;
    const cleanup = async () => {
      if (closed) return;
      closed = true;
      if (sessionId) sessions.delete(sessionId);
      if (session) await session.close().catch(() => undefined);
    };
    res.on('close', () => {
      void cleanup();
    });
    req.on('aborted', () => {
      void cleanup();
    });

    try {
      writeJson(DEVICE_FRAME.phase, {
        phase: 'pushing-server',
        detail: t(locale, 'device.phase.pushingServer'),
      });
      session = await startSession(adb, serial, { onLog: writeLog });
      sessionId = `device-${randomUUID()}`;
      sessions.set(sessionId, { id: sessionId, serial, scrcpy: session });
      writeJson(DEVICE_FRAME.phase, {
        phase: 'starting-stream',
        detail: t(locale, 'device.phase.startingStream'),
      });
      writeJson(DEVICE_FRAME.metadata, {
        sessionId,
        serial,
        codec: session.metadata.codec,
        width: session.metadata.width,
        height: session.metadata.height,
        deviceName: session.metadata.deviceName,
      } satisfies DeviceFrameMetadata);
      writeJson(DEVICE_FRAME.phase, {
        phase: 'streaming',
        detail: `${session.metadata.width} x ${session.metadata.height}`,
      });

      const reader = session.videoStream.getReader();
      try {
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.length === 0) continue;
          writeFrame(res, DEVICE_FRAME.video, Buffer.from(value));
        }
      } catch (error) {
        if (!closed) {
          writeJson(DEVICE_FRAME.error, { error: localizeErrorMessage(error, locale) });
        }
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      writeJson(DEVICE_FRAME.error, { error: localizeErrorMessage(error, locale) });
    } finally {
      await cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  return { handle, adb };
}

let defaultRoutes: ReturnType<typeof createDeviceRoutes> | undefined;

/** Shared device route handler (lazily creates the default adb-backed instance). */
export function handleDeviceRequest(
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  defaultRoutes ??= createDeviceRoutes();
  return defaultRoutes.handle(pathname, req, res);
}

export function writeFrame(res: ServerResponse, type: DeviceFrameType, payload: Buffer) {
  if (res.writableEnded || res.destroyed) return;
  const header = Buffer.alloc(5);
  header.writeUInt8(type, 0);
  header.writeUInt32BE(payload.length, 1);
  res.write(header);
  res.write(payload);
}

function toListEntry(device: AdbDevice): DeviceListEntry {
  return {
    serial: device.serial,
    state: device.state,
    model: device.model,
    product: device.product,
    name: device.model ?? device.device ?? device.serial,
  };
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

/** Test helper: forget tracked sessions. */
export function resetDeviceSessionsForTests() {
  sessions.clear();
}

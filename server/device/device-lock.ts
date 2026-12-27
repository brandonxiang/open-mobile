import { t, type ServerLocale } from '../i18n';

export type DeviceLockKind = 'replay' | 'scheduled' | 'manual-recording' | 'agent-run';

export interface DeviceLockInfo {
  holderId: string;
  kind: DeviceLockKind;
  memoryId?: string;
  acquiredAt: string;
}

export interface DeviceLockRequest {
  holderId: string;
  kind: DeviceLockKind;
  memoryId?: string;
}

export type AcquireDeviceLockResult =
  | { ok: true; lock: DeviceLockInfo }
  | { ok: false; current: DeviceLockInfo };

const DEVICE_LOCK_KEYS: Record<DeviceLockKind, Parameters<typeof t>[1]> = {
  replay: 'lock.kind.replay',
  scheduled: 'lock.kind.scheduled',
  'manual-recording': 'lock.kind.manual',
  'agent-run': 'lock.kind.agent',
};

const locks = new Map<string, DeviceLockInfo>();

/** Abandoned manual recordings (closed tab) stop blocking the device after this long. */
const MANUAL_RECORDING_LOCK_TTL_MS = 60 * 60 * 1000;

export function deviceLockKindLabel(kind: DeviceLockKind, locale: ServerLocale = 'zh'): string {
  return t(locale, DEVICE_LOCK_KEYS[kind] ?? (kind as never));
}

/** Human-readable reason a device is unavailable. */
export function formatDeviceBusyError(
  serial: string,
  current: DeviceLockInfo,
  locale: ServerLocale = 'zh',
): string {
  return t(locale, 'lock.busy', {
    serial,
    kind: deviceLockKindLabel(current.kind, locale),
  });
}

export function getDeviceLock(serial: string): DeviceLockInfo | undefined {
  return locks.get(serial);
}

/**
 * Acquires the device for one holder. Re-acquiring for the same holderId succeeds (idempotent);
 * any other holder gets `{ ok: false, current }` describing who owns the device.
 */
export function acquireDeviceLock(
  serial: string,
  request: DeviceLockRequest,
  now = new Date(),
): AcquireDeviceLockResult {
  const existing = locks.get(serial);
  const expiredManual =
    existing?.kind === 'manual-recording' &&
    now.getTime() - Date.parse(existing.acquiredAt) > MANUAL_RECORDING_LOCK_TTL_MS;
  const current = expiredManual ? undefined : existing;
  if (current && current.holderId !== request.holderId) {
    return { ok: false, current };
  }
  const lock: DeviceLockInfo = {
    holderId: request.holderId,
    kind: request.kind,
    acquiredAt: current?.acquiredAt ?? now.toISOString(),
  };
  if (request.memoryId) lock.memoryId = request.memoryId;
  locks.set(serial, lock);
  return { ok: true, lock };
}

/** Releases the lock only when the holder matches. */
export function releaseDeviceLock(serial: string, holderId: string): boolean {
  const existing = locks.get(serial);
  if (!existing || existing.holderId !== holderId) return false;
  locks.delete(serial);
  return true;
}

export function isDeviceLockedByOther(serial: string, holderId?: string): boolean {
  const existing = locks.get(serial);
  return Boolean(existing && existing.holderId !== holderId);
}

/** Test helper: drop every device lock. */
export function resetDeviceLocksForTests() {
  locks.clear();
}

import { LocaleError } from '../i18n';
import type { AdbClient } from './adb';

export interface DeviceContext {
  connected: boolean;
  serial?: string;
  screenSize?: { width: number; height: number };
  androidVersion?: string;
  foregroundApp?: string;
  error?: string;
}

export async function resolveDeviceSerial(
  adb: AdbClient,
  preferredSerial?: string,
): Promise<string | undefined> {
  let devices;
  try {
    devices = await adb.listDevices();
  } catch {
    return undefined;
  }
  const ready = devices.filter((device) => device.state === 'device');
  if (preferredSerial) {
    if (!ready.some((device) => device.serial === preferredSerial)) {
      throw new LocaleError('device.resolve.missing', { serial: preferredSerial });
    }
    return preferredSerial;
  }
  return ready[0]?.serial;
}

export async function collectDeviceContext(
  adb: AdbClient,
  serial: string | undefined,
): Promise<DeviceContext> {
  if (!serial) {
    return { connected: false };
  }
  try {
    const [screenSize, androidVersion, foregroundApp] = await Promise.all([
      readScreenSize(adb, serial),
      readAndroidVersion(adb, serial),
      readForegroundApp(adb, serial),
    ]);
    return {
      connected: true,
      serial,
      screenSize,
      androidVersion,
      foregroundApp,
    };
  } catch (error) {
    return {
      connected: false,
      serial,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function formatDeviceContext(context: DeviceContext): string {
  if (!context.connected) {
    return context.error
      ? `当前设备状态：未连接（${context.error}）`
      : '当前设备状态：未连接 Android 设备，需要操作手机时请让用户先在右侧连接。';
  }
  const parts = [`serial=${context.serial ?? '未知'}`];
  parts.push(
    context.screenSize
      ? `屏幕=${context.screenSize.width}x${context.screenSize.height}（设备原生像素）`
      : '屏幕=未知',
  );
  if (context.androidVersion) parts.push(`Android=${context.androidVersion}`);
  if (context.foregroundApp) parts.push(`前台=${context.foregroundApp}`);
  return `当前设备状态：${parts.join('；')}`;
}

export async function readScreenSize(adb: AdbClient, serial: string) {
  const result = await adb.shell(serial, 'wm size');
  const output = result.stdout;
  const override = /Override size:\s*(\d+)x(\d+)/.exec(output);
  const physical = /Physical size:\s*(\d+)x(\d+)/.exec(output);
  const match = override ?? physical;
  if (!match) return undefined;
  return {
    width: Number.parseInt(match[1]!, 10),
    height: Number.parseInt(match[2]!, 10),
  };
}

async function readAndroidVersion(adb: AdbClient, serial: string) {
  const result = await adb.shellArgs(serial, ['getprop', 'ro.build.version.release']);
  const value = result.stdout.trim();
  return value || undefined;
}

export async function readForegroundApp(adb: AdbClient, serial: string) {
  const result = await adb.shell(
    serial,
    'dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -n 2',
  );
  const fromActivity =
    /(?:topResumedActivity|mResumedActivity)[^\n]*?([A-Za-z][\w.]+\/[\w.$]+)/.exec(result.stdout);
  if (fromActivity) return fromActivity[1];
  const focus = await adb.shell(
    serial,
    "dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -n 2",
  );
  const fromWindow = /([A-Za-z][\w.]+\/[\w.$]+)/.exec(focus.stdout);
  return fromWindow?.[1];
}

// @vitest-environment node
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../adb';
import { collectDeviceContext, formatDeviceContext, resolveDeviceSerial } from '../device-context';

describe('device context', () => {
  it('formats connected device state for the prompt', () => {
    const text = formatDeviceContext({
      connected: true,
      serial: 'serial-1',
      screenSize: { width: 1080, height: 2400 },
      androidVersion: '14',
      foregroundApp: 'com.android.settings/.Settings',
    });
    expect(text).toBe(
      '当前设备状态：serial=serial-1；屏幕=1080x2400（设备原生像素）；Android=14；前台=com.android.settings/.Settings',
    );
  });

  it('explains when no device is connected', () => {
    expect(formatDeviceContext({ connected: false })).toContain('未连接 Android 设备');
  });

  it('collects screen size, android version and foreground app from adb', async () => {
    const shell = vi.fn(async (_serial: string, command: string) => {
      if (command === 'wm size') {
        return {
          exitCode: 0,
          stdout: 'Physical size: 1080x2400\nOverride size: 720x1600\n',
          stderr: '',
        };
      }
      if (command.includes('dumpsys activity')) {
        return {
          exitCode: 0,
          stdout: 'topResumedActivity=ActivityRecord{abc u0 com.android.settings/.Settings t12}\n',
          stderr: '',
        };
      }
      return { exitCode: 0, stdout: '', stderr: '' };
    });
    const shellArgs = vi.fn(async () => ({ exitCode: 0, stdout: '14\n', stderr: '' }));
    const adb = { shell, shellArgs } as unknown as AdbClient;

    const context = await collectDeviceContext(adb, 'serial-1');

    expect(context).toEqual({
      connected: true,
      serial: 'serial-1',
      screenSize: { width: 720, height: 1600 },
      androidVersion: '14',
      foregroundApp: 'com.android.settings/.Settings',
    });
  });

  it('reports not connected when adb fails', async () => {
    const shell = vi.fn(async () => {
      throw new Error('device offline');
    });
    const shellArgs = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    const adb = { shell, shellArgs } as unknown as AdbClient;

    const context = await collectDeviceContext(adb, 'serial-1');

    expect(context.connected).toBe(false);
    expect(context.error).toContain('device offline');
  });

  it('resolves the preferred serial or falls back to the first authorized device', async () => {
    const listDevices = vi.fn(async () => [
      { serial: 'unauth', state: 'unauthorized' as const },
      { serial: 'ready-1', state: 'device' as const },
      { serial: 'ready-2', state: 'device' as const },
    ]);
    const adb = { listDevices } as unknown as AdbClient;

    expect(await resolveDeviceSerial(adb, 'ready-2')).toBe('ready-2');
    expect(await resolveDeviceSerial(adb)).toBe('ready-1');
    await expect(resolveDeviceSerial(adb, 'missing')).rejects.toThrow(/未连接或未授权/);
  });
});

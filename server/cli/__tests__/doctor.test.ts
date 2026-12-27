// @vitest-environment node
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AdbDevice } from '../../device/adb';
import { checkAdb } from '../doctor';

describe('checkAdb', () => {
  it('reports authorized devices', async () => {
    const check = await checkAdb(async () => [
      { serial: 'serial-1', state: 'device' },
      { serial: 'serial-2', state: 'unauthorized' },
    ]);
    expect(check).toEqual({
      name: 'ADB',
      status: 'ok',
      detail: '1 台已授权设备（serial-1）',
    });
  });

  it('warns when a device is waiting for authorization', async () => {
    const check = await checkAdb(async () => [{ serial: 'serial-1', state: 'unauthorized' }]);
    expect(check.status).toBe('warn');
    expect(check.detail).toContain('等待 USB 调试授权');
    expect(check.hint).toContain('允许 USB 调试');
  });

  it('warns when no device is connected', async () => {
    const check = await checkAdb(async () => []);
    expect(check.status).toBe('warn');
    expect(check.detail).toContain('没有连接 Android 设备');
  });

  it('fails when adb is missing', async () => {
    const listDevices = vi.fn(async (): Promise<AdbDevice[]> => {
      throw new Error('没有找到 adb 命令');
    });
    const check = await checkAdb(listDevices);
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('没有找到 adb 命令');
    expect(check.hint).toContain('platform-tools');
  });

  it('reports check details in English when the locale is en', async () => {
    const check = await checkAdb(async () => [], 'en');
    expect(check.status).toBe('warn');
    expect(check.detail).toBe('adb works but no Android device is connected');
    expect(check.hint).toContain('USB debugging');
  });
});

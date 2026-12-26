import { describe, expect, it } from 'vite-plus/test';
import {
  formatAndroidCastError,
  formatPackageLine,
  getAndroidCastSupport,
  mapPointerToVideo,
  pickDeviceToConnect,
} from '../androidCast';

describe('androidCast', () => {
  it('maps pointer coordinates into video space and clamps edges', () => {
    expect(
      mapPointerToVideo(
        { clientX: 50, clientY: 25 },
        { x: 0, y: 0, width: 100, height: 50 },
        { width: 1080, height: 2400 },
      ),
    ).toEqual({
      pointerX: 540,
      pointerY: 1200,
    });

    expect(
      mapPointerToVideo(
        { clientX: 150, clientY: -20 },
        { x: 0, y: 0, width: 100, height: 50 },
        { width: 1080, height: 2400 },
      ),
    ).toEqual({
      pointerX: 1080,
      pointerY: 0,
    });
  });

  it('formats useful startup errors', () => {
    expect(formatAndroidCastError(new Error('adb 未安装'))).toBe('adb 未安装');
    expect(formatAndroidCastError(new DOMException('cancelled', 'AbortError'))).toBe(
      'Android 投屏已取消。',
    );
  });

  describe('pickDeviceToConnect', () => {
    it('prefers the first authorized device', () => {
      expect(
        pickDeviceToConnect([
          { serial: 'a', state: 'unauthorized', name: 'A' },
          { serial: 'b', state: 'device', name: 'B' },
        ]).serial,
      ).toBe('b');
    });

    it('explains unauthorized devices', () => {
      expect(() =>
        pickDeviceToConnect([{ serial: 'a', state: 'unauthorized', name: 'A' }]),
      ).toThrow(/USB 调试/);
    });

    it('explains missing devices', () => {
      expect(() => pickDeviceToConnect([])).toThrow(/没有检测到 Android 设备/);
    });
  });

  describe('formatPackageLine', () => {
    it('formats a package with a Chinese label', () => {
      expect(formatPackageLine('package:com.luna.music 汽水音乐')).toBe(
        'com.luna.music (汽水音乐)',
      );
    });

    it('formats a package without a label', () => {
      expect(formatPackageLine('package:com.luna.music')).toBe('com.luna.music');
    });

    it('handles empty string', () => {
      expect(formatPackageLine('')).toBe('');
    });
  });

  it('reports browser support as a structured object', () => {
    const support = getAndroidCastSupport();

    expect(support).toEqual(
      expect.objectContaining({
        isSecureContext: expect.any(Boolean),
        supported: expect.any(Boolean),
        webCodecs: expect.any(Boolean),
      }),
    );
  });
});

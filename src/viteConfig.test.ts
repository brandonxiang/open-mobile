import { describe, expect, it } from 'vite-plus/test';
import config from '../vite.config';

describe('vite config', () => {
  it('uses relative asset paths for the Electron production shell', () => {
    expect((config as { base?: string }).base).toBe('./');
  });

  it('keeps the Android cast stream stack out of dependency optimization', () => {
    const excludedDeps = (config as { optimizeDeps?: { exclude?: string[] } }).optimizeDeps
      ?.exclude;

    expect(excludedDeps).toEqual(
      expect.arrayContaining([
        '@yume-chan/adb',
        '@yume-chan/adb-credential-web',
        '@yume-chan/adb-daemon-webusb',
        '@yume-chan/adb-scrcpy',
        '@yume-chan/fetch-scrcpy-server',
        '@yume-chan/scrcpy',
        '@yume-chan/scrcpy-decoder-webcodecs',
        '@yume-chan/stream-extra',
      ]),
    );
  });
});

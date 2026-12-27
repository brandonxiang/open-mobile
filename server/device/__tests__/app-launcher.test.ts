// @vitest-environment node
import { describe, expect, it, vi } from 'vite-plus/test';
import { formatLaunchFailure, launchAndroidApp } from '../app-launcher';

describe('formatLaunchFailure', () => {
  it('turns monkey "No activities found" noise into a short message', () => {
    const raw = [
      'bash arg: -p',
      '  bash arg: com.demo',
      '  bash arg: -c',
      '  bash arg: android.intent.category.LAUNCHER',
      '  bash arg: 1',
      '** No activities found to run, monkey aborted.',
    ].join('\n');
    expect(formatLaunchFailure(raw, 'com.demo')).toBe(
      '设备上没有可启动的应用 com.demo（未安装或没有启动入口）。',
    );
  });

  it('strips bash arg noise from other failures', () => {
    const raw = [
      'bash arg: am',
      'bash arg: start',
      'Error: Activity class {com.demo/.Main} does not exist.',
    ].join('\n');
    expect(formatLaunchFailure(raw, 'com.demo')).toBe(
      'Android 无法启动 com.demo：am start Error: Activity class {com.demo/.Main} does not exist.',
    );
  });

  it('falls back to a short message when output is empty', () => {
    expect(formatLaunchFailure('', 'com.demo')).toBe('Android 无法启动 com.demo。');
  });

  it('truncates long output', () => {
    const message = formatLaunchFailure(`Error: ${'x'.repeat(300)}`, 'com.demo');
    expect(message.length).toBeLessThan(200);
    expect(message.endsWith('…')).toBe(true);
  });
});

describe('launchAndroidApp', () => {
  it('surfaces the friendly error when the package has no launcher activity', async () => {
    const runShell = vi.fn(async () => ({
      exitCode: 0,
      stdout: 'bash arg: -p\n  bash arg: com.demo\n** No activities found to run, monkey aborted.',
      stderr: '',
    }));
    await expect(launchAndroidApp(runShell, { packageName: 'com.demo' })).rejects.toThrow(
      '设备上没有可启动的应用 com.demo（未安装或没有启动入口）。',
    );
  });
});

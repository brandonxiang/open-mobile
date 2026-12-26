// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { formatDoctorReport, runDoctor } from '../doctor';
import { detectPackageManager, installCommand, runUpdate } from '../update';
import {
  checkForUpdate,
  fetchRegistryLatest,
  isNewerVersion,
  readGitUpstream,
  type GitRunner,
} from '../update-check';

function jsonResponse(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function makeGitDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'openmobile-git-'));
  mkdirSync(path.join(dir, '.git'));
  return dir;
}

function fakeGit({ version = '2.0.0', behind = 3 }: { version?: string; behind?: number } = {}) {
  return vi.fn<GitRunner>(async (args) => {
    if (args[0] === 'remote') return { code: 0, stdout: 'origin\n' };
    if (args[0] === 'fetch') return { code: 0, stdout: '' };
    if (args[0] === 'rev-parse') return { code: 0, stdout: 'origin/main\n' };
    if (args[0] === 'show') return { code: 0, stdout: JSON.stringify({ version }) };
    if (args[0] === 'rev-list') return { code: 0, stdout: `${behind}\n` };
    return { code: 1, stdout: '' };
  });
}

describe('update check', () => {
  it('compares semver versions', () => {
    expect(isNewerVersion('1.2.0', '1.0.0')).toBe(true);
    expect(isNewerVersion('v2.0.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('0.9.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.0.0-beta.1')).toBe(false);
  });

  it('reads the upstream package.json version and commit distance', async () => {
    const gitRun = fakeGit({ version: '2.0.0', behind: 4 });

    await expect(readGitUpstream('/repo', gitRun)).resolves.toEqual({
      ref: 'origin/main',
      version: '2.0.0',
      behind: 4,
    });
    expect(gitRun).toHaveBeenCalledWith(['fetch', '--quiet', 'origin'], '/repo');
  });

  it('uses the git upstream for a checkout', async () => {
    const result = await checkForUpdate({
      currentVersion: '1.0.0',
      packageName: 'openmobile',
      rootDir: makeGitDir(),
      gitRun: fakeGit(),
    });

    expect(result).toEqual({
      current: '1.0.0',
      latest: '2.0.0',
      updateAvailable: true,
      source: 'git',
      behind: 3,
    });
  });

  it('treats commits behind with the same version as an update', async () => {
    const result = await checkForUpdate({
      currentVersion: '1.0.0',
      packageName: 'openmobile',
      rootDir: makeGitDir(),
      gitRun: fakeGit({ version: '1.0.0', behind: 2 }),
    });

    expect(result).toMatchObject({ updateAvailable: true, behind: 2, source: 'git' });
  });

  it('queries the npm registry only when explicitly configured', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ version: '3.0.0' }));

    const latest = await fetchRegistryLatest({
      packageName: 'openmobile',
      registry: 'https://registry.example.com',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(latest).toBe('3.0.0');
    expect(fetchImpl.mock.calls[0][0]).toBe('https://registry.example.com/openmobile/latest');

    const result = await checkForUpdate({
      currentVersion: '1.0.0',
      packageName: 'openmobile',
      rootDir: makeGitDir(),
      registry: 'https://registry.example.com',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({
      latest: '3.0.0',
      updateAvailable: true,
      source: 'npm registry',
    });
  });

  it('reports nothing when the registry is unreachable', async () => {
    expect(
      await fetchRegistryLatest({
        packageName: 'openmobile',
        fetchImpl: vi.fn().mockRejectedValue(new Error('offline')) as never,
      }),
    ).toBeUndefined();
  });
});

describe('update command', () => {
  const registryOptions = {
    registry: 'https://registry.example.com',
    fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ version: '2.0.0' })) as never,
  };

  it('detects the package manager and builds the install command', () => {
    expect(detectPackageManager({ npm_config_user_agent: 'pnpm/10.17.1 npm/? node/v24' })).toBe(
      'pnpm',
    );
    expect(detectPackageManager({ npm_config_user_agent: 'yarn/4.0.0 npm/? node/v24' })).toBe(
      'yarn',
    );
    expect(detectPackageManager({})).toBe('npm');

    expect(installCommand('pnpm', 'openmobile', '2.0.0')).toEqual([
      'pnpm',
      ['add', '-g', 'openmobile@2.0.0'],
    ]);
    expect(installCommand('npm', 'openmobile', '2.0.0')).toEqual([
      'npm',
      ['install', '-g', 'openmobile@2.0.0'],
    ]);
  });

  it('pulls the git checkout when running from source', async () => {
    const rootDir = makeGitDir();
    const gitPull = vi.fn().mockResolvedValue(0);

    const outcome = await runUpdate({
      packageName: 'openmobile',
      currentVersion: '1.0.0',
      rootDir,
      gitRun: fakeGit(),
      gitPull,
    });

    expect(outcome.status).toBe('updated');
    expect(outcome.message).toContain('v2.0.0');
    expect(outcome.message).toContain('vp run build');
    expect(gitPull).toHaveBeenCalledWith(rootDir);
  });

  it('installs the latest version for a global npm install', async () => {
    const install = vi.fn().mockResolvedValue(0);

    const outcome = await runUpdate({
      packageName: 'openmobile',
      currentVersion: '1.0.0',
      env: { npm_config_user_agent: 'pnpm/10.17.1 npm/? node/v24' },
      install,
      ...registryOptions,
    });

    expect(outcome.status).toBe('updated');
    expect(install).toHaveBeenCalledWith('pnpm', ['add', '-g', 'openmobile@2.0.0']);
  });

  it('does nothing when already up to date', async () => {
    const install = vi.fn();

    const outcome = await runUpdate({
      packageName: 'openmobile',
      currentVersion: '2.0.0',
      install,
      ...registryOptions,
    });

    expect(outcome.status).toBe('up-to-date');
    expect(outcome.message).toContain('已是最新版本');
    expect(install).not.toHaveBeenCalled();
  });

  it('reports failures', async () => {
    const offline = await runUpdate({
      packageName: 'openmobile',
      currentVersion: '1.0.0',
      registry: 'https://registry.example.com',
      fetchImpl: vi.fn().mockRejectedValue(new Error('offline')) as never,
    });
    expect(offline.status).toBe('failed');

    const noSource = await runUpdate({ packageName: 'openmobile', currentVersion: '1.0.0' });
    expect(noSource.status).toBe('failed');
    expect(noSource.message).toContain('不是 git 检出');

    const failedPull = await runUpdate({
      packageName: 'openmobile',
      currentVersion: '1.0.0',
      rootDir: makeGitDir(),
      gitRun: fakeGit(),
      gitPull: vi.fn().mockResolvedValue(1),
    });
    expect(failedPull.status).toBe('failed');
    expect(failedPull.message).toContain('git pull 失败');
  });
});

describe('doctor command', () => {
  const distDir = mkdtempSync(path.join(tmpdir(), 'openmobile-doctor-'));
  writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>');

  it('reports a healthy environment', async () => {
    const report = await runDoctor({
      distDir,
      host: '127.0.0.1',
      port: 0,
      currentVersion: '1.0.0',
      packageName: 'openmobile',
      nodeVersion: '24.0.0',
      listModels: () => [{ provider: 'deepseek' }, { provider: 'openai' }],
      listAdbDevices: async () => [{ serial: 'serial-1', state: 'device' }],
      rootDir: makeGitDir(),
      gitRun: fakeGit({ version: '1.0.0', behind: 0 }),
    });

    expect(report.ok).toBe(true);
    expect(report.checks.map((check) => check.status)).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
    expect(formatDoctorReport(report)).toContain('已是最新（v1.0.0）');
  });

  it('flags missing builds, old node and available updates', async () => {
    const report = await runDoctor({
      distDir: path.join(distDir, 'missing'),
      host: '127.0.0.1',
      port: 0,
      currentVersion: '1.0.0',
      packageName: 'openmobile',
      nodeVersion: '18.20.0',
      listModels: () => [],
      listAdbDevices: async () => [],
      rootDir: makeGitDir(),
      gitRun: fakeGit({ version: '2.0.0', behind: 1 }),
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((check) => check.name === 'Node.js')?.status).toBe('fail');
    expect(report.checks.find((check) => check.name === 'Web build')?.status).toBe('fail');
    expect(report.checks.find((check) => check.name === 'Pi agent')?.status).toBe('warn');
    expect(report.checks.find((check) => check.name === 'Update')).toMatchObject({
      status: 'warn',
      detail: '有新版本 v2.0.0（当前 v1.0.0）',
      hint: '运行 open-mobile update 升级',
    });
  });
});

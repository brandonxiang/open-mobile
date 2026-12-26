import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org';
const DEFAULT_TIMEOUT_MS = 3000;

export type UpdateSource = 'npm registry' | 'git';

export interface UpdateCheckResult {
  current: string;
  latest?: string;
  updateAvailable: boolean;
  source?: UpdateSource;
  /** Commits the checkout is behind its upstream branch. */
  behind?: number;
}

export interface GitCommandResult {
  code: number;
  stdout: string;
}

export type GitRunner = (args: string[], cwd: string) => Promise<GitCommandResult>;

export interface UpdateCheckOptions {
  currentVersion: string;
  /** Package name, used when checking an npm registry. */
  packageName: string;
  /** Project root; when it is a git checkout the upstream branch is used. */
  rootDir?: string;
  /** Explicit npm registry (opt-in via `OPEN_MOBILE_REGISTRY`). */
  registry?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  gitRun?: GitRunner;
}

export async function checkForUpdate(options: UpdateCheckOptions): Promise<UpdateCheckResult> {
  const { currentVersion } = options;
  const registry = options.registry ?? process.env.OPEN_MOBILE_REGISTRY;

  if (registry) {
    const latest = await fetchRegistryLatest({
      packageName: options.packageName,
      registry,
      timeoutMs: options.timeoutMs,
      fetchImpl: options.fetchImpl,
    });

    return {
      current: currentVersion,
      latest,
      updateAvailable: Boolean(latest && isNewerVersion(latest, currentVersion)),
      source: 'npm registry',
    };
  }

  if (options.rootDir && existsSync(path.join(options.rootDir, '.git'))) {
    const upstream = await readGitUpstream(options.rootDir, options.gitRun ?? runGit);

    return {
      current: currentVersion,
      latest: upstream?.version,
      updateAvailable: Boolean(
        upstream && (upstream.behind > 0 || isNewerVersion(upstream.version, currentVersion)),
      ),
      source: 'git',
      behind: upstream?.behind,
    };
  }

  return { current: currentVersion, updateAvailable: false };
}

export async function fetchRegistryLatest({
  packageName,
  registry = DEFAULT_REGISTRY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}: {
  packageName: string;
  registry?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<string | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(
      `${registry.replace(/\/+$/, '')}/${encodeURIComponent(packageName)}/latest`,
      { signal: controller.signal, headers: { accept: 'application/json' } },
    );
    if (!response.ok) return undefined;

    const payload = (await response.json()) as { version?: unknown };
    return typeof payload.version === 'string' && payload.version.trim()
      ? payload.version.trim()
      : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Reads `package.json` from the upstream branch of a git checkout. */
export async function readGitUpstream(
  rootDir: string,
  gitRun: GitRunner = runGit,
): Promise<{ ref: string; version: string; behind: number } | undefined> {
  try {
    const remotes = await gitRun(['remote'], rootDir);
    const remote = remotes.stdout.trim().split('\n')[0];
    if (remotes.code !== 0 || !remote) return undefined;

    const fetched = await gitRun(['fetch', '--quiet', remote], rootDir);
    if (fetched.code !== 0) return undefined;

    const upstream = await gitRun(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
      rootDir,
    );
    const ref = upstream.code === 0 ? upstream.stdout.trim() : `${remote}/HEAD`;

    const pkg = await gitRun(['show', `${ref}:package.json`], rootDir);
    if (pkg.code !== 0) return undefined;

    const parsed = JSON.parse(pkg.stdout) as { version?: string };
    if (!parsed.version) return undefined;

    const behindOutput = await gitRun(['rev-list', '--count', `HEAD..${ref}`], rootDir);
    const behind = Number.parseInt(behindOutput.stdout.trim(), 10);

    return { ref, version: parsed.version, behind: Number.isFinite(behind) ? behind : 0 };
  } catch {
    return undefined;
  }
}

export function isNewerVersion(latest: string, current: string): boolean {
  const remote = parseVersion(latest);
  const local = parseVersion(current);
  if (!remote || !local) return false;

  for (let index = 0; index < 3; index += 1) {
    if (remote.parts[index] > local.parts[index]) return true;
    if (remote.parts[index] < local.parts[index]) return false;
  }

  // Same core version: a release is never "newer" than its own prerelease.
  return false;
}

export function updateCheckDisabled(env: Record<string, string | undefined> = process.env) {
  return env.OPEN_MOBILE_NO_UPDATE_CHECK === '1';
}

export const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', () => resolve({ code: 1, stdout: '' }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout }));
  });

function parseVersion(version: string) {
  const core = version.trim().replace(/^v/, '').split('-')[0];
  const parts = core.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return undefined;

  return { parts };
}

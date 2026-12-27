import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { t, type ServerLocale } from '../i18n';
import { checkForUpdate, type GitRunner } from './update-check';

export type PackageManager = 'pnpm' | 'yarn' | 'npm';

export interface UpdateOptions {
  packageName: string;
  currentVersion: string;
  /** Explicit npm registry (opt-in via `OPENMOB_REGISTRY`). */
  registry?: string;
  /** Project root, used to tell a git checkout from a global npm install. */
  rootDir?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  gitRun?: GitRunner;
  install?: (command: string, args: string[]) => Promise<number>;
  gitPull?: (rootDir: string) => Promise<number>;
  /** Language for the outcome message (default zh). */
  locale?: ServerLocale;
}

export interface UpdateOutcome {
  status: 'updated' | 'up-to-date' | 'failed';
  current: string;
  latest?: string;
  message: string;
}

export async function runUpdate(options: UpdateOptions): Promise<UpdateOutcome> {
  const { packageName, currentVersion, rootDir } = options;
  const locale = options.locale ?? 'zh';

  const check = await checkForUpdate({
    currentVersion,
    packageName,
    rootDir,
    registry: options.registry,
    fetchImpl: options.fetchImpl,
    gitRun: options.gitRun,
  });

  if (check.source === 'npm registry' && !check.latest) {
    return {
      status: 'failed',
      current: currentVersion,
      message: t(locale, 'update.registryFailed'),
    };
  }

  if (check.source === 'git' && check.latest === undefined) {
    return {
      status: 'failed',
      current: currentVersion,
      message: t(locale, 'update.upstreamFailed'),
    };
  }

  if (!check.source) {
    return {
      status: 'failed',
      current: currentVersion,
      message: t(locale, 'update.noSource'),
    };
  }

  if (!check.updateAvailable) {
    return {
      status: 'up-to-date',
      current: currentVersion,
      latest: check.latest,
      message: t(locale, 'update.upToDate', { version: currentVersion }),
    };
  }

  if (rootDir && existsSync(path.join(rootDir, '.git'))) {
    const pull = options.gitPull ?? gitPull;
    const exitCode = await pull(rootDir);

    if (exitCode !== 0) {
      return {
        status: 'failed',
        current: currentVersion,
        latest: check.latest,
        message: t(locale, 'update.pullFailed', { code: exitCode }),
      };
    }

    const target = check.latest ? `v${check.latest}` : t(locale, 'update.latestCommit');
    return {
      status: 'updated',
      current: currentVersion,
      latest: check.latest,
      message: t(locale, 'update.sourceUpdated', { target, current: currentVersion }),
    };
  }

  if (!check.latest) {
    return {
      status: 'failed',
      current: currentVersion,
      message: t(locale, 'update.checkFailed'),
    };
  }

  const manager = detectPackageManager(options.env ?? process.env);
  const [command, args] = installCommand(manager, packageName, check.latest);
  const install = options.install ?? runCommand;
  const exitCode = await install(command, args);

  if (exitCode !== 0) {
    return {
      status: 'failed',
      current: currentVersion,
      latest: check.latest,
      message: t(locale, 'update.failed', {
        command,
        args: args.join(' '),
        code: exitCode,
      }),
    };
  }

  return {
    status: 'updated',
    current: currentVersion,
    latest: check.latest,
    message: t(locale, 'update.updated', { latest: check.latest, current: currentVersion }),
  };
}

export function detectPackageManager(env: Record<string, string | undefined>): PackageManager {
  const agent = env.npm_config_user_agent ?? '';
  if (agent.startsWith('pnpm/')) return 'pnpm';
  if (agent.startsWith('yarn/')) return 'yarn';
  return 'npm';
}

export function installCommand(
  manager: PackageManager,
  packageName: string,
  version: string,
): [string, string[]] {
  const spec = `${packageName}@${version}`;

  if (manager === 'pnpm') return ['pnpm', ['add', '-g', spec]];
  if (manager === 'yarn') return ['yarn', ['global', 'add', spec]];
  return ['npm', ['install', '-g', spec]];
}

function gitPull(rootDir: string): Promise<number> {
  return runCommand('git', ['-C', rootDir, 'pull', '--ff-only']);
}

function runCommand(command: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit' });

    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code ?? 1));
  });
}

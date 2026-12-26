import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { checkForUpdate, type GitRunner } from './update-check';

export type PackageManager = 'pnpm' | 'yarn' | 'npm';

export interface UpdateOptions {
  packageName: string;
  currentVersion: string;
  /** Explicit npm registry (opt-in via `OPEN_MOBILE_REGISTRY`). */
  registry?: string;
  /** Project root, used to tell a git checkout from a global npm install. */
  rootDir?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  gitRun?: GitRunner;
  install?: (command: string, args: string[]) => Promise<number>;
  gitPull?: (rootDir: string) => Promise<number>;
}

export interface UpdateOutcome {
  status: 'updated' | 'up-to-date' | 'failed';
  current: string;
  latest?: string;
  message: string;
}

export async function runUpdate(options: UpdateOptions): Promise<UpdateOutcome> {
  const { packageName, currentVersion, rootDir } = options;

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
      message: '无法从 registry 获取最新版本，请检查网络或 OPEN_MOBILE_REGISTRY',
    };
  }

  if (check.source === 'git' && check.latest === undefined) {
    return {
      status: 'failed',
      current: currentVersion,
      message: '无法读取上游分支（git fetch 失败或没有配置上游）',
    };
  }

  if (!check.source) {
    return {
      status: 'failed',
      current: currentVersion,
      message: '当前不是 git 检出，也没有配置 OPEN_MOBILE_REGISTRY，无法检查或执行更新。',
    };
  }

  if (!check.updateAvailable) {
    return {
      status: 'up-to-date',
      current: currentVersion,
      latest: check.latest,
      message: `已是最新版本 v${currentVersion}`,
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
        message: `git pull 失败（退出码 ${exitCode}）。请手动执行 git pull，或先处理本地改动。`,
      };
    }

    const target = check.latest ? `v${check.latest}` : '最新提交';
    return {
      status: 'updated',
      current: currentVersion,
      latest: check.latest,
      message: `源码已更新到 ${target}（原来 v${currentVersion}）。请运行 vp install && vp run build 重新构建。`,
    };
  }

  if (!check.latest) {
    return {
      status: 'failed',
      current: currentVersion,
      message: '无法获取最新版本，请检查网络或 OPEN_MOBILE_REGISTRY',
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
      message: `更新失败：${command} ${args.join(' ')} 退出码 ${exitCode}`,
    };
  }

  return {
    status: 'updated',
    current: currentVersion,
    latest: check.latest,
    message: `已更新到 v${check.latest}（原来 v${currentVersion}）`,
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

import http from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createAdbClient, type AdbDevice } from '../device/adb';
import { listAvailableModels } from '../agent/pi-runtime';
import { checkForUpdate, isNewerVersion, type GitRunner } from './update-check';

const MIN_NODE_MAJOR = 20;

export type DoctorStatus = 'ok' | 'warn' | 'fail';

export interface DoctorCheck {
  name: string;
  status: DoctorStatus;
  detail: string;
  hint?: string;
}

export interface DoctorOptions {
  distDir: string;
  host: string;
  port: number;
  currentVersion: string;
  packageName?: string;
  /** Project root; a git checkout checks its upstream branch. */
  rootDir?: string;
  registry?: string;
  fetchImpl?: typeof fetch;
  gitRun?: GitRunner;
  listModels?: () => Array<{ provider: string }>;
  listAdbDevices?: () => Promise<AdbDevice[]>;
  nodeVersion?: string;
}

export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
}

export async function runDoctor(options: DoctorOptions): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [
    checkNode(options.nodeVersion ?? process.versions.node),
    checkDist(options.distDir),
    checkPiModels(options.listModels ?? listAvailableModels),
    await checkAdb(options.listAdbDevices ?? (() => createAdbClient().listDevices())),
    await checkPort(options.host, options.port),
    await checkUpdate(options),
  ];

  return { ok: checks.every((check) => check.status !== 'fail'), checks };
}

function checkNode(version: string): DoctorCheck {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  if (Number.isFinite(major) && major >= MIN_NODE_MAJOR) {
    return { name: 'Node.js', status: 'ok', detail: `v${version}` };
  }

  return {
    name: 'Node.js',
    status: 'fail',
    detail: `v${version}（需要 >= ${MIN_NODE_MAJOR}）`,
    hint: '升级 Node.js 后重试',
  };
}

function checkDist(distDir: string): DoctorCheck {
  const entry = path.join(distDir, 'index.html');
  if (existsSync(entry)) {
    return { name: 'Web build', status: 'ok', detail: distDir };
  }

  return {
    name: 'Web build',
    status: 'fail',
    detail: `${entry} 不存在`,
    hint: '运行 vp build 构建前端，或用 --dist 指定已构建的目录',
  };
}

function checkPiModels(listModels: () => Array<{ provider: string }>): DoctorCheck {
  try {
    const models = listModels();
    if (models.length === 0) {
      return {
        name: 'Pi agent',
        status: 'warn',
        detail: '没有可用模型',
        hint: '在终端运行 pi 配置凭据，或设置 OPENMOB_AI_API_KEY / OPENMOB_DEEPSEEK_API_KEY',
      };
    }

    const providers = [...new Set(models.map((model) => model.provider))].sort();
    return {
      name: 'Pi agent',
      status: 'ok',
      detail: `${models.length} 个可用模型（${providers.join(', ')}）`,
    };
  } catch (error) {
    return {
      name: 'Pi agent',
      status: 'fail',
      detail: `Pi SDK 初始化失败：${error instanceof Error ? error.message : String(error)}`,
      hint: '检查 vite-plus 依赖是否安装完整：vp install',
    };
  }
}

export async function checkAdb(listDevices: () => Promise<AdbDevice[]>): Promise<DoctorCheck> {
  try {
    const devices = await listDevices();
    const ready = devices.filter((device) => device.state === 'device');
    const unauthorized = devices.filter((device) => device.state === 'unauthorized');
    if (ready.length > 0) {
      return {
        name: 'ADB',
        status: 'ok',
        detail: `${ready.length} 台已授权设备（${ready.map((device) => device.serial).join(', ')}）`,
      };
    }
    if (unauthorized.length > 0) {
      return {
        name: 'ADB',
        status: 'warn',
        detail: `${unauthorized.length} 台设备等待 USB 调试授权（${unauthorized.map((device) => device.serial).join(', ')}）`,
        hint: '在手机上确认“允许 USB 调试”弹窗后重试',
      };
    }
    return {
      name: 'ADB',
      status: 'warn',
      detail: 'adb 可用，但没有连接 Android 设备',
      hint: '用 USB 连接手机并开启 USB 调试，或启动一台 Android 模拟器',
    };
  } catch (error) {
    return {
      name: 'ADB',
      status: 'fail',
      detail: error instanceof Error ? error.message : String(error),
      hint: '安装 Android platform-tools 并把 adb 加入 PATH（可用 ADB_PATH 指定路径）',
    };
  }
}

function checkPort(host: string, port: number): Promise<DoctorCheck> {
  return new Promise((resolve) => {
    const server = http.createServer();

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve({
          name: 'Port',
          status: 'warn',
          detail: `${host}:${port} 已被占用`,
          hint: `换一个端口：openmob --port ${port + 1}`,
        });
        return;
      }

      resolve({
        name: 'Port',
        status: 'fail',
        detail: `${host}:${port} 不可用：${error.message}`,
      });
    });

    server.listen(port, host, () => {
      server.close(() => {
        resolve({ name: 'Port', status: 'ok', detail: `${host}:${port} 可用` });
      });
    });
  });
}

async function checkUpdate(options: DoctorOptions): Promise<DoctorCheck> {
  if (!options.packageName && !options.rootDir) {
    return { name: 'Update', status: 'ok', detail: `v${options.currentVersion}` };
  }

  const result = await checkForUpdate({
    currentVersion: options.currentVersion,
    packageName: options.packageName ?? 'openmob',
    rootDir: options.rootDir,
    registry: options.registry,
    fetchImpl: options.fetchImpl,
    gitRun: options.gitRun,
  });

  if (!result.source) {
    return {
      name: 'Update',
      status: 'warn',
      detail: '无法检查更新',
      hint: '设置 OPENMOB_REGISTRY 指定 npm registry，或在 git 仓库里运行',
    };
  }

  if (result.source === 'git' && result.latest === undefined) {
    return {
      name: 'Update',
      status: 'warn',
      detail: '无法读取上游分支',
      hint: '检查 git remote 与网络后重试',
    };
  }

  if (result.updateAvailable) {
    const detail =
      result.latest && isNewerVersion(result.latest, options.currentVersion)
        ? `有新版本 v${result.latest}（当前 v${options.currentVersion}）`
        : `落后上游 ${result.behind ?? 0} 个提交`;

    return {
      name: 'Update',
      status: 'warn',
      detail,
      hint: '运行 openmob update 升级',
    };
  }

  return { name: 'Update', status: 'ok', detail: `已是最新（v${options.currentVersion}）` };
}

export function formatDoctorReport(report: DoctorReport) {
  const lines: string[] = ['', '  openmob doctor', ''];
  const icons: Record<DoctorStatus, string> = { ok: '✔', warn: '!', fail: '✖' };

  for (const check of report.checks) {
    lines.push(`  ${icons[check.status]} ${check.name.padEnd(11)} ${check.detail}`);
    if (check.hint) {
      lines.push(`    ${' '.repeat(11)} → ${check.hint}`);
    }
  }

  lines.push('');
  lines.push(report.ok ? '  No blocking problems found.' : '  Some checks failed.');
  lines.push('');
  return lines.join('\n');
}

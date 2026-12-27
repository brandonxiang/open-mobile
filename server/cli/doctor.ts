import http from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createAdbClient, type AdbDevice } from '../device/adb';
import { listAvailableModels } from '../agent/pi-runtime';
import { t, type ServerLocale } from '../i18n';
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
  /** Language for check details and hints (default zh). */
  locale?: ServerLocale;
}

export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
}

export async function runDoctor(options: DoctorOptions): Promise<DoctorReport> {
  const locale = options.locale ?? 'zh';
  const checks: DoctorCheck[] = [
    checkNode(options.nodeVersion ?? process.versions.node, locale),
    checkDist(options.distDir, locale),
    checkPiModels(options.listModels ?? listAvailableModels, locale),
    await checkAdb(options.listAdbDevices ?? (() => createAdbClient().listDevices()), locale),
    await checkPort(options.host, options.port, locale),
    await checkUpdate(options, locale),
  ];

  return { ok: checks.every((check) => check.status !== 'fail'), checks };
}

function checkNode(version: string, locale: ServerLocale): DoctorCheck {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  if (Number.isFinite(major) && major >= MIN_NODE_MAJOR) {
    return { name: 'Node.js', status: 'ok', detail: `v${version}` };
  }

  return {
    name: 'Node.js',
    status: 'fail',
    detail: t(locale, 'doctor.node.version', { version, major: MIN_NODE_MAJOR }),
    hint: t(locale, 'doctor.node.hint'),
  };
}

function checkDist(distDir: string, locale: ServerLocale): DoctorCheck {
  const entry = path.join(distDir, 'index.html');
  if (existsSync(entry)) {
    return { name: 'Web build', status: 'ok', detail: distDir };
  }

  return {
    name: 'Web build',
    status: 'fail',
    detail: t(locale, 'doctor.web.missing', { entry }),
    hint: t(locale, 'doctor.web.hint'),
  };
}

function checkPiModels(
  listModels: () => Array<{ provider: string }>,
  locale: ServerLocale,
): DoctorCheck {
  try {
    const models = listModels();
    if (models.length === 0) {
      return {
        name: 'Pi agent',
        status: 'warn',
        detail: t(locale, 'doctor.models.none'),
        hint: t(locale, 'doctor.models.hint'),
      };
    }

    const providers = [...new Set(models.map((model) => model.provider))].sort();
    return {
      name: 'Pi agent',
      status: 'ok',
      detail: t(locale, 'doctor.models.ok', {
        count: models.length,
        providers: providers.join(', '),
      }),
    };
  } catch (error) {
    return {
      name: 'Pi agent',
      status: 'fail',
      detail: t(locale, 'doctor.models.error', {
        error: error instanceof Error ? error.message : String(error),
      }),
      hint: t(locale, 'doctor.models.errorHint'),
    };
  }
}

export async function checkAdb(
  listDevices: () => Promise<AdbDevice[]>,
  locale: ServerLocale = 'zh',
): Promise<DoctorCheck> {
  try {
    const devices = await listDevices();
    const ready = devices.filter((device) => device.state === 'device');
    const unauthorized = devices.filter((device) => device.state === 'unauthorized');
    if (ready.length > 0) {
      return {
        name: 'ADB',
        status: 'ok',
        detail: t(locale, 'doctor.adb.ready', {
          count: ready.length,
          devices: ready.map((device) => device.serial).join(', '),
        }),
      };
    }
    if (unauthorized.length > 0) {
      return {
        name: 'ADB',
        status: 'warn',
        detail: t(locale, 'doctor.adb.unauthorized', {
          count: unauthorized.length,
          devices: unauthorized.map((device) => device.serial).join(', '),
        }),
        hint: t(locale, 'doctor.adb.unauthorizedHint'),
      };
    }
    return {
      name: 'ADB',
      status: 'warn',
      detail: t(locale, 'doctor.adb.none'),
      hint: t(locale, 'doctor.adb.noneHint'),
    };
  } catch (error) {
    return {
      name: 'ADB',
      status: 'fail',
      detail: error instanceof Error ? error.message : String(error),
      hint: t(locale, 'doctor.adb.missingHint'),
    };
  }
}

function checkPort(host: string, port: number, locale: ServerLocale): Promise<DoctorCheck> {
  return new Promise((resolve) => {
    const server = http.createServer();

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve({
          name: 'Port',
          status: 'warn',
          detail: t(locale, 'doctor.port.busy', { host, port }),
          hint: t(locale, 'doctor.port.busyHint', { next: port + 1 }),
        });
        return;
      }

      resolve({
        name: 'Port',
        status: 'fail',
        detail: t(locale, 'doctor.port.error', { host, port, message: error.message }),
      });
    });

    server.listen(port, host, () => {
      server.close(() => {
        resolve({
          name: 'Port',
          status: 'ok',
          detail: t(locale, 'doctor.port.ok', { host, port }),
        });
      });
    });
  });
}

async function checkUpdate(options: DoctorOptions, locale: ServerLocale): Promise<DoctorCheck> {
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
      detail: t(locale, 'doctor.update.unavailable'),
      hint: t(locale, 'doctor.update.unavailableHint'),
    };
  }

  if (result.source === 'git' && result.latest === undefined) {
    return {
      name: 'Update',
      status: 'warn',
      detail: t(locale, 'doctor.update.noUpstream'),
      hint: t(locale, 'doctor.update.noUpstreamHint'),
    };
  }

  if (result.updateAvailable) {
    const detail =
      result.latest && isNewerVersion(result.latest, options.currentVersion)
        ? t(locale, 'doctor.update.available', {
            latest: result.latest,
            current: options.currentVersion,
          })
        : t(locale, 'doctor.update.behind', { behind: result.behind ?? 0 });

    return {
      name: 'Update',
      status: 'warn',
      detail,
      hint: t(locale, 'doctor.update.prompt'),
    };
  }

  return {
    name: 'Update',
    status: 'ok',
    detail: t(locale, 'doctor.update.ok', { current: options.currentVersion }),
  };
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

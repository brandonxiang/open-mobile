import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOpenMobServer } from './http/server';
import { createAdbClient } from './device/adb';
import { localeFromEnv, localizeErrorMessage, t } from './i18n';
import { CLI_USAGE, DEFAULT_PORT, parseCliArgs } from './cli/args';
import { resolveDeviceSerial } from './device/device-context';
import { formatDoctorReport, runDoctor } from './cli/doctor';
import { listMemories, readMemory } from './memory/memory-store';
import { replayMemoryById } from './memory/replay-engine';
import { listReplayRuns } from './memory/replay-history';
import { formatSchedule } from './memory/schedule';
import { runUpdate } from './cli/update';
import { checkForUpdate, updateCheckDisabled } from './cli/update-check';

const MAX_PORT_ATTEMPTS = 10;

function projectRoot() {
  // Works from both `server/cli.ts` (source) and `dist-server/cli.mjs` (packed).
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function readPackageInfo() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(projectRoot(), 'package.json'), 'utf8')) as {
      name?: string;
      version?: string;
    };
    return { name: pkg.name ?? 'openmob', version: pkg.version ?? '0.0.0' };
  } catch {
    return { name: 'openmob', version: '0.0.0' };
  }
}

function openBrowser(url: string) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];

  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // Opening the browser is best-effort.
  }
}

function listen(server: ReturnType<typeof createOpenMobServer>, host: string, port: number) {
  return new Promise<number>((resolve, reject) => {
    let attempt = 0;
    let currentPort = port;

    const tryListen = () => {
      const onError = (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' && attempt < MAX_PORT_ATTEMPTS) {
          attempt += 1;
          currentPort += 1;
          tryListen();
          return;
        }
        reject(error);
      };

      server.once('error', onError);
      server.listen(currentPort, host, () => {
        server.off('error', onError);
        const address = server.address() as AddressInfo | null;
        resolve(address?.port ?? currentPort);
      });
    };

    tryListen();
  });
}

export async function runCli(argv: string[] = process.argv.slice(2)) {
  const locale = localeFromEnv(process.env);
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    console.error(`openmob: ${error instanceof Error ? error.message : String(error)}`);
    console.error(`\n${CLI_USAGE}`);
    process.exitCode = 1;
    return;
  }

  const { name, version } = readPackageInfo();

  if (options.help || options.command === 'help') {
    console.log(CLI_USAGE);
    return;
  }

  if (options.version) {
    console.log(version);
    return;
  }

  const distDir = path.resolve(options.distDir ?? path.join(projectRoot(), 'dist'));

  if (options.command === 'doctor') {
    const report = await runDoctor({
      distDir,
      host: options.host,
      port: options.port,
      currentVersion: version,
      packageName: name,
      rootDir: projectRoot(),
      locale,
    });
    console.log(formatDoctorReport(report));
    if (!report.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === 'update') {
    const outcome = await runUpdate({
      packageName: name,
      currentVersion: version,
      rootDir: projectRoot(),
      locale,
    });
    console.log(outcome.message);
    if (outcome.status === 'failed') {
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === 'memories') {
    const memories = listMemories();
    if (memories.length === 0) {
      console.log(t(locale, 'cli.noMemories'));
      return;
    }
    for (const memory of memories) {
      const lastRun = listReplayRuns(memory.id)[0];
      const last = lastRun
        ? t(locale, 'cli.lastRun', {
            status: t(locale, lastRun.status === 'ok' ? 'cli.runOk' : 'cli.runFailed'),
            time: lastRun.finishedAt,
          })
        : t(locale, 'cli.neverRun');
      const schedule = memory.schedule?.enabled
        ? t(locale, 'cli.scheduleSuffix', {
            schedule: formatSchedule(memory.schedule, locale),
            next: memory.nextRunAt ?? t(locale, 'cli.schedulePending'),
          })
        : t(locale, 'cli.unscheduled');
      console.log(
        t(locale, 'cli.memoryLine', {
          id: memory.id,
          name: memory.name,
          source: memory.source,
          steps: memory.steps.length,
          last,
          schedule,
        }),
      );
    }
    return;
  }

  if (options.command === 'replay') {
    const memoryId = options.target;
    if (!memoryId) {
      console.error(t(locale, 'cli.replayNeedsId'));
      process.exitCode = 1;
      return;
    }
    const memory = readMemory(memoryId);
    if (!memory) {
      console.error(t(locale, 'cli.memoryNotFound', { id: memoryId }));
      process.exitCode = 1;
      return;
    }
    const adb = createAdbClient();
    let serial: string | undefined;
    try {
      serial = await resolveDeviceSerial(adb, options.serial);
    } catch (error) {
      console.error(`openmob: ${localizeErrorMessage(error, locale)}`);
      process.exitCode = 1;
      return;
    }
    if (!serial) {
      console.error('openmob: 没有已连接的 Android 设备');
      process.exitCode = 1;
      return;
    }
    const run = await replayMemoryById(memoryId, { adb, serial });
    for (const step of run.steps) {
      const mark = step.status === 'ok' ? '✓' : '✗';
      const suffix = step.error ? ` — ${step.error}` : '';
      console.log(`${mark} ${step.index + 1}. ${step.title}${suffix} (${step.durationMs}ms)`);
    }
    if (run.status === 'ok') {
      console.log(t(locale, 'cli.replayOk', { name: memory.name, count: run.steps.length }));
    } else {
      console.error(
        t(locale, 'cli.replayFailed', {
          name: memory.name,
          error: run.error ?? t(locale, 'cli.unknownError'),
        }),
      );
      process.exitCode = 1;
    }
    return;
  }

  if (!existsSync(path.join(distDir, 'index.html'))) {
    console.error(`openmob: ${path.join(distDir, 'index.html')} not found.`);
    console.error('Build the web app first: vp build');
    process.exitCode = 1;
    return;
  }

  const server = createOpenMobServer({ distDir });

  let port: number;
  try {
    port = await listen(server, options.host, options.port);
  } catch (error) {
    console.error(
      `openmob: failed to listen on ${options.host}:${options.port} — ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exitCode = 1;
    return;
  }

  const url = `http://${options.host}:${port}`;
  console.log('');
  console.log('  OpenMob is running');
  console.log('');
  console.log(`  ➜  Web:       ${url}`);
  console.log(`  ➜  Agent API: ${url}/api/agent/models`);
  if (port !== options.port && options.port !== DEFAULT_PORT) {
    console.log(`  ➜  Port ${options.port} was busy, using ${port}`);
  }
  console.log('  ➜  Press Ctrl+C to stop');
  console.log('');

  if (options.open) {
    openBrowser(url);
  }

  if (!updateCheckDisabled()) {
    void checkForUpdate({
      packageName: name,
      currentVersion: version,
      rootDir: projectRoot(),
    }).then((result) => {
      if (!result.updateAvailable) return;

      const detail = result.latest
        ? t(locale, 'cli.newVersion', { latest: result.latest })
        : t(locale, 'cli.behindUpstream', { behind: result.behind ?? 0 });
      console.log(t(locale, 'cli.updateNotice', { detail, current: result.current }));
      console.log('');
    });
  }

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

runCli().catch((error) => {
  console.error(`openmob: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOpenMobileServer } from './http-server';
import { CLI_USAGE, DEFAULT_PORT, parseCliArgs } from './cli-args';
import { formatDoctorReport, runDoctor } from './doctor';
import { runUpdate } from './update';
import { checkForUpdate, updateCheckDisabled } from './update-check';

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
    return { name: pkg.name ?? 'open-mobile', version: pkg.version ?? '0.0.0' };
  } catch {
    return { name: 'open-mobile', version: '0.0.0' };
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

function listen(server: ReturnType<typeof createOpenMobileServer>, host: string, port: number) {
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
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    console.error(`open-mobile: ${error instanceof Error ? error.message : String(error)}`);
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
    });
    console.log(outcome.message);
    if (outcome.status === 'failed') {
      process.exitCode = 1;
    }
    return;
  }

  if (!existsSync(path.join(distDir, 'index.html'))) {
    console.error(`open-mobile: ${path.join(distDir, 'index.html')} not found.`);
    console.error('Build the web app first: vp build');
    process.exitCode = 1;
    return;
  }

  const server = createOpenMobileServer({ distDir });

  let port: number;
  try {
    port = await listen(server, options.host, options.port);
  } catch (error) {
    console.error(
      `open-mobile: failed to listen on ${options.host}:${options.port} — ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exitCode = 1;
    return;
  }

  const url = `http://${options.host}:${port}`;
  console.log('');
  console.log('  OpenMobile is running');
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
        ? `有新版本 v${result.latest}`
        : `落后上游 ${result.behind} 个提交`;
      console.log(`  ⬆  ${detail}（当前 v${result.current}），运行 open-mobile update 升级`);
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
  console.error(`open-mobile: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

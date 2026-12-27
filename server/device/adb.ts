import { spawn, type ChildProcess } from 'node:child_process';

export interface AdbExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface AdbBinaryResult {
  exitCode: number;
  stdout: Buffer;
  stderr: string;
}

export interface AdbRunOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** Runs the `adb` executable. Tests inject a fake implementation. */
export interface AdbRunner {
  exec(args: string[], options?: AdbRunOptions): Promise<AdbBinaryResult>;
}

export interface AdbSpawner {
  spawn(args: string[]): ChildProcess;
}

export type AdbDeviceState = 'device' | 'unauthorized' | 'offline' | 'unknown';

export interface AdbDevice {
  serial: string;
  state: AdbDeviceState;
  model?: string;
  product?: string;
  device?: string;
}

export interface SpawnedAdbProcess {
  lines: () => string[];
  exited: Promise<number | null>;
  kill: () => void;
}

export interface AdbClient {
  listDevices(): Promise<AdbDevice[]>;
  /** Runs a raw shell command string on the device (`adb shell <command>`). */
  shell(serial: string, command: string): Promise<AdbExecResult>;
  /** Runs an argument vector on the device, escaping each argument. */
  shellArgs(serial: string, args: string[]): Promise<AdbExecResult>;
  /** Runs `adb exec-out <command>` and returns raw bytes (e.g. `screencap -p`). */
  execOut(serial: string, command: string): Promise<Buffer>;
  push(serial: string, localPath: string, remotePath: string): Promise<void>;
  /** Forwards a device socket (`localabstract:scrcpy`) to a random local TCP port. */
  forward(serial: string, remoteSocket: string): Promise<number>;
  removeForward(serial: string, localPort: number): Promise<void>;
  /** Spawns a long-running shell command (the scrcpy server) for the given device. */
  spawnShell(serial: string, command: string): SpawnedAdbProcess;
}

export class AdbError extends Error {
  constructor(
    message: string,
    readonly exitCode?: number,
    readonly stderr?: string,
  ) {
    super(message);
    this.name = 'AdbError';
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;

export function createProcessAdbRunner(adbBinary = process.env.ADB_PATH || 'adb'): AdbRunner {
  return {
    exec(args, options) {
      return new Promise<AdbBinaryResult>((resolve, reject) => {
        const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        const child = spawn(adbBinary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        let settled = false;
        let timedOut = false;

        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          options?.signal?.removeEventListener('abort', onAbort);
          fn();
        };

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, timeoutMs);

        const onAbort = () => {
          child.kill('SIGKILL');
          finish(() => reject(new AdbError('adb command aborted')));
        };
        options?.signal?.addEventListener('abort', onAbort, { once: true });

        child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk));
        child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk));
        child.on('error', (error) => {
          const message =
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? `没有找到 adb 命令（${adbBinary}）。请安装 Android platform-tools 并确认 adb 在 PATH 中。`
              : error.message;
          finish(() => reject(new AdbError(message)));
        });
        child.on('close', (code) => {
          if (timedOut) {
            finish(() => reject(new AdbError(`adb ${args.join(' ')} 超时（${timeoutMs}ms）`)));
            return;
          }
          finish(() =>
            resolve({
              exitCode: code ?? -1,
              stdout: Buffer.concat(stdout),
              stderr: Buffer.concat(stderr).toString('utf8'),
            }),
          );
        });
      });
    },
  };
}

export function createProcessAdbSpawner(adbBinary = process.env.ADB_PATH || 'adb'): AdbSpawner {
  return {
    spawn(args) {
      return spawn(adbBinary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    },
  };
}

export interface CreateAdbClientOptions {
  runner?: AdbRunner;
  spawner?: AdbSpawner;
  adbBinary?: string;
}

export function createAdbClient(options: CreateAdbClientOptions = {}): AdbClient {
  const adbBinary = options.adbBinary ?? process.env.ADB_PATH ?? 'adb';
  const runner = options.runner ?? createProcessAdbRunner(adbBinary);
  const spawner = options.spawner ?? createProcessAdbSpawner(adbBinary);

  const execText = async (args: string[], runOptions?: AdbRunOptions): Promise<AdbExecResult> => {
    const result = await runner.exec(args, runOptions);
    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString('utf8'),
      stderr: result.stderr,
    };
  };

  const deviceArgs = (serial: string, args: string[]) => ['-s', serial, ...args];

  return {
    async listDevices() {
      const result = await execText(['devices', '-l']);
      if (result.exitCode !== 0) {
        throw new AdbError(
          result.stderr.trim() || `adb devices 失败（exit ${result.exitCode}）`,
          result.exitCode,
          result.stderr,
        );
      }
      return parseAdbDevices(result.stdout);
    },

    async shell(serial, command) {
      return execText(deviceArgs(serial, ['shell', command]));
    },

    async shellArgs(serial, args) {
      return execText(deviceArgs(serial, ['shell', joinShellArgs(args)]));
    },

    async execOut(serial, command) {
      const result = await runner.exec(deviceArgs(serial, ['exec-out', command]));
      if (result.exitCode !== 0) {
        throw new AdbError(
          result.stderr.trim() || `adb exec-out 失败（exit ${result.exitCode}）`,
          result.exitCode,
          result.stderr,
        );
      }
      return result.stdout;
    },

    async push(serial, localPath, remotePath) {
      const result = await execText(deviceArgs(serial, ['push', localPath, remotePath]));
      if (result.exitCode !== 0) {
        throw new AdbError(
          result.stderr.trim() || `adb push ${localPath} 失败（exit ${result.exitCode}）`,
          result.exitCode,
          result.stderr,
        );
      }
    },

    async forward(serial, remoteSocket) {
      const result = await execText(deviceArgs(serial, ['forward', 'tcp:0', remoteSocket]));
      if (result.exitCode !== 0) {
        throw new AdbError(
          result.stderr.trim() || `adb forward ${remoteSocket} 失败（exit ${result.exitCode}）`,
          result.exitCode,
          result.stderr,
        );
      }
      const port = Number.parseInt(result.stdout.trim().split(/\s+/).pop() ?? '', 10);
      if (!Number.isInteger(port) || port <= 0) {
        throw new AdbError(`无法解析 adb forward 返回的端口：${result.stdout.trim()}`);
      }
      return port;
    },

    async removeForward(serial, localPort) {
      await execText(deviceArgs(serial, ['forward', '--remove', `tcp:${localPort}`])).catch(
        () => undefined,
      );
    },

    spawnShell(serial, command) {
      return createSpawnedProcess(spawner.spawn(deviceArgs(serial, ['shell', command])));
    },
  };
}

function createSpawnedProcess(child: ChildProcess): SpawnedAdbProcess {
  const lines: string[] = [];
  let buffer = '';
  const pushChunk = (chunk: string) => {
    buffer += chunk;
    const parts = buffer.split(/\r?\n/);
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.length > 0) lines.push(part);
    }
  };
  child.stdout?.on('data', (chunk: Buffer) => pushChunk(chunk.toString('utf8')));
  child.stderr?.on('data', (chunk: Buffer) => pushChunk(chunk.toString('utf8')));

  const exited = new Promise<number | null>((resolve) => {
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      if (buffer.trim().length > 0) {
        lines.push(buffer.trim());
        buffer = '';
      }
      resolve(code);
    });
  });

  return {
    lines: () => lines,
    exited,
    kill() {
      if (child.exitCode === null && !child.killed) {
        child.kill('SIGKILL');
      }
    },
  };
}

/** Parses `adb devices -l` output. */
export function parseAdbDevices(output: string): AdbDevice[] {
  const devices: AdbDevice[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('List of devices') || line.startsWith('*')) continue;
    const tokens = line.split(/\s+/);
    const serial = tokens[0];
    const state = tokens[1];
    if (!serial || !state) continue;
    const extras = new Map<string, string>();
    for (const token of tokens.slice(2)) {
      const index = token.indexOf(':');
      if (index > 0) {
        extras.set(token.slice(0, index), token.slice(index + 1));
      }
    }
    devices.push({
      serial,
      state: normalizeDeviceState(state),
      model: extras.get('model'),
      product: extras.get('product'),
      device: extras.get('device'),
    });
  }
  return devices;
}

function normalizeDeviceState(state: string): AdbDeviceState {
  if (state === 'device') return 'device';
  if (state === 'unauthorized') return 'unauthorized';
  if (state === 'offline') return 'offline';
  return 'unknown';
}

function joinShellArgs(args: string[]) {
  return args.map(escapeShellArg).join(' ');
}

export function escapeShellArg(value: string) {
  if (/^[\w@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

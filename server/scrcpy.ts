import { existsSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BIN as SCRCPY_SERVER_BIN,
  VERSION as SCRCPY_SERVER_VERSION,
} from '@yume-chan/fetch-scrcpy-server';
import { ScrcpyOptions3_3_3 } from '@yume-chan/scrcpy';
import { escapeShellArg, type AdbClient, type SpawnedAdbProcess } from './adb';

export { SCRCPY_SERVER_VERSION };

export const SCRCPY_SERVER_REMOTE_PATH = '/data/local/tmp/scrcpy-server';
const SCRCPY_SOCKET_NAME = 'localabstract:scrcpy';
const CONNECT_TIMEOUT_MS = 15_000;
const CONNECT_RETRY_MS = 100;

export interface ScrcpyVideoMetadata {
  deviceName?: string;
  codec: number;
  width: number;
  height: number;
}

export interface ScrcpySession {
  serial: string;
  metadata: ScrcpyVideoMetadata;
  /** Raw H.264 bytes from the device, starting right after the metadata header. */
  videoStream: ReadableStream<Uint8Array>;
  writeControl(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface StartScrcpySessionOptions {
  onLog?: (line: string) => void;
  /** Overrides the local scrcpy-server jar (tests). */
  serverJarPath?: string;
}

export function createScrcpyOptions() {
  return new ScrcpyOptions3_3_3({
    audio: false,
    control: true,
    maxSize: 1280,
    maxFps: 60,
    video: true,
    videoBitRate: 8_000_000,
    videoCodec: 'h264',
    tunnelForward: true,
  });
}

/** Path of the scrcpy-server jar bundled with `@yume-chan/fetch-scrcpy-server`. */
export function resolveScrcpyServerJar(): string {
  const local = fileURLToPath(SCRCPY_SERVER_BIN);
  if (existsSync(local)) {
    return local;
  }
  const cached = path.join(
    os.tmpdir(),
    'open-mobile',
    `scrcpy-server-${SCRCPY_SERVER_VERSION}.jar`,
  );
  if (existsSync(cached)) {
    return cached;
  }
  throw new Error(
    `找不到 scrcpy-server ${SCRCPY_SERVER_VERSION}（${local}）。请重新运行 "vp install" 下载 scrcpy server。`,
  );
}

export function buildScrcpyServerCommand() {
  const args = [
    `CLASSPATH=${SCRCPY_SERVER_REMOTE_PATH}`,
    'app_process',
    '/',
    'com.genymobile.scrcpy.Server',
    SCRCPY_SERVER_VERSION,
    ...createScrcpyOptions().serialize(),
  ];
  return args.map(escapeShellArg).join(' ');
}

/** Parses the scrcpy 2.x/3.x video socket header (device name + codec + size). */
export function parseScrcpyVideoHeader(header: Buffer): ScrcpyVideoMetadata {
  if (header.length < 64 + 12) {
    throw new Error(`scrcpy 视频头长度不足：${header.length}`);
  }
  const nameEnd = header.indexOf(0, 0);
  const deviceName = header
    .subarray(0, nameEnd > 0 && nameEnd < 64 ? nameEnd : 64)
    .toString('utf8');
  const codec = header.readUInt32BE(64);
  const width = header.readUInt32BE(68);
  const height = header.readUInt32BE(72);
  return {
    deviceName: deviceName || undefined,
    codec,
    width,
    height,
  };
}

/** Buffers bytes read from a socket so a header can be consumed before streaming the rest. */
class SocketReader {
  private buffer: Buffer = Buffer.alloc(0);
  private ended = false;
  private error: Error | undefined;
  private waiting: (() => void) | undefined;

  constructor(private readonly socket: net.Socket) {
    socket.on('readable', () => this.pump());
    socket.on('end', () => this.finish());
    socket.on('close', () => this.finish());
    socket.on('error', (error: Error) => {
      this.error = error;
      this.finish();
    });
  }

  private pump() {
    let chunk: Buffer | null;
    while ((chunk = this.socket.read() as Buffer | null) !== null) {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    }
    this.wake();
  }

  private finish() {
    this.ended = true;
    this.wake();
  }

  private wake() {
    const waiting = this.waiting;
    this.waiting = undefined;
    waiting?.();
  }

  async readExactly(length: number): Promise<Buffer> {
    while (this.buffer.length < length) {
      if (this.error) throw this.error;
      if (this.ended) {
        throw new Error(`scrcpy 连接提前关闭（已读取 ${this.buffer.length}/${length} 字节）`);
      }
      await new Promise<void>((resolve) => {
        this.waiting = resolve;
      });
    }
    const result = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return result;
  }

  toStream(): ReadableStream<Uint8Array> {
    const leftover = this.buffer;
    this.buffer = Buffer.alloc(0);
    this.socket.removeAllListeners('readable');
    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        if (leftover.length > 0) {
          controller.enqueue(new Uint8Array(leftover));
        }
        this.socket.on('data', (chunk: Buffer) => {
          controller.enqueue(new Uint8Array(chunk));
        });
        this.socket.on('end', () => {
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        });
        this.socket.on('error', (error: Error) => {
          try {
            controller.error(error);
          } catch {
            // Already errored.
          }
        });
      },
      cancel: () => {
        this.socket.destroy();
      },
    });
  }
}

function connectTcpOnce(port: number): Promise<net.Socket> {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const onError = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      socket.off('error', onError);
      resolve(socket);
    });
  });
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startScrcpySession(
  adb: AdbClient,
  serial: string,
  options: StartScrcpySessionOptions = {},
): Promise<ScrcpySession> {
  const jarPath = options.serverJarPath ?? resolveScrcpyServerJar();
  const logs: string[] = [];
  const onLog = (line: string) => {
    logs.push(line);
    options.onLog?.(line);
  };

  let serverProcess: SpawnedAdbProcess | undefined;
  let forwardPort: number | undefined;
  let videoSocket: net.Socket | undefined;
  let controlSocket: net.Socket | undefined;
  let closed = false;
  let logTimer: NodeJS.Timeout | undefined;
  let drainedLines = 0;
  const drainLogs = () => {
    const lines = serverProcess?.lines() ?? [];
    while (drainedLines < lines.length) {
      const line = lines[drainedLines];
      drainedLines += 1;
      if (line) onLog(line);
    }
  };

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    if (logTimer) clearInterval(logTimer);
    videoSocket?.destroy();
    controlSocket?.destroy();
    serverProcess?.kill();
    if (forwardPort !== undefined) {
      await adb.removeForward(serial, forwardPort).catch(() => undefined);
    }
  };

  try {
    await adb.push(serial, jarPath, SCRCPY_SERVER_REMOTE_PATH);
    forwardPort = await adb.forward(serial, SCRCPY_SOCKET_NAME);
    serverProcess = adb.spawnShell(serial, buildScrcpyServerCommand());
    logTimer = setInterval(drainLogs, 100);
    const serverExited = serverProcess.exited.then((code) => {
      drainLogs();
      throw new Error(
        `scrcpy server 已退出（exit ${code ?? 'unknown'}）${logs.length > 0 ? `\nscrcpy server 输出：\n${logs.join('\n')}` : ''}`,
      );
    });
    serverExited.catch(() => undefined);

    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    // With `adb forward`, TCP connect succeeds immediately even before the device-side scrcpy
    // server is listening; the server's dummy byte proves the socket is actually connected.
    // Retry the whole connect + dummy-byte handshake until it succeeds or the server exits.
    const established = await Promise.race([
      (async () => {
        let lastError: unknown;
        while (Date.now() < deadline) {
          let video: net.Socket | undefined;
          try {
            video = await connectTcpOnce(forwardPort as number);
            const reader = new SocketReader(video);
            await reader.readExactly(1);
            return { video, reader };
          } catch (error) {
            lastError = error;
            video?.destroy();
            await delay(CONNECT_RETRY_MS);
          }
        }
        throw new Error(
          `连接 scrcpy 端口 ${forwardPort} 超时：${lastError instanceof Error ? lastError.message : String(lastError)}`,
        );
      })(),
      serverExited,
    ]);
    videoSocket = established.video;
    const reader = established.reader;

    const control = await connectTcpOnce(forwardPort as number);
    controlSocket = control;
    onLog(`scrcpy server ready on port ${forwardPort}`);

    const header = await Promise.race([reader.readExactly(64 + 12), serverExited]);
    const metadata = parseScrcpyVideoHeader(header);
    const videoStream = reader.toStream();

    const activeControl = control;
    activeControl.on('error', () => undefined);
    // Device messages (clipboard etc.) are not consumed by the UI; drain to keep the socket healthy.
    activeControl.pause();

    const activeVideo = videoSocket;
    activeVideo.on('close', () => {
      void cleanup();
    });

    return {
      serial,
      metadata,
      videoStream,
      writeControl(bytes) {
        return new Promise<void>((resolve, reject) => {
          if (closed || activeControl.destroyed) {
            reject(new Error('scrcpy control socket 已关闭'));
            return;
          }
          activeControl.write(bytes, (error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        });
      },
      close: cleanup,
    };
  } catch (error) {
    drainLogs();
    await cleanup();
    const message = error instanceof Error ? error.message : String(error);
    const output = logs.join('\n');
    if (output && !message.includes('[server]')) {
      throw new Error(`${message}\nscrcpy server 输出：\n${output}`);
    }
    throw error;
  }
}

// @vitest-environment node
import net from 'node:net';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient, SpawnedAdbProcess } from '../adb';
import {
  buildScrcpyServerCommand,
  parseScrcpyVideoHeader,
  resolveScrcpyServerJar,
  startScrcpySession,
} from '../scrcpy';

const H264_CODEC_ID = 0x68_32_36_34;

function encodeHeader(deviceName: string, width: number, height: number) {
  const header = Buffer.alloc(1 + 64 + 12);
  header.writeUInt8(0, 0); // dummy byte
  header.write(deviceName, 1, 64, 'utf8');
  header.writeUInt32BE(H264_CODEC_ID, 1 + 64);
  header.writeUInt32BE(width, 1 + 68);
  header.writeUInt32BE(height, 1 + 72);
  return header;
}

describe('scrcpy server bootstrap helpers', () => {
  it('builds the device shell command with scrcpy options', () => {
    const command = buildScrcpyServerCommand();

    expect(command).toContain('CLASSPATH=/data/local/tmp/scrcpy-server');
    expect(command).toContain('app_process / com.genymobile.scrcpy.Server 3.3.3');
    expect(command).toContain('max_size=1280');
    expect(command).toContain('max_fps=60');
    expect(command).toContain('tunnel_forward=true');
    expect(command).toContain('audio=false');
  });

  it('parses the video socket header', () => {
    const header = encodeHeader('Pixel 8', 1080, 2400).subarray(1);

    expect(parseScrcpyVideoHeader(header)).toEqual({
      deviceName: 'Pixel 8',
      codec: H264_CODEC_ID,
      width: 1080,
      height: 2400,
    });
  });

  it('locates the bundled scrcpy-server jar', () => {
    expect(resolveScrcpyServerJar()).toMatch(/scrcpy-server.*\.jar|server\.bin$/);
  });
});

describe('startScrcpySession', () => {
  it('pumps video bytes and forwards control bytes over TCP', async () => {
    const videoChunks: Buffer[] = [Buffer.from('video-1'), Buffer.from('video-2')];
    const controlReceived: Buffer[] = [];
    let pushCount = 0;

    const server = net.createServer((socket) => {
      const index = pushCount;
      pushCount += 1;
      if (index === 0) {
        socket.write(encodeHeader('Pixel 8', 1080, 2400));
        for (const chunk of videoChunks) {
          socket.write(chunk);
        }
      } else {
        socket.on('data', (chunk: Buffer) => controlReceived.push(chunk));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    const killed = vi.fn();
    const spawnShell = vi.fn((): SpawnedAdbProcess => ({
      lines: () => [],
      exited: new Promise<number | null>(() => undefined),
      kill: killed,
    }));
    const push = vi.fn(async () => undefined);
    const forward = vi.fn(async () => port);
    const removeForward = vi.fn(async () => undefined);
    const adb = { push, forward, removeForward, spawnShell } as unknown as AdbClient;

    const logs: string[] = [];
    const session = await startScrcpySession(adb, 'serial-1', {
      serverJarPath: '/tmp/fake-scrcpy-server.jar',
      onLog: (line) => logs.push(line),
    });

    expect(push).toHaveBeenCalledWith(
      'serial-1',
      '/tmp/fake-scrcpy-server.jar',
      '/data/local/tmp/scrcpy-server',
    );
    expect(forward).toHaveBeenCalledWith('serial-1', 'localabstract:scrcpy');
    expect(spawnShell).toHaveBeenCalledWith('serial-1', buildScrcpyServerCommand());
    expect(session.metadata).toEqual({
      deviceName: 'Pixel 8',
      codec: H264_CODEC_ID,
      width: 1080,
      height: 2400,
    });

    const reader = session.videoStream.getReader();
    const chunks: Buffer[] = [];
    let received = '';
    while (received.length < 'video-1video-2'.length) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value!));
      received += Buffer.from(value!).toString();
    }
    expect(Buffer.concat(chunks).toString()).toContain('video-1video-2');

    await session.writeControl(Buffer.from([1, 2, 3]));
    await vi.waitFor(() => {
      expect(controlReceived.length).toBeGreaterThan(0);
    });
    expect(Buffer.concat(controlReceived)).toEqual(Buffer.from([1, 2, 3]));

    await reader.cancel();
    await session.close();
    expect(killed).toHaveBeenCalled();
    expect(removeForward).toHaveBeenCalledWith('serial-1', port);
    expect(logs.some((line) => line.includes('scrcpy server ready'))).toBe(true);

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('retries when adb forward accepts before the device socket is ready', async () => {
    let connections = 0;
    let controlReceived = Buffer.alloc(0);
    const server = net.createServer((socket) => {
      const index = connections;
      connections += 1;
      if (index === 0) {
        // Simulates `adb forward`: TCP connect succeeds but the device socket is not there yet.
        socket.destroy();
        return;
      }
      if (index === 1) {
        socket.write(encodeHeader('Pixel 8', 1080, 2400));
        setTimeout(() => {
          socket.write(Buffer.from('video-x'));
        }, 20);
        return;
      }
      socket.on('data', (chunk: Buffer) => {
        controlReceived = Buffer.concat([controlReceived, chunk]);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;

    const adb = {
      push: vi.fn(async () => undefined),
      forward: vi.fn(async () => port),
      removeForward: vi.fn(async () => undefined),
      spawnShell: vi.fn((): SpawnedAdbProcess => ({
        lines: () => [],
        exited: new Promise<number | null>(() => undefined),
        kill: vi.fn(),
      })),
    } as unknown as AdbClient;

    const session = await startScrcpySession(adb, 'serial-1', {
      serverJarPath: '/tmp/fake.jar',
    });

    expect(session.metadata).toMatchObject({ width: 1080, height: 2400 });
    expect(connections).toBeGreaterThanOrEqual(2);
    const reader = session.videoStream.getReader();
    let text = '';
    while (!text.includes('video-x')) {
      const { done, value } = await reader.read();
      if (done) break;
      text += Buffer.from(value!).toString();
    }
    expect(text).toContain('video-x');

    await session.writeControl(Buffer.from([9]));
    await vi.waitFor(() => {
      expect(controlReceived.equals(Buffer.from([9]))).toBe(true);
    });

    await reader.cancel();
    await session.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('fails with the server output when scrcpy exits early', async () => {
    const adb = {
      push: vi.fn(async () => undefined),
      forward: vi.fn(async () => 1),
      removeForward: vi.fn(async () => undefined),
      spawnShell: vi.fn((): SpawnedAdbProcess => ({
        lines: () => ['java.lang.IllegalArgumentException: bad option'],
        exited: Promise.resolve(1),
        kill: vi.fn(),
      })),
    } as unknown as AdbClient;

    await expect(
      startScrcpySession(adb, 'serial-1', { serverJarPath: '/tmp/fake.jar' }),
    ).rejects.toThrow(/scrcpy server 已退出/);
  });
});

// @vitest-environment node
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import { createDeviceRoutes } from '../device-routes';
import type { ScrcpySession } from '../../device/scrcpy';

const FRAME = { metadata: 1, video: 2, log: 3, error: 4, phase: 5 } as const;

interface ParsedFrame {
  type: number;
  payload: Buffer;
}

function parseFrames(bytes: Buffer): ParsedFrame[] {
  const frames: ParsedFrame[] = [];
  let offset = 0;
  while (offset + 5 <= bytes.length) {
    const type = bytes.readUInt8(offset);
    const length = bytes.readUInt32BE(offset + 1);
    if (offset + 5 + length > bytes.length) break;
    frames.push({ type, payload: bytes.subarray(offset + 5, offset + 5 + length) });
    offset += 5 + length;
  }
  return frames;
}

function createFakeSession(closed: () => void): ScrcpySession {
  const videoStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('video-a'));
      controller.enqueue(new TextEncoder().encode('video-b'));
      controller.close();
    },
  });
  return {
    serial: 'serial-1',
    metadata: { deviceName: 'Pixel 8', codec: 0x68_32_36_34, width: 1080, height: 2400 },
    videoStream,
    writeControl: vi.fn(async () => undefined),
    close: vi.fn(async () => closed()),
  };
}

async function startServer(routes: ReturnType<typeof createDeviceRoutes>) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void routes.handle(url.pathname, req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe('device routes', () => {
  let server: http.Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  it('lists devices from adb', async () => {
    const adb = {
      listDevices: vi.fn(async () => [
        { serial: 'serial-1', state: 'device' as const, model: 'Pixel 8' },
      ]),
    } as unknown as AdbClient;
    const routes = createDeviceRoutes({ adb });
    const started = await startServer(routes);
    server = started.server;

    const response = await fetch(`${started.baseUrl}/api/device/devices`);
    const payload = (await response.json()) as {
      ok: boolean;
      devices: Array<{ serial: string; name: string; state: string }>;
    };

    expect(payload.ok).toBe(true);
    expect(payload.devices).toEqual([
      {
        serial: 'serial-1',
        state: 'device',
        model: 'Pixel 8',
        product: undefined,
        name: 'Pixel 8',
      },
    ]);
  });

  it('streams metadata and video frames, then accepts control and shell calls', async () => {
    const closeSpy = vi.fn();
    const session = createFakeSession(closeSpy);
    const shellArgs = vi.fn(async () => ({ exitCode: 0, stdout: 'ok\n', stderr: '' }));
    const adb = { shellArgs } as unknown as AdbClient;
    const routes = createDeviceRoutes({
      adb,
      startSession: vi.fn(async () => session),
    });
    const started = await startServer(routes);
    server = started.server;

    const response = await fetch(`${started.baseUrl}/api/device/stream?serial=serial-1`);
    const body = Buffer.from(await response.arrayBuffer());
    const frames = parseFrames(body);

    const metadataFrame = frames.find((frame) => frame.type === FRAME.metadata);
    expect(metadataFrame).toBeDefined();
    const metadata = JSON.parse(metadataFrame!.payload.toString()) as {
      sessionId: string;
      serial: string;
      codec: number;
      width: number;
      height: number;
      deviceName?: string;
    };
    expect(metadata).toMatchObject({
      serial: 'serial-1',
      codec: 0x68_32_36_34,
      width: 1080,
      height: 2400,
      deviceName: 'Pixel 8',
    });
    expect(metadata.sessionId).toBeTruthy();

    const video = Buffer.concat(
      frames.filter((frame) => frame.type === FRAME.video).map((frame) => frame.payload),
    ).toString();
    expect(video).toBe('video-avideo-b');

    const phases = frames
      .filter((frame) => frame.type === FRAME.phase)
      .map((frame) => JSON.parse(frame.payload.toString()) as { phase: string });
    expect(phases.map((item) => item.phase)).toEqual([
      'pushing-server',
      'starting-stream',
      'streaming',
    ]);

    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalled();
    });

    const controlResponse = await fetch(`${started.baseUrl}/api/device/control`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId: metadata.sessionId,
        messages: [Buffer.from([1, 2, 3]).toString('base64')],
      }),
    });
    expect(controlResponse.status).toBe(404);

    const shellResponse = await fetch(`${started.baseUrl}/api/device/shell`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1', args: ['getprop', 'ro.product.model'] }),
    });
    expect(await shellResponse.json()).toMatchObject({
      ok: true,
      exitCode: 0,
      stdout: 'ok\n',
    });
    expect(shellArgs).toHaveBeenCalledWith('serial-1', ['getprop', 'ro.product.model']);
  });

  it('writes control messages while the stream is open', async () => {
    let releaseVideo: (() => void) | undefined;
    const videoGate = new Promise<void>((resolve) => {
      releaseVideo = resolve;
    });
    const writeControl = vi.fn(async () => undefined);
    const session: ScrcpySession = {
      serial: 'serial-1',
      metadata: { deviceName: 'Pixel 8', codec: 0x68_32_36_34, width: 1080, height: 2400 },
      videoStream: new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode('video-a'));
          await videoGate;
          controller.close();
        },
      }),
      writeControl,
      close: vi.fn(async () => undefined),
    };
    const adb = {} as AdbClient;
    const routes = createDeviceRoutes({ adb, startSession: vi.fn(async () => session) });
    const started = await startServer(routes);
    server = started.server;

    const response = await fetch(`${started.baseUrl}/api/device/stream?serial=serial-1`);
    const reader = response.body!.getReader();
    let buffered = Buffer.alloc(0);
    let sessionId = '';
    while (!sessionId) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered = Buffer.concat([buffered, Buffer.from(value!)]);
      for (const frame of parseFrames(buffered)) {
        if (frame.type === FRAME.metadata) {
          sessionId = (JSON.parse(frame.payload.toString()) as { sessionId: string }).sessionId;
        }
      }
    }
    expect(sessionId).toBeTruthy();

    const controlResponse = await fetch(`${started.baseUrl}/api/device/control`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, messages: [Buffer.from([1, 2, 3]).toString('base64')] }),
    });
    expect(await controlResponse.json()).toEqual({ ok: true });
    expect(writeControl).toHaveBeenCalledTimes(1);
    expect(Buffer.from((writeControl.mock.calls[0] as unknown as [Buffer])[0])).toEqual(
      Buffer.from([1, 2, 3]),
    );

    releaseVideo?.();
    await reader.cancel();
  });

  it('returns the parsed control tree, foreground package and screen size', async () => {
    const xml = `<hierarchy><node text="签到" resource-id="com.demo:id/checkin" class="android.widget.Button" clickable="true" bounds="[100,200][980,400]" /></hierarchy>`;
    const shell = vi.fn(async (_serial: string, command: string) => {
      if (command.includes('uiautomator dump')) {
        return {
          exitCode: 0,
          stdout: `UI hierchary dumped to: /data/local/tmp/window_dump.xml\n${xml}`,
          stderr: '',
        };
      }
      if (command.includes('wm size')) {
        return { exitCode: 0, stdout: 'Physical size: 1080x2400\n', stderr: '' };
      }
      return {
        exitCode: 0,
        stdout: 'topResumedActivity=ActivityRecord{1a2b u0 com.demo/.MainActivity t5}\n',
        stderr: '',
      };
    });
    const adb = { shell } as unknown as AdbClient;
    const routes = createDeviceRoutes({ adb });
    const started = await startServer(routes);
    server = started.server;

    const response = await fetch(`${started.baseUrl}/api/device/ui`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serial: 'serial-1' }),
    });
    const payload = (await response.json()) as {
      ok: boolean;
      packageName?: string;
      screen?: { width: number; height: number };
      nodes: Array<{ text?: string; id?: string }>;
    };
    expect(payload.ok).toBe(true);
    expect(payload.packageName).toBe('com.demo');
    expect(payload.screen).toEqual({ width: 1080, height: 2400 });
    expect(payload.nodes[0]).toMatchObject({ text: '签到', id: 'com.demo:id/checkin' });

    const missingSerial = await fetch(`${started.baseUrl}/api/device/ui`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingSerial.status).toBe(400);
  });
});

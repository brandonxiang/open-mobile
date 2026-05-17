import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import {
  AdbScrcpyClient,
  AdbScrcpyExitedError,
  AdbScrcpyOptions3_3_3,
} from '@yume-chan/adb-scrcpy';
import { AdbDaemonWebUsbDevice, AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import {
  BIN as SCRCPY_SERVER_BIN,
  VERSION as SCRCPY_SERVER_VERSION,
} from '@yume-chan/fetch-scrcpy-server';
import {
  AndroidMotionEventAction,
  AndroidMotionEventButton,
  AndroidKeyCode,
  AndroidKeyEventAction,
  AndroidKeyEventMeta,
  DefaultServerPath,
  ScrcpyPointerId,
  clamp,
} from '@yume-chan/scrcpy';
import { WebCodecsVideoDecoder } from '@yume-chan/scrcpy-decoder-webcodecs/esm/video/decoder.js';
import type { VideoFrameRenderer } from '@yume-chan/scrcpy-decoder-webcodecs/esm/video/render/type.js';
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra';
import type { ReadableStream as TangoReadableStream } from '@yume-chan/stream-extra';

export type AndroidCastPhase =
  | 'idle'
  | 'unsupported'
  | 'selecting-device'
  | 'authenticating'
  | 'pushing-server'
  | 'starting-stream'
  | 'streaming'
  | 'error';

export interface AndroidCastSupport {
  isSecureContext: boolean;
  webUsb: boolean;
  webCodecs: boolean;
  supported: boolean;
  reason?: string;
}

export interface AndroidCastDeviceInfo {
  serial: string;
  name: string;
  model?: string;
  manufacturer?: string;
  androidVersion?: string;
}

export interface AndroidCastVideoSize {
  width: number;
  height: number;
}

export interface AndroidCastSession {
  device: AndroidCastDeviceInfo;
  serverVersion: string;
  videoSize: AndroidCastVideoSize;
  injectPointerEvent: (event: PointerEvent, target: HTMLElement) => Promise<void>;
  injectText: (text: string) => Promise<void>;
  injectKey: (key: 'back' | 'home' | 'enter') => Promise<void>;
  close: () => Promise<void>;
}

export interface StartAndroidCastOptions {
  canvas: HTMLCanvasElement;
  onPhaseChange?: (phase: AndroidCastPhase, detail?: string) => void;
  onVideoSizeChange?: (size: AndroidCastVideoSize) => void;
  onServerLog?: (line: string) => void;
}

const ADB_KEY_NAME = 'OpenMobile';
const POINTER_BUTTONS = [
  AndroidMotionEventButton.Primary,
  AndroidMotionEventButton.Tertiary,
  AndroidMotionEventButton.Secondary,
  AndroidMotionEventButton.Back,
  AndroidMotionEventButton.Forward,
] as const;

export function getAndroidCastSupport(): AndroidCastSupport {
  const isSecureContext = globalThis.isSecureContext === true;
  const webUsb = AdbDaemonWebUsbDeviceManager.BROWSER !== undefined;
  const webCodecs = WebCodecsVideoDecoder.isSupported;

  if (!isSecureContext) {
    return {
      isSecureContext,
      webUsb,
      webCodecs,
      supported: false,
      reason: '需要通过 localhost 或 HTTPS 打开页面，浏览器才允许 WebUSB 和 WebCodecs。',
    };
  }

  if (!webUsb) {
    return {
      isSecureContext,
      webUsb,
      webCodecs,
      supported: false,
      reason: '当前浏览器不支持 WebUSB。请使用 Chrome、Edge 或其他 Chromium 浏览器。',
    };
  }

  if (!webCodecs) {
    return {
      isSecureContext,
      webUsb,
      webCodecs,
      supported: false,
      reason: '当前浏览器不支持 WebCodecs，无法在页面内硬解 scrcpy 视频流。',
    };
  }

  return {
    isSecureContext,
    webUsb,
    webCodecs,
    supported: true,
  };
}

export function getPointerAction(event: PointerEvent) {
  switch (event.type) {
    case 'pointerdown':
      return AndroidMotionEventAction.Down;
    case 'pointermove':
      return event.buttons === 0
        ? AndroidMotionEventAction.HoverMove
        : AndroidMotionEventAction.Move;
    case 'pointercancel':
      return AndroidMotionEventAction.Cancel;
    case 'pointerup':
      return AndroidMotionEventAction.Up;
    default:
      throw new Error(`Unsupported pointer event: ${event.type}`);
  }
}

export function mapPointerToVideo(
  event: Pick<PointerEvent, 'clientX' | 'clientY'>,
  rect: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>,
  videoSize: AndroidCastVideoSize,
) {
  const percentageX = clamp((event.clientX - rect.x) / rect.width, 0, 1);
  const percentageY = clamp((event.clientY - rect.y) / rect.height, 0, 1);

  return {
    pointerX: percentageX * videoSize.width,
    pointerY: percentageY * videoSize.height,
  };
}

export function formatAndroidCastError(error: unknown) {
  if (error instanceof AdbScrcpyExitedError) {
    return `scrcpy server 启动失败：${error.output.join('\n') || '没有输出'}`;
  }

  if (error instanceof DOMException && error.name === 'NotFoundError') {
    return '没有选择 Android 设备。';
  }

  if (isDeviceBusyError(error)) {
    return 'ADB USB 接口被其他程序占用。请先运行 adb kill-server，或关闭 Android Studio、其他投屏工具后重试。';
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Android 投屏启动失败。';
}

function isDeviceBusyError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error instanceof AdbDaemonWebUsbDevice.DeviceBusyError ||
    error.name === 'DeviceBusyError' ||
    error.constructor.name === 'DeviceBusyError' ||
    /already in use|already in used|claiminterface/i.test(error.message)
  );
}

export async function startAndroidCast({
  canvas,
  onPhaseChange,
  onVideoSizeChange,
  onServerLog,
}: StartAndroidCastOptions): Promise<AndroidCastSession> {
  let adb: Adb | undefined;
  let client: Awaited<ReturnType<typeof AdbScrcpyClient.start>> | undefined;
  let decoder: WebCodecsVideoDecoder | undefined;

  const support = getAndroidCastSupport();
  if (!support.supported) {
    throw new Error(support.reason);
  }

  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!manager) {
    throw new Error('当前浏览器不支持 WebUSB。');
  }

  onPhaseChange?.('selecting-device', '等待浏览器设备选择器');
  const device = await manager.requestDevice();
  if (!device) {
    throw new Error('没有选择 Android 设备。');
  }

  onPhaseChange?.('authenticating', '等待手机 USB 调试授权');
  try {
    const connection = await device.connect();
    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: new AdbWebCredentialStore(ADB_KEY_NAME),
    });
    adb = new Adb(transport);

    const deviceInfo = await getDeviceInfo(adb, device.serial, device.name);

    onPhaseChange?.('pushing-server', `推送 scrcpy server ${SCRCPY_SERVER_VERSION}`);
    await pushScrcpyServer(adb);

    onPhaseChange?.('starting-stream', '启动 Android 屏幕视频流');
    const scrcpyOptions = new AdbScrcpyOptions3_3_3({
      audio: false,
      control: true,
      maxSize: 1280,
      maxFps: 60,
      video: true,
      videoBitRate: 8_000_000,
      videoCodec: 'h264',
    });
    client = await AdbScrcpyClient.start(adb, DefaultServerPath, scrcpyOptions);

    void client.output
      .pipeTo(
        new WritableStream<string>({
          write(line) {
            onServerLog?.(line);
          },
        }),
      )
      .catch((error) => {
        onServerLog?.(formatAndroidCastError(error));
      });

    const video = await client.videoStream;
    const renderer = createRenderer(canvas);
    decoder = new WebCodecsVideoDecoder({
      codec: video.metadata.codec,
      renderer,
    });
    let videoSize = {
      width: video.width,
      height: video.height,
    };

    const removeSizeListener = decoder.sizeChanged((size) => {
      videoSize = size;
      onVideoSizeChange?.(size);
    });

    void video.stream.pipeTo(decoder.writable).catch((error) => {
      onServerLog?.(formatAndroidCastError(error));
    });

    const activeAdb = adb;
    const activeClient = client;
    const activeDecoder = decoder;

    onPhaseChange?.('streaming', `${videoSize.width} x ${videoSize.height}`);
    onVideoSizeChange?.(videoSize);

    return {
      device: deviceInfo,
      serverVersion: SCRCPY_SERVER_VERSION,
      videoSize,
      async injectPointerEvent(event, target) {
        const controller = activeClient.controller;
        if (!controller || videoSize.width === 0 || videoSize.height === 0) return;

        if (event.type === 'pointerdown') {
          target.setPointerCapture(event.pointerId);
        }

        const { pointerX, pointerY } = mapPointerToVideo(
          event,
          target.getBoundingClientRect(),
          videoSize,
        );
        await controller.injectTouch({
          action: getPointerAction(event),
          pointerId:
            event.pointerType === 'mouse' ? ScrcpyPointerId.Mouse : BigInt(event.pointerId),
          pointerX,
          pointerY,
          videoWidth: videoSize.width,
          videoHeight: videoSize.height,
          pressure: event.buttons === 0 ? 0 : 1,
          actionButton: POINTER_BUTTONS[event.button] ?? AndroidMotionEventButton.Primary,
          buttons: event.buttons,
        });
      },
      async injectText(text) {
        await activeClient.controller?.injectText(text);
      },
      async injectKey(key) {
        const keyCode = getAndroidKeyCode(key);
        await activeClient.controller?.injectKeyCode({
          action: AndroidKeyEventAction.Down,
          keyCode,
          repeat: 0,
          metaState: AndroidKeyEventMeta.None,
        });
        await activeClient.controller?.injectKeyCode({
          action: AndroidKeyEventAction.Up,
          keyCode,
          repeat: 0,
          metaState: AndroidKeyEventMeta.None,
        });
      },
      async close() {
        removeSizeListener();
        activeDecoder.dispose();
        await activeClient.close();
        await activeAdb.close();
      },
    };
  } catch (error) {
    decoder?.dispose();
    await client?.close().catch(() => undefined);
    await adb?.close().catch(() => undefined);
    throw error;
  }
}

function getAndroidKeyCode(key: 'back' | 'home' | 'enter') {
  if (key === 'back') return AndroidKeyCode.AndroidBack;
  if (key === 'home') return AndroidKeyCode.AndroidHome;
  return AndroidKeyCode.Enter;
}

function createRenderer(canvas: HTMLCanvasElement): VideoFrameRenderer {
  const bitmapContext = canvas.getContext('bitmaprenderer', { alpha: false });
  if (bitmapContext) {
    return new BitmapCanvasRenderer(canvas, bitmapContext);
  }

  const canvasContext = canvas.getContext('2d', { alpha: false });
  if (!canvasContext) {
    throw new Error('Canvas renderer is not available.');
  }

  return new TwoDimensionalCanvasRenderer(canvas, canvasContext);
}

class BitmapCanvasRenderer implements VideoFrameRenderer {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly context: ImageBitmapRenderingContext,
  ) {}

  setSize(width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  async draw(frame: VideoFrame) {
    const bitmap = await createImageBitmap(frame);
    this.context.transferFromImageBitmap(bitmap);
  }
}

class TwoDimensionalCanvasRenderer implements VideoFrameRenderer {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly context: CanvasRenderingContext2D,
  ) {}

  setSize(width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  draw(frame: VideoFrame) {
    this.context.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
  }
}

async function pushScrcpyServer(adb: Adb) {
  const response = await fetch(SCRCPY_SERVER_BIN);
  if (!response.ok) {
    throw new Error(`下载 scrcpy server 失败：${response.status}`);
  }

  await AdbScrcpyClient.pushServer(adb, await createReadableStream(response));
}

async function createReadableStream(response: Response): Promise<TangoReadableStream<Uint8Array>> {
  if (response.body) {
    return response.body as never as TangoReadableStream<Uint8Array>;
  }

  const buffer = new Uint8Array(await response.arrayBuffer());
  return new ReadableStream({
    start(controller) {
      controller.enqueue(buffer);
      controller.close();
    },
  });
}

async function getDeviceInfo(
  adb: Adb,
  serial: string,
  name: string,
): Promise<AndroidCastDeviceInfo> {
  const [manufacturer, model, androidVersion] = await Promise.all([
    readProp(adb, 'ro.product.manufacturer'),
    readProp(adb, 'ro.product.model'),
    readProp(adb, 'ro.build.version.release'),
  ]);

  return {
    serial,
    name,
    manufacturer,
    model,
    androidVersion,
  };
}

async function readProp(adb: Adb, key: string) {
  try {
    const value = await adb.getProp(key);
    return value.trim() || undefined;
  } catch {
    return undefined;
  }
}

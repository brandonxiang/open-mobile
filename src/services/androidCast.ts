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

export interface AndroidAppLaunchTarget {
  packageName?: string;
  appName?: string;
  activityName?: string;
}

export interface AndroidCastSession {
  device: AndroidCastDeviceInfo;
  serverVersion: string;
  videoSize: AndroidCastVideoSize;
  injectPointerEvent: (event: PointerEvent, target: HTMLElement) => Promise<void>;
  injectText: (text: string) => Promise<void>;
  injectKey: (key: 'back' | 'home' | 'enter') => Promise<void>;
  launchApp: (target: AndroidAppLaunchTarget) => Promise<string>;
  focusApp: (target: Omit<AndroidAppLaunchTarget, 'activityName'>) => Promise<string>;
  listApps: (options?: AndroidListAppsOptions) => Promise<string[]>;
  close: () => Promise<void>;
}

export interface AndroidListAppsOptions {
  includeSystemApps?: boolean;
  showLabels?: boolean;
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
      async launchApp(target) {
        return launchAndroidApp(activeAdb, target);
      },
      async focusApp(target) {
        return launchAndroidApp(activeAdb, target);
      },
      async listApps(options) {
        return listInstalledPackages(activeAdb, options);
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

async function launchAndroidApp(adb: Adb, target: AndroidAppLaunchTarget) {
  const explicitPackage = target.packageName?.trim();
  const appName =
    target.appName?.trim() || (!isLikelyPackageName(explicitPackage) ? explicitPackage : undefined);

  if (explicitPackage && isLikelyPackageName(explicitPackage)) {
    const directResult = await tryLaunchPackage(adb, explicitPackage, target.activityName);
    if (directResult.ok) {
      return directResult.packageName;
    }

    if (!appName) {
      throw new Error(directResult.error);
    }
  }

  if (!appName) {
    throw new Error('需要提供 app 显示名或 Android package name。');
  }

  const resolvedPackage = await resolveLaunchablePackage(adb, appName);
  const launchResult = await tryLaunchPackage(adb, resolvedPackage);
  if (!launchResult.ok) {
    throw new Error(launchResult.error);
  }

  return launchResult.packageName;
}

async function tryLaunchPackage(adb: Adb, packageName: string, activityName?: string) {
  const command = activityName
    ? ['am', 'start', '-W', '-n', `${packageName}/${activityName}`]
    : ['monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'];
  const result = await runShellCommand(adb, command);
  const output = `${result.stdout}\n${result.stderr}`.trim();

  if (result.exitCode !== 0 || /(?:No activities found|Error:|Exception|not found)/i.test(output)) {
    return {
      ok: false as const,
      packageName,
      error: output || `Android 无法启动 ${packageName}。`,
    };
  }

  return {
    ok: true as const,
    packageName,
  };
}

async function resolveLaunchablePackage(adb: Adb, appName: string) {
  const activities = await listLauncherActivities(adb);
  const candidates = createAppSearchTokens(appName);
  const match = activities.find((activity) => {
    const normalized = normalizeSearchText(`${activity.packageName} ${activity.activityName}`);
    return candidates.some((candidate) => normalized.includes(candidate));
  });

  if (match) {
    return match.packageName;
  }

  const packages = await listInstalledPackages(adb);
  const packageMatch = packages.find((packageName) => {
    const normalized = normalizeSearchText(packageName);
    return candidates.some((candidate) => normalized.includes(candidate));
  });

  if (packageMatch) {
    return packageMatch;
  }

  // Step 3: per-package label matching for devices without --show-labels support
  const labelMatch = await findPackageByLabel(adb, packages, candidates);
  if (labelMatch) {
    return labelMatch;
  }

  throw new Error(
    `没有找到可启动的 ${appName}。如果显示名无法匹配，请输入 Android package name，例如“打开 com.example.app”。`,
  );
}

async function findPackageByLabel(
  adb: Adb,
  packages: string[],
  candidates: string[],
): Promise<string | undefined> {
  const seen = new Set<string>();

  for (const pkg of packages) {
    let label = await getPackageLabel(adb, pkg);
    if (!label || seen.has(label)) continue;
    seen.add(label);

    const normalized = normalizeSearchText(label);
    if (candidates.some((c) => normalized.includes(c))) {
      return pkg;
    }
  }

  return undefined;
}

async function getPackageLabel(adb: Adb, pkg: string): Promise<string | undefined> {
  // Try per-package --show-labels first
  const labelResult = await runShellCommand(adb, ['pm', 'list', 'packages', '--show-labels', pkg]);
  const label = parsePackageLabel(labelResult.stdout, pkg);
  if (label) return label;

  // Fallback: parse dumpsys for the label (works on all Android versions)
  const dumpsysResult = await runShellCommand(adb, ['dumpsys', 'package', pkg]);
  return parseDumpsysLabel(dumpsysResult.stdout);
}

function parseDumpsysLabel(output: string): string | undefined {
  // dumpsys package output has "ApplicationInfo{" blocks with label info.
  // We look for lines like "  label=汽水音乐" or "  name=汽水音乐"
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    // Try "label=<name>" first
    const labelMatch = trimmed.match(/^label=([^\s]+)/);
    if (labelMatch) return labelMatch[1];
  }
  return undefined;
}

function parsePackageLabel(output: string, pkg: string): string | undefined {
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('package:'));

  if (!line) return undefined;

  const withoutPrefix = line.replace(/^package:/, '').trim();
  const spaceIndex = withoutPrefix.indexOf(' ');
  if (spaceIndex > 0 && withoutPrefix.slice(0, spaceIndex) === pkg) {
    return withoutPrefix.slice(spaceIndex + 1).trim();
  }

  return undefined;
}

async function listLauncherActivities(adb: Adb) {
  const result = await runShellCommand(adb, [
    'cmd',
    'package',
    'query-activities',
    '--brief',
    '-a',
    'android.intent.action.MAIN',
    '-c',
    'android.intent.category.LAUNCHER',
  ]);
  const lines = `${result.stdout}\n${result.stderr}`.split(/\r?\n/);

  return lines
    .map((line) => line.trim())
    .map((line) => line.match(/^([a-zA-Z][\w]*(?:\.[\w]+)+)\/(.+)$/))
    .filter((match): match is RegExpMatchArray => Boolean(match?.[1] && match[2]))
    .map((match) => ({
      packageName: match[1],
      activityName: match[2],
    }));
}

async function listInstalledPackages(adb: Adb, options: AndroidListAppsOptions = {}) {
  const command = ['pm', 'list', 'packages'];
  if (!options.includeSystemApps) {
    command.push('-3');
  }

  let showLabels = options.showLabels;
  if (showLabels) {
    command.push('--show-labels');
  }

  const result = await runShellCommand(adb, command);
  const packages = parsePackageList(result.stdout, showLabels);

  // --show-labels not supported on this Android version, retry without it
  if (showLabels && packages.length === 0) {
    command.splice(command.indexOf('--show-labels'), 1);
    const retryResult = await runShellCommand(adb, command);
    return parsePackageList(retryResult.stdout, false);
  }

  return packages;
}

export function formatPackageLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return '';

  const withoutPrefix = trimmed.replace(/^package:/, '');

  // pm list packages --show-labels: "package:com.luna.music 汽水音乐"
  // The label is everything after the first space if the package part looks valid.
  const spaceIndex = withoutPrefix.indexOf(' ');
  if (spaceIndex > 0) {
    const packageName = withoutPrefix.slice(0, spaceIndex);
    const label = withoutPrefix.slice(spaceIndex + 1).trim();
    if (label) {
      return `${packageName} (${label})`;
    }
  }

  return withoutPrefix;
}

function parsePackageList(output: string, showLabels?: boolean) {
  return output
    .split(/\r?\n/)
    .filter((line) => line.startsWith('package:'))
    .map((line) => (showLabels ? formatPackageLine(line) : line.trim().replace(/^package:/, '')))
    .filter((line) => line.length > 0)
    .sort((left, right) => left.localeCompare(right));
}

function createAppSearchTokens(appName: string) {
  const normalized = normalizeSearchText(appName.replace(/\s*(?:app|应用)$/i, ''));
  const aliases: Record<string, string[]> = {
    疆度: ['jiangdu', 'jiang.du', 'com.jiangdu'],
  };

  return [normalized, ...(aliases[appName.trim()] ?? [])]
    .map(normalizeSearchText)
    .filter((token, index, tokens) => token.length > 0 && tokens.indexOf(token) === index);
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[\s_-]+/g, '');
}

function isLikelyPackageName(value: string | undefined) {
  return Boolean(value && /^[a-zA-Z][\w]*(?:\.[\w]+)+$/.test(value));
}

async function runShellCommand(adb: Adb, command: string[]) {
  const escapedCommand = command.map(escapeShellArg).join(' ');
  const shellProtocol = adb.subprocess.shellProtocol;

  if (shellProtocol) {
    return shellProtocol.spawnWaitText(escapedCommand);
  }

  const output = await adb.subprocess.noneProtocol.spawnWaitText(escapedCommand);
  return {
    stdout: output,
    stderr: '',
    exitCode: 0,
  };
}

function escapeShellArg(value: string) {
  return `'${value.replace(/'/g, "'\\''")}'`;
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

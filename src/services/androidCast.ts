import {
  AndroidMotionEventAction,
  AndroidMotionEventButton,
  AndroidKeyCode,
  AndroidKeyEventAction,
  AndroidKeyEventMeta,
  ScrcpyControlMessageSerializer,
  ScrcpyOptions3_3_3,
  ScrcpyPointerId,
  clamp,
  type ScrcpyVideoCodecId,
} from '@yume-chan/scrcpy';
import { WebCodecsVideoDecoder } from '@yume-chan/scrcpy-decoder-webcodecs/esm/video/decoder.js';
import type { VideoFrameRenderer } from '@yume-chan/scrcpy-decoder-webcodecs/esm/video/render/type.js';
import { ReadableStream } from '@yume-chan/stream-extra';
import {
  bytesToBase64,
  listDevices,
  openDeviceStream,
  sendControlMessages,
  shell as deviceShell,
  type DeviceListEntry,
} from './deviceApi';
import { translate } from '@/i18n';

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

export type AndroidNavKey = 'back' | 'home' | 'enter' | 'recents';

export interface AndroidCastSession {
  device: AndroidCastDeviceInfo;
  serverVersion: string;
  videoSize: AndroidCastVideoSize;
  injectPointerEvent: (event: PointerEvent, target: HTMLElement) => Promise<void>;
  injectText: (text: string) => Promise<void>;
  injectKey: (key: AndroidNavKey) => Promise<void>;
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
  /** Pick a specific device serial; defaults to the first authorized USB device. */
  deviceSerial?: string;
  onPhaseChange?: (phase: AndroidCastPhase, detail?: string) => void;
  onVideoSizeChange?: (size: AndroidCastVideoSize) => void;
  onServerLog?: (line: string) => void;
}

const POINTER_BUTTONS = [
  AndroidMotionEventButton.Primary,
  AndroidMotionEventButton.Tertiary,
  AndroidMotionEventButton.Secondary,
  AndroidMotionEventButton.Back,
  AndroidMotionEventButton.Forward,
] as const;

const SERVER_SCRCPY_VERSION = '3.3.3';

type DeviceShell = (
  args: string[],
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

export function getAndroidCastSupport(): AndroidCastSupport {
  const isSecureContext = globalThis.isSecureContext === true;
  const webCodecs = WebCodecsVideoDecoder.isSupported;
  if (!isSecureContext) {
    return {
      isSecureContext,
      webCodecs,
      supported: false,
      reason: translate('cast.err.secureContext'),
    };
  }
  if (!webCodecs) {
    return {
      isSecureContext,
      webCodecs,
      supported: false,
      reason: translate('cast.err.webCodecs'),
    };
  }
  return { isSecureContext, webCodecs, supported: true };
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
  if (error instanceof DOMException && error.name === 'AbortError') {
    return translate('cast.err.cancelled');
  }
  if (error instanceof Error) {
    return error.message;
  }
  return translate('cast.err.startFailed');
}

export function pickDeviceToConnect(
  devices: DeviceListEntry[],
  preferredSerial?: string,
): DeviceListEntry {
  if (preferredSerial) {
    const preferred = devices.find((device) => device.serial === preferredSerial);
    if (!preferred) {
      throw new Error(translate('cast.err.deviceNotFound', { serial: preferredSerial }));
    }
    if (preferred.state !== 'device') {
      throw new Error(
        translate('cast.err.deviceState', {
          serial: preferredSerial,
          state: preferred.state,
        }),
      );
    }
    return preferred;
  }
  const ready = devices.find((device) => device.state === 'device');
  if (ready) return ready;
  const unauthorized = devices.find((device) => device.state === 'unauthorized');
  if (unauthorized) {
    throw new Error(translate('cast.err.unauthorized', { serial: unauthorized.serial }));
  }
  throw new Error(translate('cast.err.noDevice'));
}

export async function startAndroidCast({
  canvas,
  deviceSerial,
  onPhaseChange,
  onVideoSizeChange,
  onServerLog,
}: StartAndroidCastOptions): Promise<AndroidCastSession> {
  const support = getAndroidCastSupport();
  if (!support.supported) {
    throw new Error(support.reason ?? translate('cast.err.unsupported'));
  }

  onPhaseChange?.('selecting-device', translate('cast.phase.selecting'));
  const devices = await listDevices();
  const device = pickDeviceToConnect(devices, deviceSerial);

  let decoder: WebCodecsVideoDecoder | undefined;
  const abortController = new AbortController();
  const pendingChunks: Uint8Array[] = [];
  let videoController: ReadableStreamDefaultController<Uint8Array> | undefined;
  let streamClosed = false;

  const rawVideoStream = new ReadableStream<Uint8Array>({
    start(controller) {
      videoController = controller;
      for (const chunk of pendingChunks) {
        controller.enqueue(chunk);
      }
      pendingChunks.length = 0;
    },
    cancel() {
      abortController.abort();
    },
  });

  const pushVideo = (chunk: Uint8Array) => {
    if (streamClosed) return;
    if (videoController) {
      videoController.enqueue(chunk);
    } else {
      pendingChunks.push(chunk);
    }
  };

  const options = new ScrcpyOptions3_3_3({
    audio: false,
    control: true,
    maxSize: 1280,
    maxFps: 60,
    video: true,
    videoBitRate: 8_000_000,
    videoCodec: 'h264',
    tunnelForward: true,
  });
  const serializer = new ScrcpyControlMessageSerializer(options);

  const streamPromise = openDeviceStream(
    device.serial,
    {
      onVideo: pushVideo,
      onLog: (line) => onServerLog?.(line),
      onPhase: (phase, detail) => {
        if (isCastPhase(phase)) {
          onPhaseChange?.(phase, detail);
        }
      },
      onError: (message) => onServerLog?.(message),
      onEnd: () => {
        streamClosed = true;
        try {
          videoController?.close();
        } catch {
          // Already closed.
        }
      },
    },
    abortController.signal,
  );

  let sessionId = '';
  const deviceInfoPromise = fetchDeviceInfo(device.serial);

  try {
    onPhaseChange?.('pushing-server', translate('cast.phase.pushing'));
    const metadata = await streamPromise;
    sessionId = metadata.sessionId;

    const renderer = createRenderer(canvas);
    decoder = new WebCodecsVideoDecoder({
      codec: metadata.codec as ScrcpyVideoCodecId,
      renderer,
    });
    let videoSize: AndroidCastVideoSize = {
      width: metadata.width,
      height: metadata.height,
    };
    const removeSizeListener = decoder.sizeChanged((size) => {
      videoSize = size;
      onVideoSizeChange?.(size);
    });

    void rawVideoStream
      .pipeThrough(options.createMediaStreamTransformer())
      .pipeTo(decoder.writable)
      .catch((error) => {
        onServerLog?.(formatAndroidCastError(error));
      });

    onPhaseChange?.('streaming', `${videoSize.width} x ${videoSize.height}`);
    onVideoSizeChange?.(videoSize);

    // Coalesce control messages (pointer move bursts) into batched HTTP posts.
    let controlQueue: Uint8Array[] = [];
    let flushing = Promise.resolve();
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const flushControl = () => {
      flushTimer = undefined;
      const batch = controlQueue;
      controlQueue = [];
      if (batch.length === 0 || !sessionId) return;
      flushing = flushing
        .then(() =>
          sendControlMessages(
            sessionId,
            batch.map((bytes) => bytesToBase64(bytes)),
          ),
        )
        .catch((error) => {
          onServerLog?.(formatAndroidCastError(error));
        });
    };
    const postControl = (bytes: Uint8Array | undefined) => {
      if (!bytes) return;
      controlQueue.push(bytes);
      if (!flushTimer) {
        flushTimer = setTimeout(flushControl, 8);
      }
    };

    const runShell: DeviceShell = (args) => deviceShell(device.serial, args);
    const activeDecoder = decoder;
    const activeController = abortController;
    const activeSessionId = sessionId;

    return {
      device: await deviceInfoPromise,
      serverVersion: SERVER_SCRCPY_VERSION,
      videoSize,
      async injectPointerEvent(event, target) {
        if (videoSize.width === 0 || videoSize.height === 0) return;
        if (event.type === 'pointerdown') {
          target.setPointerCapture(event.pointerId);
        }
        const { pointerX, pointerY } = mapPointerToVideo(
          event,
          target.getBoundingClientRect(),
          videoSize,
        );
        postControl(
          serializer.injectTouch({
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
          }),
        );
      },
      async injectText(text) {
        postControl(serializer.injectText(text));
      },
      async injectKey(key) {
        const keyCode = getAndroidKeyCode(key);
        postControl(
          serializer.injectKeyCode({
            action: AndroidKeyEventAction.Down,
            keyCode,
            repeat: 0,
            metaState: AndroidKeyEventMeta.None,
          }),
        );
        postControl(
          serializer.injectKeyCode({
            action: AndroidKeyEventAction.Up,
            keyCode,
            repeat: 0,
            metaState: AndroidKeyEventMeta.None,
          }),
        );
      },
      async launchApp(target) {
        return launchAndroidApp(runShell, target);
      },
      async focusApp(target) {
        return launchAndroidApp(runShell, target);
      },
      async listApps(listOptions) {
        return listInstalledPackages(runShell, listOptions);
      },
      async close() {
        streamClosed = true;
        if (flushTimer) clearTimeout(flushTimer);
        removeSizeListener();
        activeController.abort();
        activeDecoder.dispose();
        try {
          videoController?.close();
        } catch {
          // Already closed.
        }
        if (activeSessionId) {
          await flushing.catch(() => undefined);
        }
      },
    };
  } catch (error) {
    streamClosed = true;
    abortController.abort();
    decoder?.dispose();
    throw error;
  }
}

function isCastPhase(value: string): value is AndroidCastPhase {
  return (
    value === 'selecting-device' ||
    value === 'authenticating' ||
    value === 'pushing-server' ||
    value === 'starting-stream' ||
    value === 'streaming' ||
    value === 'error' ||
    value === 'idle' ||
    value === 'unsupported'
  );
}

async function fetchDeviceInfo(serial: string): Promise<AndroidCastDeviceInfo> {
  const runShell: DeviceShell = (args) => deviceShell(serial, args);
  const [manufacturer, model, androidVersion] = await Promise.all([
    readProp(runShell, 'ro.product.manufacturer'),
    readProp(runShell, 'ro.product.model'),
    readProp(runShell, 'ro.build.version.release'),
  ]);
  return {
    serial,
    name: model ?? serial,
    manufacturer,
    model,
    androidVersion,
  };
}

async function readProp(runShell: DeviceShell, key: string) {
  try {
    const result = await runShell(['getprop', key]);
    return result.stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function launchAndroidApp(runShell: DeviceShell, target: AndroidAppLaunchTarget) {
  const explicitPackage = target.packageName?.trim();
  const appName =
    target.appName?.trim() || (!isLikelyPackageName(explicitPackage) ? explicitPackage : undefined);
  if (explicitPackage && isLikelyPackageName(explicitPackage)) {
    const directResult = await tryLaunchPackage(runShell, explicitPackage, target.activityName);
    if (directResult.ok) {
      return directResult.packageName;
    }
    if (!appName) {
      throw new Error(directResult.error);
    }
  }
  if (!appName) {
    throw new Error(translate('cast.err.needApp'));
  }
  const resolvedPackage = await resolveLaunchablePackage(runShell, appName);
  const launchResult = await tryLaunchPackage(runShell, resolvedPackage);
  if (!launchResult.ok) {
    throw new Error(launchResult.error);
  }
  return launchResult.packageName;
}

async function tryLaunchPackage(runShell: DeviceShell, packageName: string, activityName?: string) {
  const command = activityName
    ? ['am', 'start', '-W', '-n', `${packageName}/${activityName}`]
    : ['monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'];
  const result = await runShell(command);
  const output = `${result.stdout}\n${result.stderr}`.trim();
  if (result.exitCode !== 0 || /(?:No activities found|Error:|Exception|not found)/i.test(output)) {
    return {
      ok: false as const,
      packageName,
      error: output || translate('cast.err.launchFailed', { packageName }),
    };
  }
  return {
    ok: true as const,
    packageName,
  };
}

async function resolveLaunchablePackage(runShell: DeviceShell, appName: string) {
  const activities = await listLauncherActivities(runShell);
  const candidates = createAppSearchTokens(appName);
  const match = activities.find((activity) => {
    const normalized = normalizeSearchText(`${activity.packageName} ${activity.activityName}`);
    return candidates.some((candidate) => normalized.includes(candidate));
  });
  if (match) {
    return match.packageName;
  }
  const packages = await listInstalledPackages(runShell);
  const packageMatch = packages.find((packageName) => {
    const normalized = normalizeSearchText(packageName);
    return candidates.some((candidate) => normalized.includes(candidate));
  });
  if (packageMatch) {
    return packageMatch;
  }
  // Step 3: per-package label matching for devices without --show-labels support
  const labelMatch = await findPackageByLabel(runShell, packages, candidates);
  if (labelMatch) {
    return labelMatch;
  }
  throw new Error(translate('cast.err.appNotResolvable', { appName }));
}

async function findPackageByLabel(
  runShell: DeviceShell,
  packages: string[],
  candidates: string[],
): Promise<string | undefined> {
  const seen = new Set<string>();
  for (const pkg of packages) {
    const label = await getPackageLabel(runShell, pkg);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const normalized = normalizeSearchText(label);
    if (candidates.some((c) => normalized.includes(c))) {
      return pkg;
    }
  }
  return undefined;
}

async function getPackageLabel(runShell: DeviceShell, pkg: string): Promise<string | undefined> {
  // Try per-package --show-labels first
  const labelResult = await runShell(['pm', 'list', 'packages', '--show-labels', pkg]);
  const label = parsePackageLabel(labelResult.stdout, pkg);
  if (label) return label;
  // Fallback: parse dumpsys for the label (works on all Android versions)
  const dumpsysResult = await runShell(['dumpsys', 'package', pkg]);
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

export function parsePackageLabel(output: string, pkg: string): string | undefined {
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

async function listLauncherActivities(runShell: DeviceShell) {
  const result = await runShell([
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

async function listInstalledPackages(runShell: DeviceShell, options: AndroidListAppsOptions = {}) {
  const command = ['pm', 'list', 'packages'];
  if (!options.includeSystemApps) {
    command.push('-3');
  }
  let showLabels = options.showLabels;
  if (showLabels) {
    command.push('--show-labels');
  }
  const result = await runShell(command);
  const packages = parsePackageList(result.stdout, showLabels);
  // --show-labels not supported on this Android version, retry without it
  if (showLabels && packages.length === 0) {
    command.splice(command.indexOf('--show-labels'), 1);
    const retryResult = await runShell(command);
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

function getAndroidKeyCode(key: AndroidNavKey) {
  if (key === 'back') return AndroidKeyCode.AndroidBack;
  if (key === 'home') return AndroidKeyCode.AndroidHome;
  if (key === 'recents') return AndroidKeyCode.AndroidAppSwitch;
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

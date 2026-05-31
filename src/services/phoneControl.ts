import type { AgentToolResult } from '@/agent/types';
import type { PhoneToolCall } from '@/agent/tools';
import { validatePhoneToolCall } from '@/agent/tools';
import type { AndroidCastSession } from './androidCast';

export interface PhoneControlOptions {
  castSession: AndroidCastSession | undefined;
  target: HTMLElement | undefined;
  adbBridge?: AdbBridge;
  sleep?: (durationMs: number) => Promise<void>;
}

export interface PhoneControlSession {
  execute: (toolCall: PhoneToolCall) => Promise<AgentToolResult>;
}

type NormalizedPoint = {
  x: number;
  y: number;
};

interface AdbListAppsRequest {
  includeSystemApps?: boolean;
  showLabels?: boolean;
  serial?: string;
}

interface AdbListAppsResponse {
  ok: boolean;
  packages?: string[];
  deviceSerial?: string;
  error?: string;
}

interface AdbBridge {
  listApps: (request: AdbListAppsRequest) => Promise<AdbListAppsResponse>;
}

type OpenMobileWindow = Window & {
  openMobile?: {
    adb?: AdbBridge;
  };
};

const POINTER_ID = 1;
const MAX_LISTED_APPS = 80;

export function createPhoneControlSession(options: PhoneControlOptions): PhoneControlSession {
  return {
    execute(toolCall) {
      return executePhoneToolCall(toolCall, options);
    },
  };
}

export async function executePhoneToolCall(
  toolCall: PhoneToolCall,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  const call = validatePhoneToolCall(toolCall);

  switch (call.name) {
    case 'tap':
      return executeTap(call, options);
    case 'longPress':
      return executeLongPress(call, options);
    case 'swipe':
      return executeSwipe(call, options);
    case 'wait':
      await sleep(options, call.arguments.durationMs);
      return {
        ok: true,
        summary: `Waited ${call.arguments.durationMs}ms`,
      };
    case 'typeText':
      return executeTypeText(call, options);
    case 'keyPress':
      return executeKeyPress(call.arguments.key, options);
    case 'pressBack':
      return executeKeyPress('back', options);
    case 'pressHome':
      return executeKeyPress('home', options);
    case 'screenshot':
      return executeScreenshot(options);
    case 'launchApp':
      return executeLaunchApp(call, options);
    case 'focusApp':
      return executeFocusApp(call, options);
    case 'listApps':
      return executeListApps(call, options);
  }
}

async function executeListApps(
  call: Extract<PhoneToolCall, { name: 'listApps' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  const bridge = options.adbBridge ?? (window as OpenMobileWindow).openMobile?.adb;
  if (options.castSession) {
    try {
      const packages = await options.castSession.listApps({
        includeSystemApps: call.arguments.includeSystemApps,
        showLabels: call.arguments.showLabels,
      });
      return formatListAppsResult(packages, options.castSession.device.serial);
    } catch (error) {
      return {
        ok: false,
        summary: 'ADB app list failed',
        error: error instanceof Error ? error.message : '无法通过当前投屏连接读取应用列表。',
      };
    }
  }

  if (!bridge) {
    return {
      ok: false,
      summary: 'ADB is not available',
      error: '请用 Electron 启动应用，并确认本机已安装 adb。',
    };
  }

  const response = await bridge.listApps(call.arguments);
  if (!response.ok) {
    return {
      ok: false,
      summary: 'ADB app list failed',
      error: response.error ?? '无法通过 adb 读取应用列表。',
    };
  }

  const packages = response.packages ?? [];
  return formatListAppsResult(packages, response.deviceSerial);
}

function formatListAppsResult(packages: string[], deviceSerial?: string): AgentToolResult {
  const visiblePackages = packages.slice(0, MAX_LISTED_APPS);
  const suffix =
    packages.length > visiblePackages.length
      ? `\n... 还有 ${packages.length - visiblePackages.length} 个应用未显示`
      : '';
  const deviceLabel = deviceSerial ? ` (${deviceSerial})` : '';

  return {
    ok: true,
    summary: `Found ${packages.length} apps${deviceLabel}:\n${visiblePackages.join('\n')}${suffix}`,
  };
}

async function executeLaunchApp(
  call: Extract<PhoneToolCall, { name: 'launchApp' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  if (!options.castSession) {
    return disconnected(call.name);
  }

  try {
    const packageName = await options.castSession.launchApp(call.arguments);
    return {
      ok: true,
      summary: `Launched ${call.arguments.appName ?? packageName}`,
    };
  } catch (error) {
    return {
      ok: false,
      summary: 'App launch failed',
      error: error instanceof Error ? error.message : 'Android app launch failed.',
    };
  }
}

async function executeFocusApp(
  call: Extract<PhoneToolCall, { name: 'focusApp' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  if (!options.castSession) {
    return disconnected(call.name);
  }

  try {
    const packageName = await options.castSession.focusApp(call.arguments);
    return {
      ok: true,
      summary: `Focused ${call.arguments.appName ?? packageName}`,
    };
  } catch (error) {
    return {
      ok: false,
      summary: 'App focus failed',
      error: error instanceof Error ? error.message : 'Android app focus failed.',
    };
  }
}

async function executeTypeText(
  call: Extract<PhoneToolCall, { name: 'typeText' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  if (!options.castSession) {
    return disconnected(call.name);
  }

  await options.castSession.injectText(call.arguments.text);
  return {
    ok: true,
    summary: `Typed ${call.arguments.text.length} characters`,
  };
}

async function executeKeyPress(
  key: 'back' | 'home' | 'enter',
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  if (!options.castSession) {
    return disconnected(key);
  }

  await options.castSession.injectKey(key);
  return {
    ok: true,
    summary: `Pressed ${key}`,
  };
}

function executeScreenshot(options: PhoneControlOptions): AgentToolResult {
  if (!(options.target instanceof HTMLCanvasElement)) {
    return {
      ok: false,
      summary: 'Screenshot is not available',
      error: 'A connected canvas target is required before taking a screenshot.',
    };
  }

  try {
    return {
      ok: true,
      summary: 'Captured current phone screenshot',
      observation: {
        connected: Boolean(options.castSession),
        screenshotDataUrl: options.target.toDataURL('image/png'),
        recentLogs: [],
        capturedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    return {
      ok: false,
      summary: 'Screenshot capture failed',
      error: error instanceof Error ? error.message : 'Canvas screenshot capture failed.',
    };
  }
}

async function executeTap(
  call: Extract<PhoneToolCall, { name: 'tap' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  const channel = getPointerChannel(options, call.name);
  if (!channel.ok) return channel.result;

  const point = mapNormalizedPoint(channel.target, call.arguments);
  await injectPointer(channel, 'pointerdown', point, 1);
  await injectPointer(channel, 'pointerup', point, 0);

  return {
    ok: true,
    summary: `Tapped at ${formatPercent(call.arguments.x)}, ${formatPercent(call.arguments.y)}`,
  };
}

async function executeLongPress(
  call: Extract<PhoneToolCall, { name: 'longPress' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  const channel = getPointerChannel(options, call.name);
  if (!channel.ok) return channel.result;

  const point = mapNormalizedPoint(channel.target, call.arguments);
  await injectPointer(channel, 'pointerdown', point, 1);
  await sleep(options, call.arguments.durationMs);
  await injectPointer(channel, 'pointerup', point, 0);

  return {
    ok: true,
    summary: `Long pressed at ${formatPercent(call.arguments.x)}, ${formatPercent(call.arguments.y)}`,
  };
}

async function executeSwipe(
  call: Extract<PhoneToolCall, { name: 'swipe' }>,
  options: PhoneControlOptions,
): Promise<AgentToolResult> {
  const channel = getPointerChannel(options, call.name);
  if (!channel.ok) return channel.result;

  const start = mapNormalizedPoint(channel.target, {
    x: call.arguments.fromX,
    y: call.arguments.fromY,
  });
  const end = mapNormalizedPoint(channel.target, {
    x: call.arguments.toX,
    y: call.arguments.toY,
  });

  await injectPointer(channel, 'pointerdown', start, 1);
  await sleep(options, call.arguments.durationMs);
  await injectPointer(channel, 'pointermove', end, 1);
  await injectPointer(channel, 'pointerup', end, 0);

  return {
    ok: true,
    summary: `Swiped from ${formatPercent(call.arguments.fromX)}, ${formatPercent(
      call.arguments.fromY,
    )} to ${formatPercent(call.arguments.toX)}, ${formatPercent(call.arguments.toY)}`,
  };
}

function getPointerChannel(options: PhoneControlOptions, commandName: string) {
  if (!options.castSession || !options.target) {
    return {
      ok: false as const,
      result: disconnected(commandName),
    };
  }

  return {
    ok: true as const,
    session: options.castSession,
    target: options.target,
  };
}

function disconnected(commandName: string): AgentToolResult {
  return {
    ok: false,
    summary: 'Phone is not connected',
    error: `Connect an Android device before running ${commandName}.`,
  };
}

function mapNormalizedPoint(target: HTMLElement, point: NormalizedPoint) {
  const rect = target.getBoundingClientRect();

  return {
    clientX: rect.x + rect.width * point.x,
    clientY: rect.y + rect.height * point.y,
  };
}

async function injectPointer(
  channel: { session: AndroidCastSession; target: HTMLElement },
  type: PointerEvent['type'],
  point: { clientX: number; clientY: number },
  buttons: number,
) {
  await channel.session.injectPointerEvent(
    {
      type,
      clientX: point.clientX,
      clientY: point.clientY,
      button: 0,
      buttons,
      pointerId: POINTER_ID,
      pointerType: 'mouse',
    } as PointerEvent,
    channel.target,
  );
}

function sleep(options: PhoneControlOptions, durationMs: number) {
  return (
    options.sleep?.(durationMs) ?? new Promise<void>((resolve) => setTimeout(resolve, durationMs))
  );
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

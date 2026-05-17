import type { AgentToolResult } from '@/agent/types';
import type { PhoneToolCall } from '@/agent/tools';
import { validatePhoneToolCall } from '@/agent/tools';
import type { AndroidCastSession } from './androidCast';

export interface PhoneControlOptions {
  castSession: AndroidCastSession | undefined;
  target: HTMLElement | undefined;
  sleep?: (durationMs: number) => Promise<void>;
}

export interface PhoneControlSession {
  execute: (toolCall: PhoneToolCall) => Promise<AgentToolResult>;
}

type NormalizedPoint = {
  x: number;
  y: number;
};

const POINTER_ID = 1;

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
      return unsupported(
        call.name,
        'Text entry is not implemented for the active phone control channel.',
      );
    case 'keyPress':
      return unsupported(
        call.name,
        `Key press "${call.arguments.key}" is not implemented for the active phone control channel.`,
      );
    case 'pressBack':
      return unsupported(
        call.name,
        'Back navigation is not implemented for the active phone control channel.',
      );
    case 'pressHome':
      return unsupported(
        call.name,
        'Home navigation is not implemented for the active phone control channel.',
      );
    case 'screenshot':
      return unsupported(
        call.name,
        'Screenshot capture is not implemented for the active phone control channel.',
      );
    case 'launchApp':
    case 'focusApp':
      return unsupported(
        call.name,
        'App launch and focus are not implemented for the active phone control channel.',
      );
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
      result: {
        ok: false,
        summary: 'Phone is not connected',
        error: `Connect an Android device before running ${commandName}.`,
      },
    };
  }

  return {
    ok: true as const,
    session: options.castSession,
    target: options.target,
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

function unsupported(commandName: string, error: string): AgentToolResult {
  return {
    ok: false,
    summary: `${commandName} is not available yet`,
    error,
  };
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

import { Type } from '@sinclair/typebox';
import { defineTool } from '@earendil-works/pi-coding-agent';

export interface BrowserToolRequest {
  toolCallId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface BrowserToolResult {
  ok: boolean;
  summary: string;
  error?: string;
  /** Screenshot captured in the browser, as a `data:image/png;base64,...` URL. */
  screenshotDataUrl?: string;
}

export type BrowserToolExecutor = (
  request: BrowserToolRequest,
  signal?: AbortSignal,
) => Promise<BrowserToolResult>;

const NORMALIZED_COORDINATE = Type.Number({
  minimum: 0,
  maximum: 1,
  description: 'Normalized coordinate (0..1)',
});

type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

function toPiResult(name: string, result: BrowserToolResult) {
  const text = result.error ? `${result.summary}: ${result.error}` : result.summary;
  if (!result.ok) {
    // Throwing tells the agent loop the tool failed and feeds `text` back to the model.
    throw new Error(text || `${name} failed`);
  }

  const content: ToolContent[] = [{ type: 'text', text }];
  const image = name === 'screenshot' ? parseDataUrl(result.screenshotDataUrl) : undefined;
  if (image) {
    content.push({ type: 'image', data: image.data, mimeType: image.mimeType });
  }

  return { content, details: {} };
}

function parseDataUrl(dataUrl: string | undefined) {
  if (!dataUrl) return undefined;
  const match = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) return undefined;

  return { mimeType: match[1], data: match[2] };
}

/**
 * Phone tools exposed to the Pi agent session.
 *
 * The phone is attached through WebUSB in the browser, so `execute` forwards the call to the page
 * and waits for the browser to post the result back.
 */
export function createPhoneTools(execute: BrowserToolExecutor) {
  const run = (toolCallId: string, name: string, args: unknown, signal?: AbortSignal) =>
    execute({ toolCallId, name, arguments: (args ?? {}) as Record<string, unknown> }, signal).then(
      (result) => toPiResult(name, result),
    );

  return [
    defineTool({
      name: 'tap',
      label: 'Tap',
      description: 'Tap once on the phone screen. Coordinates are normalized to 0-1.',
      parameters: Type.Object({
        x: NORMALIZED_COORDINATE,
        y: NORMALIZED_COORDINATE,
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'tap', params, signal),
    }),
    defineTool({
      name: 'longPress',
      label: 'Long Press',
      description: 'Long press on the phone screen. Coordinates are normalized to 0-1.',
      parameters: Type.Object({
        x: NORMALIZED_COORDINATE,
        y: NORMALIZED_COORDINATE,
        durationMs: Type.Number({ description: 'Press duration in milliseconds' }),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'longPress', params, signal),
    }),
    defineTool({
      name: 'swipe',
      label: 'Swipe',
      description: 'Swipe from one point to another. All coordinates are normalized to 0-1.',
      parameters: Type.Object({
        fromX: NORMALIZED_COORDINATE,
        fromY: NORMALIZED_COORDINATE,
        toX: NORMALIZED_COORDINATE,
        toY: NORMALIZED_COORDINATE,
        durationMs: Type.Number({ description: 'Swipe duration in milliseconds' }),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'swipe', params, signal),
    }),
    defineTool({
      name: 'typeText',
      label: 'Type Text',
      description: 'Type ASCII text into the focused input field.',
      parameters: Type.Object({
        text: Type.String({ description: 'Text to type' }),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'typeText', params, signal),
    }),
    defineTool({
      name: 'keyPress',
      label: 'Key Press',
      description: 'Send a single key event to the phone.',
      parameters: Type.Object({
        key: Type.Union([Type.Literal('back'), Type.Literal('home'), Type.Literal('enter')], {
          description: 'Key name: back, home, or enter',
        }),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'keyPress', params, signal),
    }),
    defineTool({
      name: 'pressBack',
      label: 'Press Back',
      description: 'Press the Android back key.',
      parameters: Type.Object({}),
      execute: (toolCallId, params, signal) => run(toolCallId, 'pressBack', params, signal),
    }),
    defineTool({
      name: 'pressHome',
      label: 'Press Home',
      description: 'Press the Android home key.',
      parameters: Type.Object({}),
      execute: (toolCallId, params, signal) => run(toolCallId, 'pressHome', params, signal),
    }),
    defineTool({
      name: 'wait',
      label: 'Wait',
      description: 'Wait for the screen to settle before taking the next step.',
      parameters: Type.Object({
        durationMs: Type.Number({ description: 'Wait duration in milliseconds' }),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'wait', params, signal),
    }),
    defineTool({
      name: 'screenshot',
      label: 'Screenshot',
      description: 'Capture the current phone screen and return it as an image.',
      parameters: Type.Object({}),
      execute: (toolCallId, params, signal) => run(toolCallId, 'screenshot', params, signal),
    }),
    defineTool({
      name: 'launchApp',
      label: 'Launch App',
      description: 'Launch an installed Android app by package name or display name.',
      parameters: Type.Object({
        packageName: Type.Optional(Type.String({ description: 'Android package name' })),
        appName: Type.Optional(Type.String({ description: 'App display name' })),
        activityName: Type.Optional(Type.String({ description: 'Activity name' })),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'launchApp', params, signal),
    }),
    defineTool({
      name: 'focusApp',
      label: 'Focus App',
      description: 'Bring an already running Android app to the foreground.',
      parameters: Type.Object({
        packageName: Type.Optional(Type.String({ description: 'Android package name' })),
        appName: Type.Optional(Type.String({ description: 'App display name' })),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'focusApp', params, signal),
    }),
    defineTool({
      name: 'listApps',
      label: 'List Apps',
      description: 'List the Android apps installed on the connected device.',
      parameters: Type.Object({
        includeSystemApps: Type.Optional(Type.Boolean()),
        showLabels: Type.Optional(Type.Boolean()),
      }),
      execute: (toolCallId, params, signal) => run(toolCallId, 'listApps', params, signal),
    }),
  ];
}

export type PhoneTools = ReturnType<typeof createPhoneTools>;

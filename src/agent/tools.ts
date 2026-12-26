export const phoneToolNames = [
  'tap',
  'longPress',
  'swipe',
  'typeText',
  'keyPress',
  'pressBack',
  'pressHome',
  'wait',
  'screenshot',
  'launchApp',
  'focusApp',
  'listApps',
] as const;

export type PhoneToolName = (typeof phoneToolNames)[number];
export type PhoneKey = 'back' | 'home' | 'enter';

export interface TapToolCall {
  id: string;
  name: 'tap';
  arguments: {
    x: number;
    y: number;
  };
}

export interface LongPressToolCall {
  id: string;
  name: 'longPress';
  arguments: {
    x: number;
    y: number;
    durationMs: number;
  };
}

export interface SwipeToolCall {
  id: string;
  name: 'swipe';
  arguments: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    durationMs: number;
  };
}

export interface TypeTextToolCall {
  id: string;
  name: 'typeText';
  arguments: {
    text: string;
  };
}

export interface KeyPressToolCall {
  id: string;
  name: 'keyPress';
  arguments: {
    key: PhoneKey;
  };
}

export interface PressBackToolCall {
  id: string;
  name: 'pressBack';
  arguments: Record<string, never>;
}

export interface PressHomeToolCall {
  id: string;
  name: 'pressHome';
  arguments: Record<string, never>;
}

export interface WaitToolCall {
  id: string;
  name: 'wait';
  arguments: {
    durationMs: number;
  };
}

export interface ScreenshotToolCall {
  id: string;
  name: 'screenshot';
  arguments: Record<string, never>;
}

export interface LaunchAppToolCall {
  id: string;
  name: 'launchApp';
  arguments: {
    packageName?: string;
    appName?: string;
    activityName?: string;
  };
}

export interface FocusAppToolCall {
  id: string;
  name: 'focusApp';
  arguments: {
    packageName?: string;
    appName?: string;
  };
}

export interface ListAppsToolCall {
  id: string;
  name: 'listApps';
  arguments: {
    includeSystemApps?: boolean;
    showLabels?: boolean;
    serial?: string;
  };
}

export type PhoneToolCall =
  | TapToolCall
  | LongPressToolCall
  | SwipeToolCall
  | TypeTextToolCall
  | KeyPressToolCall
  | PressBackToolCall
  | PressHomeToolCall
  | WaitToolCall
  | ScreenshotToolCall
  | LaunchAppToolCall
  | FocusAppToolCall
  | ListAppsToolCall;

type ToolInput = {
  id?: unknown;
  name?: unknown;
  arguments?: unknown;
};

export function validatePhoneToolCall(input: ToolInput): PhoneToolCall {
  const id = readNonEmptyString(input.id, 'tool id');
  const args = readArguments(input.arguments);

  switch (input.name) {
    case 'tap':
      return {
        id,
        name: input.name,
        arguments: {
          x: readNormalizedCoordinate(args.x, 'tap.x'),
          y: readNormalizedCoordinate(args.y, 'tap.y'),
        },
      };
    case 'longPress':
      return {
        id,
        name: input.name,
        arguments: {
          x: readNormalizedCoordinate(args.x, 'longPress.x'),
          y: readNormalizedCoordinate(args.y, 'longPress.y'),
          durationMs: readPositiveNumber(args.durationMs, 'longPress.durationMs'),
        },
      };
    case 'swipe':
      return {
        id,
        name: input.name,
        arguments: {
          fromX: readNormalizedCoordinate(args.fromX, 'swipe.fromX'),
          fromY: readNormalizedCoordinate(args.fromY, 'swipe.fromY'),
          toX: readNormalizedCoordinate(args.toX, 'swipe.toX'),
          toY: readNormalizedCoordinate(args.toY, 'swipe.toY'),
          durationMs: readPositiveNumber(args.durationMs, 'swipe.durationMs'),
        },
      };
    case 'typeText':
      return {
        id,
        name: input.name,
        arguments: {
          text: readNonEmptyString(args.text, 'typeText.text'),
        },
      };
    case 'keyPress':
      return {
        id,
        name: input.name,
        arguments: {
          key: readPhoneKey(args.key),
        },
      };
    case 'pressBack':
      return {
        id,
        name: input.name,
        arguments: {},
      };
    case 'pressHome':
      return {
        id,
        name: input.name,
        arguments: {},
      };
    case 'wait':
      return {
        id,
        name: input.name,
        arguments: {
          durationMs: readPositiveNumber(args.durationMs, 'wait.durationMs'),
        },
      };
    case 'screenshot':
      return {
        id,
        name: input.name,
        arguments: {},
      };
    case 'launchApp':
      if (args.packageName === undefined && args.appName === undefined) {
        throw new Error('launchApp requires packageName or appName');
      }

      return {
        id,
        name: input.name,
        arguments: {
          packageName:
            args.packageName === undefined
              ? undefined
              : readNonEmptyString(args.packageName, 'launchApp.packageName'),
          appName:
            args.appName === undefined
              ? undefined
              : readNonEmptyString(args.appName, 'launchApp.appName'),
          activityName:
            args.activityName === undefined
              ? undefined
              : readNonEmptyString(args.activityName, 'launchApp.activityName'),
        },
      };
    case 'focusApp':
      if (args.packageName === undefined && args.appName === undefined) {
        throw new Error('focusApp requires packageName or appName');
      }

      return {
        id,
        name: input.name,
        arguments: {
          packageName:
            args.packageName === undefined
              ? undefined
              : readNonEmptyString(args.packageName, 'focusApp.packageName'),
          appName:
            args.appName === undefined
              ? undefined
              : readNonEmptyString(args.appName, 'focusApp.appName'),
        },
      };
    case 'listApps':
      return {
        id,
        name: input.name,
        arguments: {
          includeSystemApps:
            args.includeSystemApps === undefined
              ? undefined
              : readBoolean(args.includeSystemApps, 'listApps.includeSystemApps'),
          showLabels:
            args.showLabels === undefined
              ? undefined
              : readBoolean(args.showLabels, 'listApps.showLabels'),
          serial:
            args.serial === undefined
              ? undefined
              : readNonEmptyString(args.serial, 'listApps.serial'),
        },
      };
    default:
      throw new Error(`Unsupported phone tool: ${String(input.name)}`);
  }
}

function readArguments(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('tool arguments must be an object');
  }

  return value as Record<string, unknown>;
}

function readNormalizedCoordinate(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${label} must be a normalized coordinate between 0 and 1`);
  }

  return value;
}

function readPositiveNumber(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive number`);
  }

  return value;
}

function readNonEmptyString(value: unknown, label: string) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return value;
}

function readBoolean(value: unknown, label: string) {
  if (typeof value !== 'boolean') {
    throw new Error(`${label} must be a boolean`);
  }

  return value;
}

function readPhoneKey(value: unknown): PhoneKey {
  if (value === 'back' || value === 'home' || value === 'enter') {
    return value;
  }

  throw new Error('keyPress.key must be back, home, or enter');
}

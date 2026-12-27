import { Type } from '@sinclair/typebox';
import { defineTool } from '@earendil-works/pi-coding-agent';
import { escapeShellArg, type AdbClient } from '../device/adb';
import { launchAndroidApp, listInstalledPackages, type ShellRunner } from '../device/app-launcher';
import { readForegroundApp } from '../device/device-context';
import { t, type ServerLocale } from '../i18n';
import {
  extractUiXml,
  formatUiNodes,
  nodeCenter,
  parseUiDump,
  type UiNode,
} from '../device/ui-tree';

export type ToolRisk = 'read' | 'interactive' | 'high';

export interface ToolApprovalRequest {
  toolCallId: string;
  name: string;
  arguments: Record<string, unknown>;
  risk: ToolRisk;
  summary: string;
}

/** Snapshot of a successful tool run, used by agent memory recording. */
export interface ToolExecutionRecord {
  name: string;
  args: Record<string, unknown>;
  /** Control tree cached by the most recent `ui` call, if any. */
  nodes?: UiNode[];
  adb: AdbClient;
  serial: string;
}

export interface PhoneToolContext {
  adb: AdbClient;
  serial: string;
  /** Resolves true when the operation may run (either approved by policy or by the user). */
  requestApproval: (request: ToolApprovalRequest) => Promise<boolean>;
  /** Optional observer invoked after a tool runs successfully (agent memory recording). */
  onToolExecuted?: (record: ToolExecutionRecord) => void | Promise<void>;
  /** Language for approval summaries and tool results (default zh). */
  locale?: ServerLocale;
}

export interface PhoneToolDeps {
  /** Returns the context of the active run; throws a user-facing message when unavailable. */
  getContext: () => PhoneToolContext;
}

const MAX_SHELL_OUTPUT = 6000;
const MAX_APPS_OUTPUT = 4000;
const MAX_SCREENSHOT_BYTES = 6 * 1024 * 1024;
const MAX_TEXT_INPUT_LENGTH = 500;

interface ToolSuccess {
  content: Array<
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  >;
  details: { ok: boolean; summary: string; risk?: ToolRisk };
}

const KEY_CODES: Record<string, string> = {
  back: 'KEYCODE_BACK',
  home: 'KEYCODE_HOME',
  enter: 'KEYCODE_ENTER',
  recents: 'KEYCODE_APP_SWITCH',
  delete: 'KEYCODE_DEL',
  power: 'KEYCODE_POWER',
  volumeUp: 'KEYCODE_VOLUME_UP',
  volumeDown: 'KEYCODE_VOLUME_DOWN',
  tab: 'KEYCODE_TAB',
  escape: 'KEYCODE_ESCAPE',
  up: 'KEYCODE_DPAD_UP',
  down: 'KEYCODE_DPAD_DOWN',
  left: 'KEYCODE_DPAD_LEFT',
  right: 'KEYCODE_DPAD_RIGHT',
};

const SAFE_SHELL_PATTERN =
  /^\s*(?:getprop|dumpsys|ls|cat|pidof|ps|df|uname|id|wm\s+(?:size|density)|settings\s+get|pm\s+list|cmd\s+package\s+(?:query-activities|resolve-activity|list))\b/;
const INTERACTIVE_SHELL_PATTERN =
  /^\s*(?:input\s+(?:tap|swipe|text|keyevent|press|roll|motionevent)|am\s+start|monkey)\b/;
const SHELL_METACHARACTERS = /[;&|><`$]/;

export function resolveKeyCode(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.startsWith('KEYCODE_')) return trimmed;
  return KEY_CODES[trimmed] ?? KEY_CODES[trimmed.toLowerCase()];
}

export function classifyToolRisk(name: string, args: Record<string, unknown>): ToolRisk {
  if (name === 'screenshot' || name === 'ui') return 'read';
  if (name === 'tap' || name === 'swipe' || name === 'type' || name === 'key') {
    return 'interactive';
  }
  if (name === 'app') {
    return args.action === 'list' || args.action === 'current' ? 'read' : 'interactive';
  }
  if (name === 'adbShell') {
    const command = typeof args.command === 'string' ? args.command : '';
    if (!SHELL_METACHARACTERS.test(command) && SAFE_SHELL_PATTERN.test(command)) return 'read';
    if (!SHELL_METACHARACTERS.test(command) && INTERACTIVE_SHELL_PATTERN.test(command)) {
      return 'interactive';
    }
    return 'high';
  }
  return 'high';
}

export function describeToolCall(
  name: string,
  args: Record<string, unknown>,
  locale: ServerLocale = 'zh',
): string {
  switch (name) {
    case 'ui':
      return t(locale, 'tool.uiSummary');
    case 'screenshot':
      return t(locale, 'tool.screenshotSummary');
    case 'tap': {
      const node = numberArg(args.node);
      const x = numberArg(args.x) ?? '?';
      const y = numberArg(args.y) ?? '?';
      const target = node !== undefined ? t(locale, 'tool.targetNode', { node }) : `(${x}, ${y})`;
      const long = (numberArg(args.durationMs) ?? 0) > 0;
      return t(locale, long ? 'step.longPress' : 'step.tap', { target });
    }
    case 'swipe': {
      const fromX = numberArg(args.fromX) ?? '?';
      const fromY = numberArg(args.fromY) ?? '?';
      const toX = numberArg(args.toX) ?? '?';
      const toY = numberArg(args.toY) ?? '?';
      return t(locale, 'tool.swipe', { fromX, fromY, toX, toY });
    }
    case 'type':
      return t(locale, 'tool.type', { text: truncate(argString(args.text), 24) });
    case 'key':
      return t(locale, 'tool.key', { key: argString(args.key) });
    case 'app': {
      const action = argString(args.action);
      if (action === 'launch') {
        const target =
          argString(args.packageName) || argString(args.appName) || t(locale, 'tool.appUnknown');
        return t(locale, 'tool.appLaunch', { target });
      }
      return action === 'current' ? t(locale, 'tool.appCurrent') : t(locale, 'tool.appList');
    }
    case 'adbShell':
      return t(locale, 'tool.adbShell', { command: truncate(argString(args.command), 60) });
    default:
      return name;
  }
}

function argString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function numberArg(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Phone tools exposed to the Pi agent session. They run on this machine against the USB device
 * through `adb`; every mutating action goes through the run's approval policy first.
 */
export function createPhoneTools(deps: PhoneToolDeps) {
  const uiNodesBySerial = new Map<string, UiNode[]>();

  const run = async (
    toolCallId: string,
    name: string,
    args: Record<string, unknown>,
    executor: (ctx: PhoneToolContext, shell: ShellRunner) => Promise<ToolSuccess>,
  ): Promise<ToolSuccess> => {
    const ctx = deps.getContext();
    const locale = ctx.locale ?? 'zh';
    const risk = classifyToolRisk(name, args);
    const summary = describeToolCall(name, args, locale);
    const approved = await ctx.requestApproval({
      toolCallId,
      name,
      arguments: args,
      risk,
      summary,
    });
    if (!approved) {
      throw new Error(t(locale, 'agent.approvalRejected', { summary }));
    }
    const shell: ShellRunner = async (command) => ctx.adb.shellArgs(ctx.serial, command);
    const result = await executor(ctx, shell);
    if (ctx.onToolExecuted) {
      const nodes = uiNodesBySerial.get(ctx.serial);
      const record: ToolExecutionRecord = { name, args, adb: ctx.adb, serial: ctx.serial };
      if (nodes && nodes.length > 0) record.nodes = [...nodes];
      await Promise.resolve(ctx.onToolExecuted(record)).catch(() => undefined);
    }
    return { ...result, details: { ...result.details, risk } };
  };

  return [
    defineTool({
      name: 'ui',
      label: 'UI Tree',
      description:
        '读取当前屏幕的控件树（uiautomator dump），返回带序号的可见节点（文本、id、可点击性和 bounds）。操作前优先用它确认界面，返回的序号可用于 tap 的 node 参数。',
      parameters: Type.Object({}),
      execute: (toolCallId, _params) =>
        run(toolCallId, 'ui', {}, async (ctx) => {
          const result = await ctx.adb.shell(
            ctx.serial,
            'uiautomator dump /data/local/tmp/window_dump.xml >/dev/null 2>&1; cat /data/local/tmp/window_dump.xml',
          );
          const locale = ctx.locale ?? 'zh';
          const xml = extractUiXml(result.stdout);
          if (!xml) {
            const output = `${result.stdout}\n${result.stderr}`.trim();
            const detail = output
              ? t(locale, 'tool.dumpFailedDetail', { output: truncate(output, 200) })
              : '';
            throw new Error(t(locale, 'tool.dumpFailed', { detail }));
          }
          const nodes = parseUiDump(xml);
          uiNodesBySerial.set(ctx.serial, nodes);
          return {
            content: [{ type: 'text', text: formatUiNodes(nodes) }],
            details: { ok: true, summary: t(locale, 'tool.treeSummary', { count: nodes.length }) },
          };
        }),
    }),
    defineTool({
      name: 'screenshot',
      label: 'Screenshot',
      description:
        '截取当前屏幕并作为图片返回。控件树拿不到内容时（游戏、Canvas、图片、WebView）使用；返回的图片包含设备原生分辨率画面。',
      parameters: Type.Object({}),
      execute: (toolCallId) =>
        run(toolCallId, 'screenshot', {}, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const bytes = await ctx.adb.execOut(ctx.serial, 'screencap -p');
          if (bytes.length === 0) {
            throw new Error(t(locale, 'tool.screenshotEmpty'));
          }
          if (bytes.length > MAX_SCREENSHOT_BYTES) {
            throw new Error(t(locale, 'tool.screenshotTooLarge', { bytes: bytes.length }));
          }
          const data = bytes.toString('base64');
          return {
            content: [
              { type: 'text', text: t(locale, 'tool.screenshotTaken') },
              { type: 'image', data, mimeType: 'image/png' },
            ],
            details: {
              ok: true,
              summary: t(locale, 'tool.screenshotSummarySize', {
                kb: Math.round(bytes.length / 1024),
              }),
            },
          };
        }),
    }),
    defineTool({
      name: 'tap',
      label: 'Tap',
      description:
        '点击屏幕。优先传 node（最近一次 ui 结果里的节点序号），没有合适节点时再传设备原生像素坐标 x、y；durationMs > 0 表示长按。',
      parameters: Type.Object({
        node: Type.Optional(Type.Number({ description: '最近一次 ui 结果中的节点序号' })),
        x: Type.Optional(Type.Number({ description: '设备原生像素 X 坐标' })),
        y: Type.Optional(Type.Number({ description: '设备原生像素 Y 坐标' })),
        durationMs: Type.Optional(Type.Number({ description: '长按毫秒数，默认 0（普通点击）' })),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'tap', params as Record<string, unknown>, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const point = resolveTapPoint(ctx.serial, params, uiNodesBySerial, locale);
          const duration = Number.isFinite(params.durationMs)
            ? Math.max(0, params.durationMs ?? 0)
            : 0;
          const command =
            duration > 0
              ? `input swipe ${point.x} ${point.y} ${point.x} ${point.y} ${Math.round(duration)}`
              : `input tap ${point.x} ${point.y}`;
          await ctx.adb.shell(ctx.serial, command);
          return {
            content: [
              {
                type: 'text',
                text: t(locale, duration > 0 ? 'tool.longPressed' : 'tool.tapped', {
                  x: point.x,
                  y: point.y,
                }),
              },
            ],
            details: {
              ok: true,
              summary: t(locale, duration > 0 ? 'step.longPress' : 'step.tap', {
                target: `(${point.x}, ${point.y})`,
              }),
            },
          };
        }),
    }),
    defineTool({
      name: 'swipe',
      label: 'Swipe',
      description: '在屏幕上滑动，坐标为设备原生像素；durationMs 控制滑动时长（默认 300ms）。',
      parameters: Type.Object({
        fromX: Type.Number(),
        fromY: Type.Number(),
        toX: Type.Number(),
        toY: Type.Number(),
        durationMs: Type.Optional(Type.Number({ description: '滑动时长毫秒，默认 300' })),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'swipe', params as Record<string, unknown>, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const duration = Math.max(1, Math.round(params.durationMs ?? 300));
          await ctx.adb.shell(
            ctx.serial,
            `input swipe ${round(params.fromX)} ${round(params.fromY)} ${round(params.toX)} ${round(params.toY)} ${duration}`,
          );
          return {
            content: [
              {
                type: 'text',
                text: t(locale, 'tool.swiped', {
                  fromX: round(params.fromX),
                  fromY: round(params.fromY),
                  toX: round(params.toX),
                  toY: round(params.toY),
                }),
              },
            ],
            details: { ok: true, summary: t(locale, 'tool.swipeDone') },
          };
        }),
    }),
    defineTool({
      name: 'type',
      label: 'Type Text',
      description: '在当前聚焦的输入框输入 ASCII 文本（adb input text 不支持中文/表情）。',
      parameters: Type.Object({
        text: Type.String({ description: '要输入的 ASCII 文本' }),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'type', params as Record<string, unknown>, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const text = params.text;
          if (text.length === 0) throw new Error(t(locale, 'tool.textEmpty'));
          if (text.length > MAX_TEXT_INPUT_LENGTH) {
            throw new Error(t(locale, 'tool.textTooLong', { max: MAX_TEXT_INPUT_LENGTH }));
          }
          if (/[^\x20-\x7E]/.test(text)) {
            throw new Error(t(locale, 'tool.textAsciiOnly'));
          }
          const escaped = text.replace(/ /g, '%s');
          await ctx.adb.shell(ctx.serial, `input text ${escapeShellArg(escaped)}`);
          return {
            content: [
              { type: 'text', text: t(locale, 'tool.typed', { text: truncate(text, 60) }) },
            ],
            details: { ok: true, summary: t(locale, 'tool.type', { text: truncate(text, 24) }) },
          };
        }),
    }),
    defineTool({
      name: 'key',
      label: 'Key',
      description:
        '发送按键事件。常用：back、home、enter、recents、delete、power、volumeUp、volumeDown、up、down、left、right，也可以直接传 KEYCODE_*。',
      parameters: Type.Object({
        key: Type.String({ description: '按键名或 KEYCODE_*' }),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'key', params as Record<string, unknown>, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const raw = params.key.trim();
          const keyCode = resolveKeyCode(raw);
          if (!keyCode) {
            throw new Error(
              t(locale, 'tool.keyUnsupported', {
                key: raw,
                available: Object.keys(KEY_CODES).join(', '),
              }),
            );
          }
          await ctx.adb.shell(ctx.serial, `input keyevent ${keyCode}`);
          return {
            content: [{ type: 'text', text: t(locale, 'tool.keySent', { keyCode }) }],
            details: { ok: true, summary: t(locale, 'tool.key', { key: raw }) },
          };
        }),
    }),
    defineTool({
      name: 'app',
      label: 'App',
      description:
        '应用管理。action=launch：用 packageName 或 appName 启动应用；action=current：查询前台应用；action=list：列出已安装应用（默认第三方应用，showLabels=true 带显示名）。',
      parameters: Type.Object({
        action: Type.Union(
          [Type.Literal('launch'), Type.Literal('current'), Type.Literal('list')],
          {
            description: 'launch / current / list',
          },
        ),
        packageName: Type.Optional(Type.String({ description: 'Android package name' })),
        appName: Type.Optional(Type.String({ description: '应用显示名（中文或英文）' })),
        activityName: Type.Optional(Type.String({ description: '可选的 Activity 名' })),
        includeSystemApps: Type.Optional(Type.Boolean()),
        showLabels: Type.Optional(Type.Boolean()),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'app', params as Record<string, unknown>, async (ctx, shell) => {
          const locale = ctx.locale ?? 'zh';
          if (params.action === 'launch') {
            const packageName = await launchAndroidApp(
              shell,
              {
                packageName: params.packageName,
                appName: params.appName,
                activityName: params.activityName,
              },
              locale,
            );
            return {
              content: [{ type: 'text', text: t(locale, 'tool.appStarted', { packageName }) }],
              details: { ok: true, summary: t(locale, 'step.app', { target: packageName }) },
            };
          }
          if (params.action === 'current') {
            const foreground = await readForegroundApp(ctx.adb, ctx.serial);
            return {
              content: [
                {
                  type: 'text',
                  text: foreground
                    ? t(locale, 'tool.foreground', { foreground })
                    : t(locale, 'tool.foregroundUnknown'),
                },
              ],
              details: {
                ok: true,
                summary: foreground
                  ? t(locale, 'tool.foregroundSummary', { foreground })
                  : t(locale, 'tool.foregroundSummaryUnknown'),
              },
            };
          }
          const packages = await listInstalledPackages(shell, {
            includeSystemApps: params.includeSystemApps,
            showLabels: params.showLabels,
          });
          if (packages.length === 0) {
            return {
              content: [{ type: 'text', text: t(locale, 'tool.noApps') }],
              details: { ok: true, summary: t(locale, 'tool.listedZero') },
            };
          }
          return {
            content: [{ type: 'text', text: truncate(packages.join('\n'), MAX_APPS_OUTPUT) }],
            details: {
              ok: true,
              summary: t(locale, 'tool.listedCount', { count: packages.length }),
            },
          };
        }),
    }),
    defineTool({
      name: 'adbShell',
      label: 'ADB Shell',
      description:
        '在设备上执行 adb shell 命令（高级手段，优先使用专用工具）。只读命令直接执行；写操作需要用户批准；不要用它做危险或不可逆的事。',
      parameters: Type.Object({
        command: Type.String({ description: '要执行的 shell 命令' }),
      }),
      execute: (toolCallId, params) =>
        run(toolCallId, 'adbShell', params as Record<string, unknown>, async (ctx) => {
          const locale = ctx.locale ?? 'zh';
          const command = params.command.trim();
          if (!command) throw new Error(t(locale, 'tool.shellEmptyCommand'));
          const result = await ctx.adb.shell(ctx.serial, command);
          const output = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n');
          const text = output
            ? `exit=${result.exitCode}\n${truncate(output, MAX_SHELL_OUTPUT)}`
            : `exit=${result.exitCode}${t(locale, 'tool.shellEmpty')}`;
          return {
            content: [{ type: 'text', text }],
            details: {
              ok: true,
              summary: t(locale, 'tool.shellSummary', { command: truncate(command, 60) }),
            },
          };
        }),
    }),
  ];
}

function resolveTapPoint(
  serial: string,
  params: { node?: number; x?: number; y?: number },
  uiNodesBySerial: Map<string, UiNode[]>,
  locale: ServerLocale = 'zh',
): { x: number; y: number } {
  if (typeof params.node === 'number') {
    const nodes = uiNodesBySerial.get(serial);
    if (!nodes || nodes.length === 0) {
      throw new Error(t(locale, 'tool.tapNoNodes'));
    }
    const node = nodes[Math.round(params.node)];
    if (!node) {
      throw new Error(t(locale, 'tool.tapNodeRange', { node: params.node, count: nodes.length }));
    }
    return nodeCenter(node);
  }
  if (typeof params.x === 'number' && typeof params.y === 'number') {
    return { x: round(params.x), y: round(params.y) };
  }
  throw new Error(t(locale, 'tool.tapNeedsTarget'));
}

function round(value: number) {
  return Math.max(0, Math.round(value));
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export type PhoneTools = ReturnType<typeof createPhoneTools>;

// @vitest-environment node
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AdbClient } from '../../device/adb';
import {
  classifyToolRisk,
  createPhoneTools,
  describeToolCall,
  type PhoneToolContext,
  type ToolApprovalRequest,
  type ToolExecutionRecord,
} from '../phone-tools';

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="WLAN" resource-id="com.android.settings:id/title" class="android.widget.TextView" content-desc="" clickable="true" bounds="[0,100][1080,240]" /><node index="1" text="搜索" resource-id="" class="android.widget.Button" content-desc="" clickable="true" bounds="[0,300][1080,380]" /></hierarchy>`;

interface FakeAdbOptions {
  shell?: (
    serial: string,
    command: string,
  ) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
  shellArgs?: (
    serial: string,
    args: string[],
  ) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
  execOut?: (serial: string, command: string) => Promise<Buffer>;
}

function createFakeAdb(options: FakeAdbOptions = {}) {
  const shell = vi.fn(options.shell ?? (async () => ({ exitCode: 0, stdout: '', stderr: '' })));
  const shellArgs = vi.fn(
    options.shellArgs ?? (async () => ({ exitCode: 0, stdout: '', stderr: '' })),
  );
  const execOut = vi.fn(options.execOut ?? (async () => Buffer.from([])));
  const adb = { shell, shellArgs, execOut } as unknown as AdbClient;
  return { adb, shell, shellArgs, execOut };
}

function createDeps(adb: AdbClient, options: { approve?: boolean } = {}) {
  const requests: ToolApprovalRequest[] = [];
  const context: PhoneToolContext = {
    adb,
    serial: 'serial-1',
    requestApproval: async (request) => {
      requests.push(request);
      return options.approve ?? true;
    },
  };
  return {
    deps: { getContext: () => context },
    requests,
  };
}

function findTool(tools: ReturnType<typeof createPhoneTools>, name: string) {
  const tool = tools.find((item) => item.name === name);
  if (!tool) throw new Error(`missing tool: ${name}`);
  return tool;
}

const dummyContext = {} as never;

describe('tool risk classification', () => {
  it('treats observation tools and read-only queries as read', () => {
    expect(classifyToolRisk('ui', {})).toBe('read');
    expect(classifyToolRisk('screenshot', {})).toBe('read');
    expect(classifyToolRisk('app', { action: 'list' })).toBe('read');
    expect(classifyToolRisk('app', { action: 'current' })).toBe('read');
    expect(classifyToolRisk('adbShell', { command: 'getprop ro.product.model' })).toBe('read');
    expect(classifyToolRisk('adbShell', { command: 'dumpsys activity activities' })).toBe('read');
  });

  it('treats input actions as interactive', () => {
    expect(classifyToolRisk('tap', { x: 1, y: 2 })).toBe('interactive');
    expect(classifyToolRisk('swipe', {})).toBe('interactive');
    expect(classifyToolRisk('type', { text: 'hi' })).toBe('interactive');
    expect(classifyToolRisk('key', { key: 'back' })).toBe('interactive');
    expect(classifyToolRisk('app', { action: 'launch', packageName: 'com.x.y' })).toBe(
      'interactive',
    );
    expect(classifyToolRisk('adbShell', { command: 'input keyevent 3' })).toBe('interactive');
  });

  it('treats unknown or chained shell commands as high risk', () => {
    expect(classifyToolRisk('adbShell', { command: 'rm -rf /sdcard/x' })).toBe('high');
    expect(classifyToolRisk('adbShell', { command: 'pm uninstall com.foo' })).toBe('high');
    expect(classifyToolRisk('adbShell', { command: 'getprop x; reboot' })).toBe('high');
    expect(classifyToolRisk('adbShell', { command: 'dumpsys activity | busybox x' })).toBe('high');
    expect(classifyToolRisk('mystery', {})).toBe('high');
  });

  it('describes calls for approval prompts', () => {
    expect(describeToolCall('tap', { node: 2 })).toBe('点击 节点 #2');
    expect(describeToolCall('tap', { x: 10, y: 20 })).toBe('点击 (10, 20)');
    expect(describeToolCall('adbShell', { command: 'pm uninstall com.foo' })).toContain(
      'pm uninstall com.foo',
    );
  });
});

describe('phone tools', () => {
  it('reads the control tree and taps a cached node by index', async () => {
    const { adb, shell } = createFakeAdb({
      shell: async (_serial, command) => {
        if (command.includes('uiautomator dump')) {
          return { exitCode: 0, stdout: `UI hierchary dumped\n${DUMP}\n`, stderr: '' };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    });
    const { deps, requests } = createDeps(adb);
    const tools = createPhoneTools(deps);

    const uiResult = await findTool(tools, 'ui').execute(
      'call-1',
      {},
      undefined,
      undefined,
      dummyContext,
    );
    expect(uiResult.content[0]).toMatchObject({ type: 'text' });
    expect((uiResult.content[0] as { text: string }).text).toContain('[0] text="WLAN"');

    const tapResult = await findTool(tools, 'tap').execute(
      'call-2',
      { node: 0 },
      undefined,
      undefined,
      dummyContext,
    );
    expect((tapResult.content[0] as { text: string }).text).toBe('已点击 (540, 170)');
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input tap 540 170');

    expect(requests.map((request) => `${request.name}:${request.risk}`)).toEqual([
      'ui:read',
      'tap:interactive',
    ]);
  });

  it('supports long press and swipes with pixel coordinates', async () => {
    const { adb, shell } = createFakeAdb();
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);

    await findTool(tools, 'tap').execute(
      'call-1',
      { x: 100, y: 200, durationMs: 800 },
      undefined,
      undefined,
      dummyContext,
    );
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input swipe 100 200 100 200 800');

    await findTool(tools, 'swipe').execute(
      'call-2',
      { fromX: 1, fromY: 2, toX: 300, toY: 400, durationMs: 500 },
      undefined,
      undefined,
      dummyContext,
    );
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input swipe 1 2 300 400 500');
  });

  it('returns a screenshot as image content for vision models', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const { adb, execOut } = createFakeAdb({ execOut: async () => png });
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);

    const result = await findTool(tools, 'screenshot').execute(
      'call-1',
      {},
      undefined,
      undefined,
      dummyContext,
    );

    expect(execOut).toHaveBeenCalledWith('serial-1', 'screencap -p');
    expect(result.content[1]).toEqual({
      type: 'image',
      data: png.toString('base64'),
      mimeType: 'image/png',
    });
  });

  it('rejects the tool call when the user denies approval', async () => {
    const { adb, shell } = createFakeAdb();
    const { deps } = createDeps(adb, { approve: false });
    const tools = createPhoneTools(deps);

    await expect(
      findTool(tools, 'tap').execute(
        'call-1',
        { x: 10, y: 20 },
        undefined,
        undefined,
        dummyContext,
      ),
    ).rejects.toThrow(/用户拒绝/);
    expect(shell).not.toHaveBeenCalled();
  });

  it('types ASCII text, escapes spaces and rejects non-ASCII', async () => {
    const { adb, shell } = createFakeAdb();
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);
    const typeTool = findTool(tools, 'type');

    await typeTool.execute('call-1', { text: 'hello world' }, undefined, undefined, dummyContext);
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input text hello%sworld');

    await expect(
      typeTool.execute('call-2', { text: '你好' }, undefined, undefined, dummyContext),
    ).rejects.toThrow(/ASCII/);
  });

  it('sends key events', async () => {
    const { adb, shell } = createFakeAdb();
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);

    await findTool(tools, 'key').execute(
      'call-1',
      { key: 'back' },
      undefined,
      undefined,
      dummyContext,
    );
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input keyevent KEYCODE_BACK');

    await findTool(tools, 'key').execute(
      'call-2',
      { key: 'KEYCODE_POWER' },
      undefined,
      undefined,
      dummyContext,
    );
    expect(shell).toHaveBeenLastCalledWith('serial-1', 'input keyevent KEYCODE_POWER');
  });

  it('queries the current app and lists packages', async () => {
    const { adb, shell, shellArgs } = createFakeAdb({
      shell: async () => ({
        exitCode: 0,
        stdout: 'mResumedActivity: ActivityRecord{abc u0 com.android.settings/.Settings t1}',
        stderr: '',
      }),
      shellArgs: async (_serial, args) => {
        if (args.includes('packages')) {
          return { exitCode: 0, stdout: 'package:com.example.app\n', stderr: '' };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    });
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);

    const current = await findTool(tools, 'app').execute(
      'call-1',
      { action: 'current' },
      undefined,
      undefined,
      dummyContext,
    );
    expect((current.content[0] as { text: string }).text).toContain(
      'com.android.settings/.Settings',
    );
    expect(shell).toHaveBeenCalled();

    const list = await findTool(tools, 'app').execute(
      'call-2',
      { action: 'list' },
      undefined,
      undefined,
      dummyContext,
    );
    expect((list.content[0] as { text: string }).text).toContain('com.example.app');
    expect(shellArgs).toHaveBeenCalledWith('serial-1', ['pm', 'list', 'packages', '-3']);
  });

  it('describes tool calls and rejections in the requested language', async () => {
    expect(describeToolCall('ui', {}, 'zh')).toBe('读取控件树');
    expect(describeToolCall('ui', {}, 'en')).toBe('Read control tree');
    expect(describeToolCall('tap', { node: 14 }, 'en')).toBe('Tap node #14');
    expect(describeToolCall('tap', { x: 10, y: 20, durationMs: 800 }, 'en')).toBe(
      'Long-press (10, 20)',
    );
    expect(describeToolCall('swipe', { fromX: 1, fromY: 2, toX: 3, toY: 4 }, 'en')).toBe(
      'Swipe (1, 2) → (3, 4)',
    );
    expect(describeToolCall('type', { text: 'hello' }, 'en')).toBe('Type “hello”');
    expect(describeToolCall('key', { key: 'back' }, 'en')).toBe('Key back');
    expect(describeToolCall('app', { action: 'launch', packageName: 'com.demo' }, 'en')).toBe(
      'Launch app com.demo',
    );
    expect(describeToolCall('adbShell', { command: 'ls' }, 'en')).toBe('Run adb shell: ls');

    const { adb } = createFakeAdb();
    const context: PhoneToolContext = {
      adb,
      serial: 'serial-1',
      locale: 'en',
      requestApproval: async () => false,
    };
    const tools = createPhoneTools({ getContext: () => context });
    await expect(
      findTool(tools, 'tap').execute('call-1', { x: 1, y: 2 }, undefined, undefined, dummyContext),
    ).rejects.toThrow(/The user rejected this action \(Tap \(1, 2\)\)/);
  });

  it('notifies onToolExecuted after a successful run, carrying the cached control tree', async () => {
    const xml = `<hierarchy><node text="签到" resource-id="com.demo:id/checkin" class="android.widget.Button" clickable="true" bounds="[100,500][980,700]" /></hierarchy>`;
    const { adb } = createFakeAdb({
      shell: async () => ({ exitCode: 0, stdout: xml, stderr: '' }),
    });
    const executed: ToolExecutionRecord[] = [];
    const context: PhoneToolContext = {
      adb,
      serial: 'serial-1',
      requestApproval: async () => true,
      onToolExecuted: (record) => {
        executed.push(record);
      },
    };
    const tools = createPhoneTools({ getContext: () => context });

    await findTool(tools, 'ui').execute('call-1', {}, undefined, undefined, dummyContext);
    expect(executed).toHaveLength(1);
    expect(executed[0]?.name).toBe('ui');

    await findTool(tools, 'tap').execute('call-2', { node: 0 }, undefined, undefined, dummyContext);
    expect(executed).toHaveLength(2);
    expect(executed[1]?.name).toBe('tap');
    expect(executed[1]?.nodes?.[0]?.text).toBe('签到');

    const deniedTools = createPhoneTools({
      getContext: () => ({ ...context, requestApproval: async () => false }),
    });
    await expect(
      findTool(deniedTools, 'tap').execute(
        'call-3',
        { x: 1, y: 2 },
        undefined,
        undefined,
        dummyContext,
      ),
    ).rejects.toThrow(/用户拒绝执行该操作/);
    expect(executed).toHaveLength(2);
  });

  it('runs adbShell commands and reports failures when no device is connected', async () => {
    const { adb, shell } = createFakeAdb({
      shell: async () => ({ exitCode: 0, stdout: 'Pixel 8\n', stderr: '' }),
    });
    const { deps } = createDeps(adb);
    const tools = createPhoneTools(deps);

    const result = await findTool(tools, 'adbShell').execute(
      'call-1',
      { command: 'getprop ro.product.model' },
      undefined,
      undefined,
      dummyContext,
    );
    expect((result.content[0] as { text: string }).text).toContain('Pixel 8');
    expect(shell).toHaveBeenCalledWith('serial-1', 'getprop ro.product.model');

    const noDeviceTools = createPhoneTools({
      getContext: () => {
        throw new Error('没有连接 Android 设备');
      },
    });
    await expect(
      findTool(noDeviceTools, 'ui').execute('call-2', {}, undefined, undefined, dummyContext),
    ).rejects.toThrow(/没有连接 Android 设备/);
  });
});

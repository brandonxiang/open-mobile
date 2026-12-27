// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import {
  AdbError,
  createAdbClient,
  escapeShellArg,
  parseAdbDevices,
  type AdbBinaryResult,
  type AdbRunner,
} from '../adb';

interface FakeRunner extends AdbRunner {
  calls: string[][];
}

function createFakeRunner(
  respond: (args: string[]) => AdbBinaryResult = () => ({
    exitCode: 0,
    stdout: Buffer.alloc(0),
    stderr: '',
  }),
): FakeRunner {
  const calls: string[][] = [];
  return {
    calls,
    async exec(args) {
      calls.push(args);
      return respond(args);
    },
  };
}

describe('parseAdbDevices', () => {
  it('parses authorized, unauthorized and offline devices', () => {
    const output = [
      'List of devices attached',
      'R58M12ABCDE            device product:beyond1 model:SM_G973N device:beyond1 transport_id:1',
      'emulator-5554          unauthorized transport_id:2',
      '192.168.1.9:5555       offline transport_id:3',
      '',
    ].join('\n');

    expect(parseAdbDevices(output)).toEqual([
      {
        serial: 'R58M12ABCDE',
        state: 'device',
        model: 'SM_G973N',
        product: 'beyond1',
        device: 'beyond1',
      },
      {
        serial: 'emulator-5554',
        state: 'unauthorized',
        model: undefined,
        product: undefined,
        device: undefined,
      },
      {
        serial: '192.168.1.9:5555',
        state: 'offline',
        model: undefined,
        product: undefined,
        device: undefined,
      },
    ]);
  });

  it('ignores daemon startup noise', () => {
    expect(
      parseAdbDevices('* daemon started successfully *\nList of devices attached\nabc device\n'),
    ).toEqual([
      { serial: 'abc', state: 'device', model: undefined, product: undefined, device: undefined },
    ]);
  });
});

describe('createAdbClient', () => {
  it('lists devices via `adb devices -l`', async () => {
    const runner = createFakeRunner(() => ({
      exitCode: 0,
      stdout: Buffer.from('List of devices attached\nabc device model:Pixel_8\n'),
      stderr: '',
    }));
    const adb = createAdbClient({ runner });

    const devices = await adb.listDevices();

    expect(runner.calls).toEqual([['devices', '-l']]);
    expect(devices).toEqual([
      { serial: 'abc', state: 'device', model: 'Pixel_8', product: undefined, device: undefined },
    ]);
  });

  it('runs shell commands against a specific serial', async () => {
    const runner = createFakeRunner(() => ({
      exitCode: 0,
      stdout: Buffer.from('ok\n'),
      stderr: '',
    }));
    const adb = createAdbClient({ runner });

    const result = await adb.shell('abc', 'getprop ro.product.model');

    expect(runner.calls).toEqual([['-s', 'abc', 'shell', 'getprop ro.product.model']]);
    expect(result).toEqual({ exitCode: 0, stdout: 'ok\n', stderr: '' });
  });

  it('escapes arguments for shellArgs', async () => {
    const runner = createFakeRunner();
    const adb = createAdbClient({ runner });

    await adb.shellArgs('abc', ['input', 'text', 'hello world', "it's"]);

    expect(runner.calls[0]).toEqual(['-s', 'abc', 'shell', "input text 'hello world' 'it'\\''s'"]);
  });

  it('returns raw bytes from exec-out', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const runner = createFakeRunner(() => ({ exitCode: 0, stdout: png, stderr: '' }));
    const adb = createAdbClient({ runner });

    const bytes = await adb.execOut('abc', 'screencap -p');

    expect(runner.calls).toEqual([['-s', 'abc', 'exec-out', 'screencap -p']]);
    expect(bytes.equals(png)).toBe(true);
  });

  it('parses the port returned by `adb forward tcp:0`', async () => {
    const runner = createFakeRunner(() => ({
      exitCode: 0,
      stdout: Buffer.from('41234\n'),
      stderr: '',
    }));
    const adb = createAdbClient({ runner });

    const port = await adb.forward('abc', 'localabstract:scrcpy');

    expect(runner.calls).toEqual([['-s', 'abc', 'forward', 'tcp:0', 'localabstract:scrcpy']]);
    expect(port).toBe(41234);
  });

  it('throws AdbError when adb fails', async () => {
    const runner = createFakeRunner(() => ({
      exitCode: 1,
      stdout: Buffer.alloc(0),
      stderr: 'error: no devices/emulators found',
    }));
    const adb = createAdbClient({ runner });

    await expect(adb.listDevices()).rejects.toBeInstanceOf(AdbError);
    await expect(adb.forward('abc', 'localabstract:scrcpy')).rejects.toThrow(/no devices/);
  });
});

describe('escapeShellArg', () => {
  it('keeps safe words untouched and quotes the rest', () => {
    expect(escapeShellArg('input')).toBe('input');
    expect(escapeShellArg('CLASSPATH=/data/local/tmp/scrcpy-server')).toBe(
      'CLASSPATH=/data/local/tmp/scrcpy-server',
    );
    expect(escapeShellArg('a b')).toBe("'a b'");
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_HOST, DEFAULT_PORT, parseCliArgs } from '../cli-args';

describe('cli args', () => {
  it('uses defaults', () => {
    expect(parseCliArgs([], {})).toEqual({
      command: 'serve',
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      open: true,
      help: false,
      version: false,
      distDir: undefined,
    });
  });

  it('reads commands', () => {
    expect(parseCliArgs(['doctor'], {}).command).toBe('doctor');
    expect(parseCliArgs(['update'], {}).command).toBe('update');
    expect(parseCliArgs(['help'], {}).command).toBe('help');
    expect(parseCliArgs(['serve', '--no-open'], {}).command).toBe('serve');
  });

  it('reads flags and env fallbacks', () => {
    expect(
      parseCliArgs(['--port', '5200', '--host=0.0.0.0', '--no-open', '--dist', './out'], {}),
    ).toEqual({
      command: 'serve',
      port: 5200,
      host: '0.0.0.0',
      open: false,
      help: false,
      version: false,
      distDir: './out',
    });

    expect(
      parseCliArgs(['-p', '4300'], { PORT: '4173', HOST: 'localhost', OPENMOB_NO_OPEN: '1' }),
    ).toMatchObject({ port: 4300, host: 'localhost', open: false });
  });

  it('supports help and version', () => {
    expect(parseCliArgs(['--help'], {})).toMatchObject({ help: true });
    expect(parseCliArgs(['-v'], {})).toMatchObject({ version: true });
  });

  it('reads replay target, serial and memories', () => {
    expect(parseCliArgs(['replay', 'mem-1'], {})).toMatchObject({
      command: 'replay',
      target: 'mem-1',
    });
    expect(parseCliArgs(['replay', 'mem-1', '--serial', 'serial-2'], {})).toMatchObject({
      serial: 'serial-2',
    });
    expect(parseCliArgs(['replay', 'mem-1', '--serial=serial-3'], {})).toMatchObject({
      serial: 'serial-3',
    });
    expect(parseCliArgs(['memories'], {}).command).toBe('memories');
    expect(() => parseCliArgs(['replay', 'mem-1', 'extra'], {})).toThrow('Unexpected argument');
  });

  it('rejects bad input', () => {
    expect(() => parseCliArgs(['--port', 'abc'], {})).toThrow('Invalid port');
    expect(() => parseCliArgs(['--port'], {})).toThrow('--port requires a value');
    expect(() => parseCliArgs(['--nope'], {})).toThrow('Unknown option');
    expect(() => parseCliArgs(['doctr'], {})).toThrow('Unknown command');
  });
});

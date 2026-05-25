import { describe, expect, it, vi } from 'vite-plus/test';
import type { AndroidCastSession } from './androidCast';
import { createPhoneControlSession, executePhoneToolCall } from './phoneControl';

function createTarget() {
  return {
    getBoundingClientRect: () => ({
      x: 10,
      y: 20,
      width: 200,
      height: 400,
    }),
  } as HTMLElement;
}

function createCastSession() {
  const injectPointerEvent = vi.fn<AndroidCastSession['injectPointerEvent']>().mockResolvedValue();
  const injectText = vi.fn<AndroidCastSession['injectText']>().mockResolvedValue();
  const injectKey = vi.fn<AndroidCastSession['injectKey']>().mockResolvedValue();
  const launchApp = vi.fn<AndroidCastSession['launchApp']>().mockResolvedValue('com.jiangdu.app');
  const focusApp = vi.fn<AndroidCastSession['focusApp']>().mockResolvedValue('com.jiangdu.app');
  const listApps = vi.fn<AndroidCastSession['listApps']>().mockResolvedValue(['com.example.cast']);

  return {
    session: {
      device: {
        serial: 'webusb-device',
        name: 'WebUSB Device',
      },
      injectPointerEvent,
      injectText,
      injectKey,
      launchApp,
      focusApp,
      listApps,
    } as unknown as AndroidCastSession,
    injectPointerEvent,
    injectText,
    injectKey,
    launchApp,
    focusApp,
    listApps,
  };
}

describe('phoneControl', () => {
  it('maps normalized tap coordinates into target client coordinates', async () => {
    const { session, injectPointerEvent } = createCastSession();
    const control = createPhoneControlSession({ castSession: session, target: createTarget() });

    const result = await control.execute({
      id: 'tap-1',
      name: 'tap',
      arguments: { x: 0.25, y: 0.75 },
    });

    expect(result).toEqual({
      ok: true,
      summary: 'Tapped at 25%, 75%',
    });
    expect(injectPointerEvent).toHaveBeenCalledTimes(2);
    expect(injectPointerEvent.mock.calls.map(([event]) => event.type)).toEqual([
      'pointerdown',
      'pointerup',
    ]);
    expect(injectPointerEvent.mock.calls[0][0]).toMatchObject({
      clientX: 60,
      clientY: 320,
      buttons: 1,
    });
  });

  it('executes swipe gestures with down, move, and up events', async () => {
    const { session, injectPointerEvent } = createCastSession();
    const control = createPhoneControlSession({
      castSession: session,
      target: createTarget(),
      sleep: () => Promise.resolve(),
    });

    const result = await control.execute({
      id: 'swipe-1',
      name: 'swipe',
      arguments: { fromX: 0.5, fromY: 0.8, toX: 0.5, toY: 0.2, durationMs: 300 },
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toBe('Swiped from 50%, 80% to 50%, 20%');
    expect(injectPointerEvent.mock.calls.map(([event]) => event.type)).toEqual([
      'pointerdown',
      'pointermove',
      'pointerup',
    ]);
  });

  it('executes text and key commands through the active cast session', async () => {
    const { session, injectText, injectKey } = createCastSession();

    const typeResult = await executePhoneToolCall(
      { id: 'type-1', name: 'typeText', arguments: { text: 'hello' } },
      { castSession: session, target: undefined },
    );
    const backResult = await executePhoneToolCall(
      { id: 'back-1', name: 'pressBack', arguments: {} },
      { castSession: session, target: undefined },
    );

    expect(typeResult).toEqual({
      ok: true,
      summary: 'Typed 5 characters',
    });
    expect(backResult).toEqual({
      ok: true,
      summary: 'Pressed back',
    });
    expect(injectText).toHaveBeenCalledWith('hello');
    expect(injectKey).toHaveBeenCalledWith('back');
  });

  it('executes app launch commands through the active cast session', async () => {
    const { session, launchApp } = createCastSession();

    const result = await executePhoneToolCall(
      { id: 'launch-1', name: 'launchApp', arguments: { appName: '疆度' } },
      { castSession: session, target: undefined },
    );

    expect(result).toEqual({
      ok: true,
      summary: 'Launched 疆度',
    });
    expect(launchApp).toHaveBeenCalledWith({ appName: '疆度' });
  });

  it('lists installed apps through the Electron adb bridge', async () => {
    const listApps = vi.fn().mockResolvedValue({
      ok: true,
      packages: ['com.example.alpha', 'com.example.beta'],
      deviceSerial: 'emulator-5554',
    });

    const result = await executePhoneToolCall(
      { id: 'apps-1', name: 'listApps', arguments: { includeSystemApps: false } },
      {
        castSession: undefined,
        target: undefined,
        adbBridge: { listApps },
      },
    );

    expect(result).toEqual({
      ok: true,
      summary: 'Found 2 apps (emulator-5554):\ncom.example.alpha\ncom.example.beta',
    });
    expect(listApps).toHaveBeenCalledWith({ includeSystemApps: false });
  });

  it('prefers the active @yume-chan adb cast session when listing apps', async () => {
    const { session, listApps } = createCastSession();
    const bridgeListApps = vi.fn();

    const result = await executePhoneToolCall(
      { id: 'apps-1', name: 'listApps', arguments: { includeSystemApps: true } },
      {
        castSession: session,
        target: undefined,
        adbBridge: { listApps: bridgeListApps },
      },
    );

    expect(result).toEqual({
      ok: true,
      summary: 'Found 1 apps (webusb-device):\ncom.example.cast',
    });
    expect(listApps).toHaveBeenCalledWith({ includeSystemApps: true });
    expect(bridgeListApps).not.toHaveBeenCalled();
  });

  it('returns typed results for wait and disconnected commands', async () => {
    const waitResult = await executePhoneToolCall(
      { id: 'wait-1', name: 'wait', arguments: { durationMs: 5 } },
      { castSession: undefined, target: undefined, sleep: () => Promise.resolve() },
    );
    const typeResult = await executePhoneToolCall(
      { id: 'type-1', name: 'typeText', arguments: { text: 'hello' } },
      { castSession: undefined, target: undefined },
    );
    const backResult = await executePhoneToolCall(
      { id: 'back-1', name: 'pressBack', arguments: {} },
      { castSession: undefined, target: undefined },
    );

    expect(waitResult).toEqual({
      ok: true,
      summary: 'Waited 5ms',
    });
    expect(typeResult).toEqual({
      ok: false,
      summary: 'Phone is not connected',
      error: 'Connect an Android device before running typeText.',
    });
    expect(backResult).toEqual({
      ok: false,
      summary: 'Phone is not connected',
      error: 'Connect an Android device before running back.',
    });
  });

  it('returns a structured failure when pointer commands run without a connected phone', async () => {
    const result = await executePhoneToolCall(
      { id: 'tap-1', name: 'tap', arguments: { x: 0.5, y: 0.5 } },
      { castSession: undefined, target: createTarget() },
    );

    expect(result).toEqual({
      ok: false,
      summary: 'Phone is not connected',
      error: 'Connect an Android device before running tap.',
    });
  });
});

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

  return {
    session: {
      injectPointerEvent,
    } as unknown as AndroidCastSession,
    injectPointerEvent,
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

  it('returns typed results for wait and unsupported commands', async () => {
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
      summary: 'typeText is not available yet',
      error: 'Text entry is not implemented for the active phone control channel.',
    });
    expect(backResult).toEqual({
      ok: false,
      summary: 'pressBack is not available yet',
      error: 'Back navigation is not implemented for the active phone control channel.',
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

import { describe, expect, it, vi } from 'vite-plus/test';
import { captureAgentObservation } from '../observations';

function createCanvas(toDataURL: () => string): HTMLCanvasElement {
  return {
    toDataURL,
  } as HTMLCanvasElement;
}

describe('agent observations', () => {
  it('captures connected phone metadata and screenshot data', () => {
    const observation = captureAgentObservation({
      connected: true,
      canvas: createCanvas(() => 'data:image/png;base64,screen'),
      deviceInfo: {
        serial: 'device-1',
        name: 'Pixel',
        manufacturer: 'Google',
        model: 'Pixel 8',
        androidVersion: '15',
      },
      videoSize: { width: 1080, height: 2400 },
      recentLogs: ['streaming'],
      now: () => new Date('2026-05-17T10:00:00.000Z'),
    });

    expect(observation).toEqual({
      connected: true,
      capturedAt: '2026-05-17T10:00:00.000Z',
      deviceLabel: 'Google Pixel 8',
      recentLogs: ['streaming'],
      screenshotDataUrl: 'data:image/png;base64,screen',
      videoSize: { width: 1080, height: 2400 },
    });
  });

  it('does not attempt screenshot capture when disconnected', () => {
    const toDataURL = vi.fn(() => 'data:image/png;base64,screen');

    const observation = captureAgentObservation({
      connected: false,
      canvas: createCanvas(toDataURL),
      recentLogs: ['idle'],
      now: () => new Date('2026-05-17T10:00:00.000Z'),
    });

    expect(toDataURL).not.toHaveBeenCalled();
    expect(observation).toEqual({
      connected: false,
      capturedAt: '2026-05-17T10:00:00.000Z',
      recentLogs: ['idle'],
    });
  });

  it('gracefully omits screenshots when canvas capture fails', () => {
    const observation = captureAgentObservation({
      connected: true,
      canvas: createCanvas(() => {
        throw new DOMException('blocked', 'SecurityError');
      }),
      recentLogs: [],
      now: () => new Date('2026-05-17T10:00:00.000Z'),
    });

    expect(observation).toEqual({
      connected: true,
      capturedAt: '2026-05-17T10:00:00.000Z',
      recentLogs: [],
    });
  });
});

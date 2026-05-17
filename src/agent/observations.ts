import type { AgentObservation } from './types';
import type { AndroidCastDeviceInfo, AndroidCastVideoSize } from '@/services/androidCast';

export interface CaptureAgentObservationOptions {
  connected: boolean;
  canvas?: HTMLCanvasElement | null;
  deviceInfo?: AndroidCastDeviceInfo;
  videoSize?: AndroidCastVideoSize;
  recentLogs: string[];
  now?: () => Date;
}

export function captureAgentObservation({
  connected,
  canvas,
  deviceInfo,
  videoSize,
  recentLogs,
  now = () => new Date(),
}: CaptureAgentObservationOptions): AgentObservation {
  const observation: AgentObservation = {
    connected,
    capturedAt: now().toISOString(),
    recentLogs: recentLogs.slice(0, 4),
  };

  const deviceLabel = formatDeviceLabel(deviceInfo);
  if (deviceLabel) {
    observation.deviceLabel = deviceLabel;
  }

  if (videoSize) {
    observation.videoSize = videoSize;
  }

  if (connected && canvas) {
    const screenshotDataUrl = tryCaptureCanvas(canvas);
    if (screenshotDataUrl) {
      observation.screenshotDataUrl = screenshotDataUrl;
    }
  }

  return observation;
}

function formatDeviceLabel(deviceInfo: AndroidCastDeviceInfo | undefined) {
  if (!deviceInfo) return undefined;

  return (
    [deviceInfo.manufacturer, deviceInfo.model].filter(Boolean).join(' ') ||
    deviceInfo.name ||
    deviceInfo.serial
  );
}

function tryCaptureCanvas(canvas: HTMLCanvasElement) {
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

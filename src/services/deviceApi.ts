import { getLocale, translate } from '@/i18n';

export interface DeviceListEntry {
  serial: string;
  state: 'device' | 'unauthorized' | 'offline' | 'unknown';
  model?: string;
  product?: string;
  name: string;
}

export interface DeviceStreamMetadata {
  sessionId: string;
  serial: string;
  codec: number;
  width: number;
  height: number;
  deviceName?: string;
}

export interface DeviceShellResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface DeviceStreamHandlers {
  onVideo: (chunk: Uint8Array) => void;
  onLog?: (line: string) => void;
  onPhase?: (phase: string, detail?: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

const FRAME = {
  metadata: 1,
  video: 2,
  log: 3,
  error: 4,
  phase: 5,
} as const;

const DEVICE_API = '/api/device';

function localeHeaders(): Record<string, string> {
  return { 'x-openmob-locale': getLocale() };
}
function serviceUnavailable() {
  return translate('deviceApi.serviceUnavailable');
}

export async function listDevices(): Promise<DeviceListEntry[]> {
  let response: Response;
  try {
    response = await fetch(`${DEVICE_API}/devices`, { headers: localeHeaders() });
  } catch {
    throw new Error(serviceUnavailable());
  }
  const payload = (await response.json().catch(() => undefined)) as
    | { ok?: boolean; devices?: DeviceListEntry[]; error?: string }
    | undefined;
  if (!response.ok || !payload?.ok) {
    throw new Error(
      payload?.error || translate('deviceApi.listFailed', { status: response.status }),
    );
  }
  return payload.devices ?? [];
}

export async function shell(serial: string, args: string[]): Promise<DeviceShellResult> {
  const response = await fetch(`${DEVICE_API}/shell`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...localeHeaders() },
    body: JSON.stringify({ serial, args }),
  });
  const payload = (await response.json().catch(() => undefined)) as
    | ({ ok?: boolean; error?: string } & Partial<DeviceShellResult>)
    | undefined;
  if (!response.ok || !payload?.ok) {
    throw new Error(
      payload?.error || translate('deviceApi.shellFailed', { status: response.status }),
    );
  }
  return {
    exitCode: payload.exitCode ?? 0,
    stdout: payload.stdout ?? '',
    stderr: payload.stderr ?? '',
  };
}

export async function sendControlMessages(sessionId: string, messages: string[]) {
  const response = await fetch(`${DEVICE_API}/control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...localeHeaders() },
    body: JSON.stringify({ sessionId, messages }),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => undefined)) as
      | { error?: string }
      | undefined;
    throw new Error(
      payload?.error || translate('deviceApi.controlFailed', { status: response.status }),
    );
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * Opens the server-forwarded scrcpy stream. Resolves once the video metadata frame arrived; the
 * remaining frames are dispatched to the handlers until the stream ends or is aborted.
 */
export async function openDeviceStream(
  serial: string,
  handlers: DeviceStreamHandlers,
  signal: AbortSignal,
): Promise<DeviceStreamMetadata> {
  let response: Response;
  try {
    response = await fetch(`${DEVICE_API}/stream?serial=${encodeURIComponent(serial)}`, {
      signal,
      headers: localeHeaders(),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(serviceUnavailable());
  }
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      detail
        ? translate('deviceApi.streamStartFailed', { detail: detail.slice(0, 200) })
        : serviceUnavailable(),
    );
  }
  const body = response.body;

  let resolveMetadata: (metadata: DeviceStreamMetadata) => void;
  let rejectMetadata: (error: Error) => void;
  const metadataPromise = new Promise<DeviceStreamMetadata>((resolve, reject) => {
    resolveMetadata = resolve;
    rejectMetadata = reject;
  });
  let metadataSettled = false;

  const pump = async () => {
    const reader = body.getReader();
    let buffer: Uint8Array = new Uint8Array(0);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer = concatBytes(buffer, value);
        while (buffer.length >= 5) {
          const type = buffer[0];
          const length = readUInt32BE(buffer, 1);
          if (buffer.length < 5 + length) break;
          const payload = buffer.subarray(5, 5 + length);
          buffer = buffer.subarray(5 + length);
          handleFrame(type, payload);
        }
      }
      if (!metadataSettled) {
        metadataSettled = true;
        rejectMetadata(new Error(translate('deviceApi.streamEndedEarly')));
      }
      handlers.onEnd?.();
    } catch (error) {
      if (signal.aborted) {
        if (!metadataSettled) {
          metadataSettled = true;
          rejectMetadata(
            error instanceof Error ? error : new Error(translate('deviceApi.streamCancelled')),
          );
        }
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (!metadataSettled) {
        metadataSettled = true;
        rejectMetadata(new Error(message));
      }
      handlers.onError?.(message);
    }
  };

  const handleFrame = (type: number, payload: Uint8Array) => {
    if (type === FRAME.metadata) {
      const metadata = JSON.parse(new TextDecoder().decode(payload)) as DeviceStreamMetadata;
      metadataSettled = true;
      resolveMetadata(metadata);
      return;
    }
    if (type === FRAME.video) {
      handlers.onVideo(new Uint8Array(payload));
      return;
    }
    if (type === FRAME.log) {
      const { line } = JSON.parse(new TextDecoder().decode(payload)) as { line: string };
      handlers.onLog?.(line);
      return;
    }
    if (type === FRAME.phase) {
      const { phase, detail } = JSON.parse(new TextDecoder().decode(payload)) as {
        phase: string;
        detail?: string;
      };
      handlers.onPhase?.(phase, detail);
      return;
    }
    if (type === FRAME.error) {
      const { error } = JSON.parse(new TextDecoder().decode(payload)) as { error: string };
      if (!metadataSettled) {
        metadataSettled = true;
        rejectMetadata(new Error(error));
      }
      handlers.onError?.(error);
    }
  };

  void pump();
  return metadataPromise;
}

function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  if (left.length === 0) return right;
  const merged = new Uint8Array(left.length + right.length);
  merged.set(left, 0);
  merged.set(right, left.length);
  return merged;
}

function readUInt32BE(bytes: Uint8Array, offset: number) {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

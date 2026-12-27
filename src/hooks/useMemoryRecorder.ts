import { useCallback, useRef, useState } from 'react';
import {
  anchorFromPoint,
  describeAction,
  type MemoryAction,
  type MemoryPoint,
  type MemoryStepInput,
  type ScreenSize,
} from '../../server/memory/memory-model';
import {
  appendMemorySteps,
  createMemory as createMemoryApi,
  deleteMemory as deleteMemoryApi,
  fetchDeviceUi,
  getMemory as getMemoryApi,
  lockMemoryRecording,
  replaceMemorySteps as replaceMemoryStepsApi,
  unlockMemoryRecording,
  type DeviceUiSnapshot,
} from '@/services/memoryApi';
import { cleanRecordedSteps } from '../../server/memory/recording-cleanup';
import { getLocale, translate } from '@/i18n';

export type RecordedPointerType = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

export interface RecordedPointerEvent {
  type: RecordedPointerType;
  /** Pointer position in cast video pixels. */
  point: MemoryPoint;
  timeStamp: number;
}

export interface RecorderSavedSummary {
  id: string;
  name: string;
  stepCount: number;
}

export interface RecorderStatus {
  active: boolean;
  busy: boolean;
  stepCount: number;
  startedAt?: number;
  memoryId?: string;
  memoryName?: string;
  lastSaved?: RecorderSavedSummary;
}

export interface UseMemoryRecorderOptions {
  getSerial: () => string | undefined;
  getVideoSize: () => ScreenSize | undefined;
  onError?: (message: string) => void;
}

/** Pointer travel (in video px) below which a gesture counts as a tap, not a swipe. */
const TAP_MOVE_THRESHOLD_PX = 12;
const LONG_PRESS_MS = 500;
const MIN_SWIPE_MS = 50;

const IDLE_STATUS: RecorderStatus = { active: false, busy: false, stepCount: 0 };

function defaultMemoryName(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return translate('recorder.defaultName', {
    time: `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
  });
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function devicePoint(point: MemoryPoint, videoSize: ScreenSize, screen: ScreenSize): MemoryPoint {
  return {
    x: Math.round((point.x * screen.width) / Math.max(1, videoSize.width)),
    y: Math.round((point.y * screen.height) / Math.max(1, videoSize.height)),
  };
}

interface GestureState {
  startPoint: MemoryPoint;
  startTime: number;
  lastPoint: MemoryPoint;
}

/**
 * Records manual operations on the phone mirror as a `manual` memory.
 * Every gesture starts a control-tree snapshot *before* the action lands, so the captured
 * anchor describes the screen the user actually tapped.
 */
export function useMemoryRecorder(options: UseMemoryRecorderOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [status, setStatus] = useState<RecorderStatus>(IDLE_STATUS);
  const activeRef = useRef(false);
  const memoryIdRef = useRef<string | undefined>(undefined);
  const memoryNameRef = useRef<string | undefined>(undefined);
  const serialRef = useRef<string | undefined>(undefined);
  const screenRef = useRef<ScreenSize | undefined>(undefined);
  const stepCountRef = useRef(0);
  const gestureRef = useRef<GestureState | undefined>(undefined);
  const pendingUiRef = useRef<Promise<DeviceUiSnapshot | undefined> | undefined>(undefined);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const reportError = useCallback((error: unknown) => {
    optionsRef.current.onError?.(errorMessage(error));
  }, []);

  const appendStep = useCallback(
    (memoryId: string, step: MemoryStepInput) => {
      queueRef.current = queueRef.current
        .then(async () => {
          await appendMemorySteps(memoryId, 'manual', [step]);
          stepCountRef.current += 1;
          setStatus((current) =>
            current.active ? { ...current, stepCount: stepCountRef.current } : current,
          );
        })
        .catch(reportError);
    },
    [reportError],
  );

  const finalizeGestureStep = useCallback(
    async (
      memoryId: string,
      action: MemoryAction,
      point: MemoryPoint,
      pendingUi: Promise<DeviceUiSnapshot | undefined> | undefined,
    ) => {
      const snapshot = pendingUi ? await pendingUi : undefined;
      const screen = screenRef.current;
      const anchor =
        snapshot && screen ? anchorFromPoint(snapshot.nodes, point, screen) : undefined;
      const step: MemoryStepInput = {
        action,
        point,
        title: describeAction(action, anchor, getLocale()),
      };
      if (anchor) step.anchor = anchor;
      appendStep(memoryId, step);
    },
    [appendStep],
  );

  const start = useCallback(async () => {
    if (activeRef.current) return;
    const serial = optionsRef.current.getSerial();
    if (!serial) {
      reportError(translate('recorder.needDevice'));
      return;
    }
    setStatus((current) => ({ ...current, busy: true, lastSaved: undefined }));
    try {
      const snapshot = await fetchDeviceUi(serial);
      const screen = snapshot.screen ?? optionsRef.current.getVideoSize();
      if (!screen) {
        throw new Error(translate('recorder.noScreen'));
      }
      const memory = await createMemoryApi({
        name: defaultMemoryName(),
        source: 'manual',
        packageName: snapshot.packageName,
        screen,
        device: { serial },
      });
      try {
        await lockMemoryRecording(memory.id, serial);
      } catch (error) {
        // The device is busy (e.g. an agent run is using it): drop the empty memory again.
        await deleteMemoryApi(memory.id).catch(() => undefined);
        throw error;
      }
      memoryIdRef.current = memory.id;
      memoryNameRef.current = memory.name;
      serialRef.current = serial;
      screenRef.current = screen;
      stepCountRef.current = 0;
      gestureRef.current = undefined;
      pendingUiRef.current = undefined;
      queueRef.current = Promise.resolve();
      activeRef.current = true;
      setStatus({
        active: true,
        busy: false,
        stepCount: 0,
        startedAt: Date.now(),
        memoryId: memory.id,
        memoryName: memory.name,
      });
    } catch (error) {
      activeRef.current = false;
      setStatus(IDLE_STATUS);
      reportError(error);
    }
  }, [reportError]);

  const stop = useCallback(async () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    gestureRef.current = undefined;
    pendingUiRef.current = undefined;
    const memoryId = memoryIdRef.current;
    const memoryName = memoryNameRef.current ?? '';
    memoryIdRef.current = undefined;
    memoryNameRef.current = undefined;
    await queueRef.current;
    let stepCount = stepCountRef.current;
    if (memoryId) {
      try {
        const memory = await getMemoryApi(memoryId);
        const cleaned = cleanRecordedSteps(memory.steps);
        if (cleaned.length !== memory.steps.length) {
          await replaceMemoryStepsApi(memoryId, cleaned);
        }
        stepCount = cleaned.length;
      } catch (error) {
        reportError(error);
      }
    }
    stepCountRef.current = 0;
    const lockedSerial = serialRef.current;
    serialRef.current = undefined;
    if (memoryId && lockedSerial) {
      await unlockMemoryRecording(memoryId, lockedSerial).catch(reportError);
    }
    setStatus({
      active: false,
      busy: false,
      stepCount: 0,
      lastSaved: memoryId ? { id: memoryId, name: memoryName, stepCount } : undefined,
    });
  }, [reportError]);

  const discard = useCallback(async () => {
    const memoryId = memoryIdRef.current;
    activeRef.current = false;
    memoryIdRef.current = undefined;
    memoryNameRef.current = undefined;
    gestureRef.current = undefined;
    pendingUiRef.current = undefined;
    await queueRef.current;
    stepCountRef.current = 0;
    const lockedSerial = serialRef.current;
    serialRef.current = undefined;
    try {
      if (memoryId && lockedSerial) {
        await unlockMemoryRecording(memoryId, lockedSerial).catch(() => undefined);
      }
      if (memoryId) await deleteMemoryApi(memoryId);
    } catch (error) {
      reportError(error);
    }
    setStatus(IDLE_STATUS);
  }, [reportError]);

  const recordPointer = useCallback(
    (event: RecordedPointerEvent) => {
      if (!activeRef.current) return;
      const serial = optionsRef.current.getSerial();
      if (!serial) return;

      if (event.type === 'pointerdown') {
        // Capture the control tree before the touch lands on the device.
        pendingUiRef.current = fetchDeviceUi(serial).catch(() => undefined);
        gestureRef.current = {
          startPoint: event.point,
          startTime: event.timeStamp,
          lastPoint: event.point,
        };
        return;
      }

      const gesture = gestureRef.current;
      if (!gesture) return;

      if (event.type === 'pointermove') {
        gesture.lastPoint = event.point;
        return;
      }

      gestureRef.current = undefined;
      const pendingUi = pendingUiRef.current;
      pendingUiRef.current = undefined;
      if (event.type === 'pointercancel') return;

      const memoryId = memoryIdRef.current;
      const screen = screenRef.current;
      const videoSize = optionsRef.current.getVideoSize();
      if (!memoryId || !screen || !videoSize) return;

      const startDevice = devicePoint(gesture.startPoint, videoSize, screen);
      const endDevice = devicePoint(event.point, videoSize, screen);
      const durationMs = Math.max(0, Math.round(event.timeStamp - gesture.startTime));
      const travel = Math.hypot(
        gesture.lastPoint.x - gesture.startPoint.x,
        gesture.lastPoint.y - gesture.startPoint.y,
      );

      const action: MemoryAction =
        travel <= TAP_MOVE_THRESHOLD_PX
          ? durationMs >= LONG_PRESS_MS
            ? { tool: 'tap', x: startDevice.x, y: startDevice.y, durationMs }
            : { tool: 'tap', x: startDevice.x, y: startDevice.y }
          : {
              tool: 'swipe',
              fromX: startDevice.x,
              fromY: startDevice.y,
              toX: endDevice.x,
              toY: endDevice.y,
              durationMs: Math.max(MIN_SWIPE_MS, durationMs),
            };
      void finalizeGestureStep(memoryId, action, startDevice, pendingUi);
    },
    [finalizeGestureStep],
  );

  const recordKey = useCallback(
    (key: string) => {
      if (!activeRef.current) return;
      const memoryId = memoryIdRef.current;
      if (!memoryId) return;
      const action: MemoryAction = { tool: 'key', key };
      appendStep(memoryId, { action, title: describeAction(action, undefined, getLocale()) });
    },
    [appendStep],
  );

  const recordText = useCallback(
    (text: string) => {
      if (!activeRef.current || text.length === 0) return;
      const memoryId = memoryIdRef.current;
      if (!memoryId) return;
      const action: MemoryAction = { tool: 'type', text };
      appendStep(memoryId, { action, title: describeAction(action, undefined, getLocale()) });
    },
    [appendStep],
  );

  return { status, start, stop, discard, recordPointer, recordKey, recordText };
}

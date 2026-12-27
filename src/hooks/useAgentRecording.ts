import { useCallback, useEffect, useRef, useState } from 'react';
import {
  discardAgentRecording,
  getAgentRecording,
  startAgentRecording,
  stopAgentRecording,
  type AgentRecordingState,
} from '@/services/memoryApi';

export interface AgentRecorderStatus {
  active: boolean;
  busy: boolean;
  stepCount: number;
  memoryId?: string;
  memoryName?: string;
  lastSaved?: { id: string; name: string; stepCount: number };
}

export interface UseAgentRecordingOptions {
  onError?: (message: string) => void;
}

const IDLE_STATUS: AgentRecorderStatus = { active: false, busy: false, stepCount: 0 };
const POLL_INTERVAL_MS = 1000;

function toStatus(state: AgentRecordingState): AgentRecorderStatus {
  const status: AgentRecorderStatus = {
    active: state.active,
    busy: false,
    stepCount: state.stepCount,
  };
  if (state.memoryId) status.memoryId = state.memoryId;
  if (state.memoryName) status.memoryName = state.memoryName;
  if (state.lastSaved) status.lastSaved = state.lastSaved;
  return status;
}

/**
 * Tracks the active agent recording of a conversation. Recording is bound to a single run and
 * ends automatically when that run completes, so the status is polled while active.
 */
export function useAgentRecording(conversationId: string, options: UseAgentRecordingOptions = {}) {
  const [status, setStatus] = useState<AgentRecorderStatus>(IDLE_STATUS);
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;

  useEffect(() => {
    setStatus(IDLE_STATUS);
    let cancelled = false;
    void getAgentRecording(conversationId)
      .then((state) => {
        if (!cancelled) setStatus(toStatus(state));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  const refresh = useCallback(async (targetId: string) => {
    try {
      const state = await getAgentRecording(targetId);
      if (conversationRef.current !== targetId) return;
      setStatus(toStatus(state));
    } catch {
      // Polling errors are transient; the next tick retries.
    }
  }, []);

  const active = status.active;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      void refresh(conversationRef.current);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const run = useCallback(async (action: (id: string) => Promise<AgentRecordingState>) => {
    const targetId = conversationRef.current;
    setStatus((current) => ({ ...current, busy: true }));
    try {
      const state = await action(targetId);
      if (conversationRef.current === targetId) setStatus(toStatus(state));
    } catch (error) {
      if (conversationRef.current === targetId) {
        setStatus((current) => ({ ...current, busy: false }));
      }
      onErrorRef.current?.(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const start = useCallback(() => run(startAgentRecording), [run]);
  const stop = useCallback(() => run(stopAgentRecording), [run]);
  const discard = useCallback(() => run(discardAgentRecording), [run]);

  return { status, start, stop, discard };
}

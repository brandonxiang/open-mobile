import { useCallback, useRef, useState } from 'react';
import { applyAgentEvent, createAgentRun } from '@/agent/runtime';
import type { AgentProvider } from '@/agent/runtime';
import type { AgentApprovalRequest, AgentChatMessage, AgentRunStatus } from '@/agent/types';

export interface UseAgentRunOptions {
  provider: AgentProvider;
  conversationId?: string;
  deviceSerial?: string;
}

export function useAgentRun({ provider, conversationId, deviceSerial }: UseAgentRunOptions) {
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [status, setStatus] = useState<AgentRunStatus>('idle');
  const [pendingApproval, setPendingApproval] = useState<AgentApprovalRequest | undefined>();
  const activeRunRef = useRef<ReturnType<typeof createAgentRun> | undefined>(undefined);

  const reset = useCallback(() => {
    activeRunRef.current?.cancel();
    activeRunRef.current = undefined;
    setMessages([]);
    setStatus('idle');
    setPendingApproval(undefined);
  }, []);

  const submit = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;

      activeRunRef.current?.cancel();

      const userMessage: AgentChatMessage = {
        id: `user-${crypto.randomUUID()}`,
        role: 'user',
        kind: 'user',
        content: trimmed,
      };
      const run = createAgentRun({
        userMessage: trimmed,
        provider,
        conversationId,
        deviceSerial,
      });
      activeRunRef.current = run;
      setPendingApproval(undefined);
      setMessages((current) => [...current, userMessage]);

      for await (const event of run.events) {
        if (event.type === 'status') {
          setStatus(event.status);
          continue;
        }
        if (event.type === 'approval-request') {
          setPendingApproval(event.request);
          setStatus('waiting-for-approval');
          continue;
        }
        if (event.type === 'tool-start') {
          setStatus('executing-tool');
        }
        if (event.type === 'tool-end') {
          setPendingApproval((current) =>
            current && current.toolCallId === event.toolCallId ? undefined : current,
          );
        }
        setMessages((current) => applyAgentEvent(current, event));
      }
    },
    [conversationId, deviceSerial, provider],
  );

  const cancel = useCallback(() => {
    activeRunRef.current?.cancel();
  }, []);

  const respondApproval = useCallback(
    async (approved: boolean) => {
      const request = pendingApproval;
      if (!request) return;
      setPendingApproval(undefined);
      setStatus('thinking');
      await provider.respondApproval?.(conversationId ?? 'default', request.requestId, approved);
    },
    [conversationId, pendingApproval, provider],
  );

  return {
    messages,
    status,
    submit,
    cancel,
    reset,
    pendingApproval,
    respondApproval,
  };
}

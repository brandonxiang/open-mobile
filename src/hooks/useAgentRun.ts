import { useCallback, useRef, useState } from 'react';
import type { AgentMessage, AgentRunStatus, AgentToolResult } from '@/agent/types';
import type { AgentObservation } from '@/agent/types';
import type { PhoneToolCall } from '@/agent/tools';
import { createAgentRun } from '@/agent/runtime';
import type { AgentProvider } from '@/agent/runtime';

export interface UseAgentRunOptions {
  provider: AgentProvider;
  executeTool: (toolCall: PhoneToolCall) => Promise<AgentToolResult>;
  getObservation?: () => Promise<AgentObservation | undefined> | AgentObservation | undefined;
}

export function useAgentRun({ provider, executeTool, getObservation }: UseAgentRunOptions) {
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [status, setStatus] = useState<AgentRunStatus>('idle');
  const [thinking, setThinking] = useState<string | null>(null);
  const activeRunRef = useRef<ReturnType<typeof createAgentRun> | undefined>(undefined);

  const reset = useCallback(() => {
    activeRunRef.current?.cancel();
    activeRunRef.current = undefined;
    setMessages([]);
    setStatus('idle');
    setThinking(null);
  }, []);

  const submit = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;

      activeRunRef.current?.cancel();
      setThinking(null);

      const userMessage: AgentMessage = {
        id: `user-${crypto.randomUUID()}`,
        role: 'user',
        kind: 'text',
        content: trimmed,
      };
      const run = createAgentRun({
        userMessage: trimmed,
        provider,
        executeTool,
        getObservation,
      });
      activeRunRef.current = run;
      setMessages((current) => [...current, userMessage]);

      for await (const event of run.events) {
        if (event.type === 'status') {
          setStatus(event.status);
          if (event.status !== 'thinking' && event.status !== 'executing-tool') {
            setThinking(null);
          }
          continue;
        }

        if (event.type === 'thinking') {
          setThinking(event.message.content);
          setMessages((current) => [...current, event.message]);
          continue;
        }

        setMessages((current) => [...current, event.message]);
      }
    },
    [executeTool, getObservation, provider],
  );

  const cancel = useCallback(() => {
    activeRunRef.current?.cancel();
  }, []);

  return {
    messages,
    status,
    thinking,
    submit,
    cancel,
    reset,
  };
}

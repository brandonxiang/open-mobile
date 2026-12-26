import { describe, expect, it, vi } from 'vite-plus/test';
import type { AgentProviderContext, AgentProviderEvent } from '../../runtime';
import type { AgentProviderConfig } from '../config';
import { createPiAgentProvider, fetchConversationHistory } from '../pi';

const config: AgentProviderConfig = {
  kind: 'pi',
  model: 'openai/gpt-4.1-mini',
  approval: 'auto-safe',
};

function sseResponse(events: unknown[]) {
  const encoder = new TextEncoder();
  const payload = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });

  return { ok: true, status: 200, body: stream } as unknown as Response;
}

function jsonResponse(payload: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

async function collect(
  provider: ReturnType<typeof createPiAgentProvider>,
  context: Partial<AgentProviderContext>,
) {
  const events: AgentProviderEvent[] = [];

  for await (const event of provider.run({
    userMessage: '打开设置',
    signal: new AbortController().signal,
    conversationId: 'conv-1',
    deviceSerial: 'serial-1',
    ...context,
  })) {
    events.push(event);
  }

  return events;
}

describe('pi agent provider', () => {
  it('streams thinking, text, tool steps and approval requests from the server', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      sseResponse([
        { type: 'run-start', runId: 'run-1' },
        { type: 'thinking-delta', content: '先读取控件树。' },
        { type: 'tool-start', toolCall: { id: 'call-1', name: 'ui', arguments: {} } },
        {
          type: 'approval-request',
          requestId: 'approval-1',
          toolCallId: 'call-2',
          tool: { name: 'adbShell', arguments: { command: 'input keyevent 3' } },
          risk: 'high',
          summary: '执行 adb shell：input keyevent 3',
        },
        { type: 'tool-end', toolCallId: 'call-1', ok: true, summary: '控件树 3 个节点' },
        { type: 'text-delta', content: '已打开设置。' },
        { type: 'done' },
      ]),
    );

    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);
    const events = await collect(provider, {});

    expect(events).toEqual([
      { type: 'thinking-delta', content: '先读取控件树。' },
      { type: 'tool-start', toolCall: { id: 'call-1', name: 'ui', arguments: {} } },
      {
        type: 'approval-request',
        request: {
          requestId: 'approval-1',
          toolCallId: 'call-2',
          tool: { name: 'adbShell', arguments: { command: 'input keyevent 3' } },
          risk: 'high',
          summary: '执行 adb shell：input keyevent 3',
        },
      },
      { type: 'tool-end', toolCallId: 'call-1', ok: true, summary: '控件树 3 个节点' },
      { type: 'text-delta', content: '已打开设置。' },
    ]);

    const [runUrl, runRequest] = fetchImpl.mock.calls[0];
    expect(runUrl).toBe('/api/agent/run');
    expect(JSON.parse(runRequest.body as string)).toMatchObject({
      conversationId: 'conv-1',
      userMessage: '打开设置',
      deviceSerial: 'serial-1',
      config: { model: 'openai/gpt-4.1-mini', approval: 'auto-safe' },
    });
  });

  it('maps server errors to a provider error event', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(sseResponse([{ type: 'error', error: '模型不可用' }]));
    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {});

    expect(events).toEqual([{ type: 'error', error: '模型不可用' }]);
  });

  it('posts approval decisions to the server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    await provider.respondApproval?.('conv-1', 'approval-1', true);

    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/agent/approval');
    expect(JSON.parse(request.body as string)).toEqual({
      conversationId: 'conv-1',
      requestId: 'approval-1',
      approved: true,
    });
  });

  it('loads persisted conversation history from the server', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        messages: [
          { id: 'history-user-1', role: 'user', kind: 'user', content: '打开设置' },
          {
            id: 'history-assistant-2',
            role: 'assistant',
            kind: 'assistant',
            thinking: '先看界面',
            text: '已打开。',
            tools: [],
          },
        ],
      }),
    );

    const history = await fetchConversationHistory('conv-1', fetchImpl as unknown as typeof fetch);

    expect(fetchImpl.mock.calls[0][0]).toBe('/api/agent/history?conversationId=conv-1');
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ role: 'user', content: '打开设置' });
    expect(history[1]).toMatchObject({ role: 'assistant', text: '已打开。' });
  });

  it('returns an empty history when the endpoint fails', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'));
    const history = await fetchConversationHistory('conv-1', fetchImpl as unknown as typeof fetch);
    expect(history).toEqual([]);
  });

  it('reports a friendly message when the local service is unavailable', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'));
    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {});

    expect(events[0]).toMatchObject({ type: 'text-delta' });
    expect((events[0] as { content: string }).content).toContain('/api/agent/run');
  });
});

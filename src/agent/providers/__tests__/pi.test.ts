import { describe, expect, it, vi } from 'vite-plus/test';
import type { AgentProviderContext, AgentProviderEvent } from '../../runtime';
import type { AgentProviderConfig } from '../config';
import { createPiAgentProvider } from '../pi';

const config: AgentProviderConfig = {
  kind: 'pi',
  model: 'openai/gpt-4.1-mini',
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
    userMessage: '点击登录按钮',
    signal: new AbortController().signal,
    conversationId: 'conv-1',
    executeTool: async () => ({ ok: true, summary: 'Tapped' }),
    ...context,
  })) {
    events.push(event);
  }

  return events;
}

describe('pi agent provider', () => {
  it('streams text, runs browser tool calls and posts the result back', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        sseResponse([
          { type: 'run-start', runId: 'run-1' },
          { type: 'text', content: '我先点击登录按钮。' },
          {
            type: 'tool-call',
            toolCall: { id: 'call-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } },
          },
          { type: 'done' },
        ]),
      )
      .mockResolvedValue(jsonResponse({ ok: true }));

    const executeTool = vi.fn().mockResolvedValue({ ok: true, summary: 'Tapped at 50%, 80%' });
    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, { executeTool });

    expect(events).toEqual([
      { type: 'text', content: '我先点击登录按钮。' },
      { type: 'tool-call', toolCall: { id: 'call-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } } },
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        result: { ok: true, summary: 'Tapped at 50%, 80%' },
      },
    ]);
    expect(executeTool).toHaveBeenCalledWith({
      id: 'call-1',
      name: 'tap',
      arguments: { x: 0.5, y: 0.8 },
    });

    const [runUrl, runRequest] = fetchImpl.mock.calls[0];
    expect(runUrl).toBe('/api/agent/run');
    expect(JSON.parse(runRequest.body as string)).toMatchObject({
      conversationId: 'conv-1',
      userMessage: '点击登录按钮',
      config: { model: 'openai/gpt-4.1-mini' },
    });

    const [resultUrl, resultRequest] = fetchImpl.mock.calls[1];
    expect(resultUrl).toBe('/api/agent/tool-result');
    expect(JSON.parse(resultRequest.body as string)).toEqual({
      runId: 'run-1',
      toolCallId: 'call-1',
      result: { ok: true, summary: 'Tapped at 50%, 80%' },
    });
  });

  it('cancels the run when a tool fails in the browser', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        sseResponse([
          { type: 'run-start', runId: 'run-2' },
          {
            type: 'tool-call',
            toolCall: { id: 'call-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } },
          },
          { type: 'done' },
        ]),
      )
      .mockResolvedValue(jsonResponse({ ok: true }));

    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {
      executeTool: async () => ({
        ok: false,
        summary: 'Phone is not connected',
        error: 'Connect an Android device before running tap.',
      }),
    });

    expect(events[events.length - 1]).toMatchObject({
      type: 'tool-result',
      result: { ok: false, summary: 'Phone is not connected' },
    });
    const urls = fetchImpl.mock.calls.map(([url]) => url);
    expect(urls).toEqual(['/api/agent/run', '/api/agent/tool-result', '/api/agent/cancel']);
  });

  it('reports a missing local agent service', async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new Error('connection refused'));
    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {});

    expect(events).toHaveLength(1);
    expect((events[0] as { content: string }).content).toContain('没有检测到本地 AI 服务');
  });

  it('surfaces server-side agent errors as text', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        sseResponse([
          { type: 'run-start', runId: 'run-3' },
          { type: 'error', error: '未找到模型：openai/missing' },
          { type: 'done' },
        ]),
      )
      .mockResolvedValue(jsonResponse({ ok: true }));

    const provider = createPiAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {});

    expect(events).toHaveLength(1);
    expect((events[0] as { content: string }).content).toContain('未找到模型：openai/missing');
  });
});

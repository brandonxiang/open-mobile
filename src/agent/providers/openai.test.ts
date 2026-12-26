import { describe, expect, it, vi } from 'vite-plus/test';
import type { AgentProviderContext, AgentProviderEvent } from '../runtime';
import type { AgentProviderConfig } from './config';
import { createOpenAIAgentProvider } from './openai';

const config: AgentProviderConfig = {
  kind: 'openai',
  baseUrl: 'https://api.example.com/v1',
  model: 'test-model',
  apiKey: 'sk-test',
};

function jsonResponse(payload: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.status === 200 ? 'OK' : 'Error',
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function completion(message: { content?: string | null; tool_calls?: unknown[] }) {
  return jsonResponse({ choices: [{ message }] });
}

async function collect(
  provider: ReturnType<typeof createOpenAIAgentProvider>,
  context: Partial<AgentProviderContext>,
) {
  const events: AgentProviderEvent[] = [];

  for await (const event of provider.run({
    userMessage: '点击登录按钮',
    signal: new AbortController().signal,
    executeTool: async () => ({ ok: true, summary: 'Tapped' }),
    ...context,
  })) {
    events.push(event);
  }

  return events;
}

describe('openai browser provider', () => {
  it('runs the tool loop and reports the final assistant message', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        completion({
          content: null,
          tool_calls: [
            {
              id: 'call-1',
              type: 'function',
              function: { name: 'tap', arguments: '{"x":0.5,"y":0.8}' },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(completion({ content: '已经点击登录按钮。' }));

    const executeTool = vi.fn().mockResolvedValue({ ok: true, summary: 'Tapped at 50%, 80%' });
    const provider = createOpenAIAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, { executeTool });

    expect(executeTool).toHaveBeenCalledWith({
      id: 'call-1',
      name: 'tap',
      arguments: { x: 0.5, y: 0.8 },
    });
    expect(events).toEqual([
      { type: 'tool-call', toolCall: { id: 'call-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } } },
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        result: { ok: true, summary: 'Tapped at 50%, 80%' },
      },
      { type: 'text', content: '已经点击登录按钮。' },
    ]);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    const body = JSON.parse(request.body as string);
    expect(body.model).toBe('test-model');
    expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toContain(
      'tap',
    );
    expect(request.headers.authorization).toBe('Bearer sk-test');
  });

  it('asks for an API key when none is configured', async () => {
    const fetchImpl = vi.fn();
    const provider = createOpenAIAgentProvider(
      { ...config, apiKey: '' },
      fetchImpl as unknown as typeof fetch,
    );

    const events = await collect(provider, {});

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(events[0]).toMatchObject({ type: 'text' });
    expect((events[0] as { content: string }).content).toContain('API Key');
  });

  it('rejects invalid tool arguments without executing the tool', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      completion({
        tool_calls: [
          { id: 'call-1', type: 'function', function: { name: 'tap', arguments: '{"x":5}' } },
        ],
      }),
    );
    const executeTool = vi.fn();
    const provider = createOpenAIAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, { executeTool });

    expect(executeTool).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'tool-result',
      toolCallId: 'call-1',
      result: { ok: false, summary: 'Tool call rejected' },
    });
  });

  it('surfaces request failures as assistant text', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'invalid api key' } }, { ok: false, status: 401 }),
      );
    const provider = createOpenAIAgentProvider(config, fetchImpl as unknown as typeof fetch);

    const events = await collect(provider, {});

    expect(events).toHaveLength(1);
    expect((events[0] as { content: string }).content).toContain('HTTP 401');
    expect((events[0] as { content: string }).content).toContain('invalid api key');
  });
});

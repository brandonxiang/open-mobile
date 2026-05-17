import { describe, expect, it } from 'vite-plus/test';
import { createMockAgentProvider } from './providers/mock';
import { createAgentRun } from './runtime';

async function collectEvents(run: ReturnType<typeof createAgentRun>) {
  const events = [];

  for await (const event of run.events) {
    events.push(event);
  }

  return events;
}

describe('agent runtime', () => {
  it('streams status, assistant text, tool calls, and tool results', async () => {
    const run = createAgentRun({
      userMessage: '点一下登录按钮',
      provider: createMockAgentProvider([
        { type: 'text', content: '我会先点击安全的登录按钮。' },
        {
          type: 'tool-call',
          toolCall: { id: 'tool-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } },
        },
        { type: 'text', content: '点击完成。' },
      ]),
      executeTool: async () => ({
        ok: true,
        summary: 'Tapped at 50%, 80%',
      }),
    });

    const events = await collectEvents(run);

    expect(events.map((event) => event.type)).toEqual([
      'status',
      'message',
      'tool-call',
      'tool-result',
      'message',
      'status',
    ]);
    expect(events[events.length - 1]).toMatchObject({ type: 'status', status: 'completed' });
  });

  it('fails the run when a tool result fails', async () => {
    const run = createAgentRun({
      userMessage: '点一下登录按钮',
      provider: createMockAgentProvider([
        {
          type: 'tool-call',
          toolCall: { id: 'tool-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } },
        },
      ]),
      executeTool: async () => ({
        ok: false,
        summary: 'Phone is not connected',
        error: 'Connect an Android device before running tap.',
      }),
    });

    const events = await collectEvents(run);

    expect(events[events.length - 2]).toMatchObject({
      type: 'tool-result',
      result: {
        ok: false,
        summary: 'Phone is not connected',
      },
    });
    expect(events[events.length - 1]).toMatchObject({ type: 'status', status: 'failed' });
  });

  it('can cancel an active run', async () => {
    const run = createAgentRun({
      userMessage: '开始审查',
      provider: createMockAgentProvider([{ type: 'text', content: '这条不应该出现。' }]),
      executeTool: async () => ({
        ok: true,
        summary: 'unused',
      }),
    });

    await expect(run.events.next()).resolves.toMatchObject({
      value: { type: 'status', status: 'thinking' },
    });

    run.cancel();

    await expect(run.events.next()).resolves.toMatchObject({
      value: { type: 'status', status: 'cancelled' },
    });
    await expect(run.events.next()).resolves.toMatchObject({ done: true });
  });
});

import { describe, expect, it, vi } from 'vite-plus/test';
import { createMockAgentProvider } from './mockProvider';
import { applyAgentEvent, createAgentRun } from '../runtime';
import type { AgentChatMessage } from '../types';

async function collectEvents(run: ReturnType<typeof createAgentRun>) {
  const events = [];
  for await (const event of run.events) {
    events.push(event);
  }
  return events;
}

describe('agent runtime', () => {
  it('streams thinking, text, tool steps and approval requests', async () => {
    const run = createAgentRun({
      userMessage: '打开设置',
      conversationId: 'conv-1',
      deviceSerial: 'serial-1',
      provider: createMockAgentProvider([
        { type: 'thinking-delta', content: '先看当前界面。' },
        { type: 'tool-start', toolCall: { id: 'call-1', name: 'ui', arguments: {} } },
        {
          type: 'approval-request',
          request: {
            requestId: 'approval-1',
            toolCallId: 'call-1',
            tool: { name: 'adbShell', arguments: { command: 'rm -rf /sdcard/x' } },
            risk: 'high',
            summary: '执行 adb shell：rm -rf /sdcard/x',
          },
        },
        { type: 'tool-end', toolCallId: 'call-1', ok: true, summary: '控件树 3 个节点' },
        { type: 'text-delta', content: '已经打开设置。' },
      ]),
    });

    const events = await collectEvents(run);

    expect(events.map((event) => event.type)).toEqual([
      'status',
      'assistant-start',
      'thinking-delta',
      'tool-start',
      'approval-request',
      'tool-end',
      'text-delta',
      'status',
    ]);
    expect(events[0]).toEqual({ type: 'status', status: 'thinking' });
    expect(events[events.length - 1]).toEqual({ type: 'status', status: 'completed' });
  });

  it('surfaces provider errors and fails the run', async () => {
    const run = createAgentRun({
      userMessage: '打开设置',
      provider: createMockAgentProvider([{ type: 'error', error: '模型不可用' }]),
    });

    const events = await collectEvents(run);

    expect(events).toContainEqual({ type: 'error', error: '模型不可用' });
    expect(events[events.length - 1]).toEqual({ type: 'status', status: 'failed' });
  });

  it('marks the run cancelled when aborted before the provider streams', async () => {
    const yieldSpy = vi.fn();
    const run = createAgentRun({
      userMessage: '打开设置',
      provider: {
        async *run() {
          yieldSpy();
          yield { type: 'text-delta', content: 'late' };
        },
      },
    });
    const iterator = run.events;
    await iterator.next(); // status
    await iterator.next(); // assistant-start
    run.cancel();
    const rest = [];
    for await (const event of iterator) {
      rest.push(event);
    }
    expect(rest).toEqual([{ type: 'status', status: 'cancelled' }]);
    expect(yieldSpy).not.toHaveBeenCalled();
  });
});

describe('applyAgentEvent', () => {
  function seed(): AgentChatMessage[] {
    return [
      { id: 'user-1', role: 'user', kind: 'user', content: '打开设置' },
      {
        id: 'assistant-1',
        role: 'assistant',
        kind: 'assistant',
        thinking: '',
        text: '',
        tools: [],
      },
    ];
  }

  it('accumulates thinking and text deltas into the last assistant turn', () => {
    let messages = seed();
    messages = applyAgentEvent(messages, { type: 'thinking-delta', content: '先' });
    messages = applyAgentEvent(messages, { type: 'thinking-delta', content: '观察' });
    messages = applyAgentEvent(messages, { type: 'text-delta', content: '已打开' });
    messages = applyAgentEvent(messages, { type: 'text-delta', content: '设置。' });

    const assistant = messages[1];
    expect(assistant).toMatchObject({
      role: 'assistant',
      thinking: '先观察',
      text: '已打开设置。',
    });
  });

  it('tracks tool steps from tool-start to tool-end', () => {
    let messages = seed();
    messages = applyAgentEvent(messages, {
      type: 'tool-start',
      toolCall: { id: 'call-1', name: 'tap', arguments: { node: 2 } },
    });
    expect(messages[1]).toMatchObject({
      tools: [{ id: 'call-1', name: 'tap', status: 'running' }],
    });

    messages = applyAgentEvent(messages, {
      type: 'tool-end',
      toolCallId: 'call-1',
      ok: false,
      summary: '点击失败',
      error: '点击失败',
    });
    expect(messages[1]).toMatchObject({
      tools: [{ id: 'call-1', status: 'failed', summary: '点击失败', error: '点击失败' }],
    });
  });

  it('appends error text when the provider fails', () => {
    const messages = applyAgentEvent(seed(), { type: 'error', error: '模型不可用' });
    expect(messages[1]).toMatchObject({ text: 'AI 请求失败：模型不可用' });
  });

  it('ignores duplicate assistant-start events', () => {
    const messages = seed();
    expect(applyAgentEvent(messages, { type: 'assistant-start', messageId: 'assistant-1' })).toBe(
      messages,
    );
  });
});

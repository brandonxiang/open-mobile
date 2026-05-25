import { describe, expect, it, vi } from 'vite-plus/test';
import { createCommandAgentProvider, parsePhoneCommand } from './command';
import { createAgentRun } from '../runtime';

describe('command agent provider', () => {
  it('parses natural-language tap commands into phone controls', () => {
    const plan = parsePhoneCommand('点击底部按钮');

    expect(plan.toolCalls[0]).toMatchObject({
      name: 'tap',
      arguments: { x: 0.5, y: 0.84 },
    });
  });

  it('parses swipe, typing, and navigation commands', () => {
    expect(parsePhoneCommand('向上滑动').toolCalls[0]).toMatchObject({
      name: 'swipe',
      arguments: { fromX: 0.5, fromY: 0.78, toX: 0.5, toY: 0.28 },
    });
    expect(parsePhoneCommand('输入 hello').toolCalls[0]).toMatchObject({
      name: 'typeText',
      arguments: { text: 'hello' },
    });
    expect(parsePhoneCommand('返回上一页').toolCalls[0]).toMatchObject({
      name: 'pressBack',
    });
    expect(parsePhoneCommand('打开 疆度 app').toolCalls[0]).toMatchObject({
      name: 'launchApp',
      arguments: { appName: '疆度' },
    });
    expect(parsePhoneCommand('看看当前有哪些 app').toolCalls[0]).toMatchObject({
      name: 'listApps',
      arguments: { includeSystemApps: false },
    });
    expect(parsePhoneCommand('列出全部系统应用').toolCalls[0]).toMatchObject({
      name: 'listApps',
      arguments: { includeSystemApps: true },
    });
  });

  it('streams parsed tool calls into the runtime', async () => {
    const executeTool = vi.fn().mockResolvedValue({ ok: true, summary: 'Tapped at 50%, 84%' });
    const run = createAgentRun({
      userMessage: '点击底部按钮',
      provider: createCommandAgentProvider(),
      executeTool,
    });
    const eventTypes = [];

    for await (const event of run.events) {
      eventTypes.push(event.type);
    }

    expect(eventTypes).toEqual([
      'status',
      'message',
      'tool-call',
      'tool-result',
      'message',
      'status',
    ]);
    expect(executeTool).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'tap',
        arguments: { x: 0.5, y: 0.84 },
      }),
    );
  });
});

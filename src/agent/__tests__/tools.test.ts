import { describe, expect, it } from 'vite-plus/test';
import type { AgentMessage, AgentRunStatus } from '../types';
import { phoneToolNames, validatePhoneToolCall } from '../tools';

describe('agent tool contracts', () => {
  it('accepts representative phone tool payloads', () => {
    const calls = [
      { id: 'tool-1', name: 'tap', arguments: { x: 0.25, y: 0.75 } },
      { id: 'tool-2', name: 'longPress', arguments: { x: 0.5, y: 0.5, durationMs: 700 } },
      {
        id: 'tool-3',
        name: 'swipe',
        arguments: { fromX: 0.5, fromY: 0.8, toX: 0.5, toY: 0.2, durationMs: 450 },
      },
      { id: 'tool-4', name: 'typeText', arguments: { text: 'hello mobile' } },
      { id: 'tool-5', name: 'keyPress', arguments: { key: 'back' } },
      { id: 'tool-6', name: 'pressBack', arguments: {} },
      { id: 'tool-7', name: 'pressHome', arguments: {} },
      { id: 'tool-8', name: 'wait', arguments: { durationMs: 1000 } },
      { id: 'tool-9', name: 'screenshot', arguments: {} },
      { id: 'tool-10', name: 'launchApp', arguments: { packageName: 'com.example.app' } },
      { id: 'tool-11', name: 'focusApp', arguments: { packageName: 'com.example.app' } },
      { id: 'tool-12', name: 'listApps', arguments: { includeSystemApps: true } },
    ] as const;

    expect(phoneToolNames).toEqual([
      'tap',
      'longPress',
      'swipe',
      'typeText',
      'keyPress',
      'pressBack',
      'pressHome',
      'wait',
      'screenshot',
      'launchApp',
      'focusApp',
      'listApps',
    ]);
    expect(calls.map((call) => validatePhoneToolCall(call).name)).toEqual(phoneToolNames);
    expect(
      validatePhoneToolCall({
        id: 'tool-13',
        name: 'launchApp',
        arguments: { appName: '疆度' },
      }),
    ).toMatchObject({
      name: 'launchApp',
      arguments: { appName: '疆度' },
    });
  });

  it('accepts listApps with showLabels', () => {
    const result = validatePhoneToolCall({
      id: 'tool-showlabels',
      name: 'listApps',
      arguments: { showLabels: true },
    });
    expect(result).toMatchObject({
      name: 'listApps',
      arguments: { showLabels: true },
    });
  });

  it('rejects invalid phone tool payloads', () => {
    expect(() =>
      validatePhoneToolCall({ id: 'bad-x', name: 'tap', arguments: { x: 1.2, y: 0.5 } }),
    ).toThrow('tap.x must be a normalized coordinate');

    expect(() =>
      validatePhoneToolCall({ id: 'bad-text', name: 'typeText', arguments: { text: '' } }),
    ).toThrow('typeText.text must be a non-empty string');

    expect(() =>
      validatePhoneToolCall({ id: 'bad-name', name: 'deleteEverything', arguments: {} }),
    ).toThrow('Unsupported phone tool');

    expect(() =>
      validatePhoneToolCall({ id: 'bad-launch', name: 'launchApp', arguments: {} }),
    ).toThrow('launchApp requires packageName or appName');
  });

  it('defines message and run state contracts', () => {
    const statuses: AgentRunStatus[] = [
      'idle',
      'thinking',
      'waiting-for-approval',
      'executing-tool',
      'cancelled',
      'failed',
      'completed',
    ];
    const messages: AgentMessage[] = [
      { id: 'm1', role: 'user', kind: 'text', content: '检查登录页' },
      { id: 'm2', role: 'assistant', kind: 'text', content: '我先观察页面。' },
      {
        id: 'm3',
        role: 'assistant',
        kind: 'tool-call',
        toolCall: { id: 'tool-1', name: 'tap', arguments: { x: 0.4, y: 0.6 } },
      },
      {
        id: 'm4',
        role: 'tool',
        kind: 'tool-result',
        toolCallId: 'tool-1',
        result: { ok: true, summary: 'Tapped 40%, 60%' },
      },
      { id: 'm5', role: 'system', kind: 'status', status: 'completed', content: '审查完成' },
    ];

    expect(statuses).toContain('waiting-for-approval');
    expect(messages.map((message) => message.kind)).toEqual([
      'text',
      'text',
      'tool-call',
      'tool-result',
      'status',
    ]);
  });
});

// @vitest-environment node
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  buildHistory,
  deleteConversationSession,
  openConversationSession,
  readConversationHistory,
  sessionDirFor,
} from '../agent-history';

const originalSessionsDir = process.env.OPENMOBILE_SESSIONS_DIR;
let tempDir: string | undefined;

afterEach(() => {
  if (originalSessionsDir === undefined) {
    delete process.env.OPENMOBILE_SESSIONS_DIR;
  } else {
    process.env.OPENMOBILE_SESSIONS_DIR = originalSessionsDir;
  }
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

function useTempSessionsDir() {
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'openmobile-sessions-'));
  process.env.OPENMOBILE_SESSIONS_DIR = tempDir;
  return tempDir;
}

describe('buildHistory', () => {
  it('rebuilds user and assistant turns from pi messages', () => {
    const history = buildHistory([
      {
        role: 'user',
        content: '当前设备状态：serial=s1；屏幕=1080x2400\n\n用户请求：打开设置',
        timestamp: 1,
      },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先看控件树。' },
          { type: 'toolCall', id: 'call-1', name: 'ui', arguments: {} },
        ],
        timestamp: 2,
      },
      {
        role: 'toolResult',
        toolCallId: 'call-1',
        toolName: 'ui',
        content: [{ type: 'text', text: '控件树...' }],
        details: { ok: true, summary: '控件树 3 个节点' },
        isError: false,
        timestamp: 3,
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: '已经打开设置。' }],
        timestamp: 4,
      },
    ]);

    expect(history).toEqual([
      {
        id: 'history-user-1',
        role: 'user',
        kind: 'user',
        content: '打开设置',
      },
      {
        id: 'history-assistant-2',
        role: 'assistant',
        kind: 'assistant',
        thinking: '先看控件树。',
        text: '已经打开设置。',
        tools: [
          {
            id: 'call-1',
            name: 'ui',
            arguments: {},
            status: 'done',
            summary: '控件树 3 个节点',
          },
        ],
      },
    ]);
  });

  it('marks failed tool results and records error messages', () => {
    const history = buildHistory([
      { role: 'user', content: '点一下', timestamp: 1 },
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'call-1', name: 'tap', arguments: { node: 1 } },
          { type: 'toolCall', id: 'call-2', name: 'ui', arguments: {} },
        ],
        errorMessage: '模型中断',
        timestamp: 2,
      },
      {
        role: 'toolResult',
        toolCallId: 'call-1',
        toolName: 'tap',
        content: [{ type: 'text', text: '用户拒绝执行' }],
        details: {},
        isError: true,
        timestamp: 3,
      },
    ]);

    const assistant = history[1];
    expect(assistant).toMatchObject({ role: 'assistant' });
    if (assistant?.role !== 'assistant') throw new Error('expected assistant');
    expect(assistant.text).toContain('AI 请求失败：模型中断');
    expect(assistant.tools[0]).toMatchObject({
      id: 'call-1',
      status: 'failed',
      error: '用户拒绝执行',
    });
  });
});

describe('persisted conversation sessions', () => {
  it('round-trips messages through a session file on disk', () => {
    const root = useTempSessionsDir();
    const cwd = process.cwd();
    const manager = openConversationSession('conv-1', cwd);
    manager.appendMessage({
      role: 'user',
      content: '当前设备状态：serial=s1\n\n用户请求：打开 WLAN',
      timestamp: 1,
    });
    manager.appendMessage({
      role: 'assistant',
      content: [{ type: 'text', text: '好的。' }],
      api: 'openai-completions',
      provider: 'openai',
      model: 'test',
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop',
      timestamp: 2,
    } as never);

    expect(existsSync(sessionDirFor('conv-1'))).toBe(true);
    const history = readConversationHistory('conv-1', cwd);
    expect(history).toMatchObject([
      { role: 'user', content: '打开 WLAN' },
      { role: 'assistant', text: '好的。' },
    ]);

    // Reopening continues the same persisted session.
    const reopened = openConversationSession('conv-1', cwd);
    expect(reopened.getSessionFile()).toBe(manager.getSessionFile());

    deleteConversationSession('conv-1');
    expect(existsSync(sessionDirFor('conv-1'))).toBe(false);
    expect(readConversationHistory('conv-1', cwd)).toEqual([]);
    expect(root).toBeTruthy();
  });

  it('returns an empty history for unknown conversations', () => {
    useTempSessionsDir();
    expect(readConversationHistory('missing', process.cwd())).toEqual([]);
  });
});

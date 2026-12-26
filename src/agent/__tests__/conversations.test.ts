import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { loadConversationStore, saveConversationStore } from '../conversations';

describe('conversation store', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('saves and loads the conversation list with the active key', () => {
    saveConversationStore({
      activeKey: 'conv-2',
      items: [
        { key: 'conv-1', label: 'A', createdAt: 1 },
        { key: 'conv-2', label: 'B', createdAt: 2 },
      ],
    });

    expect(loadConversationStore()).toEqual({
      activeKey: 'conv-2',
      items: [
        { key: 'conv-1', label: 'A', createdAt: 1 },
        { key: 'conv-2', label: 'B', createdAt: 2 },
      ],
    });
  });

  it('ignores malformed storage', () => {
    window.localStorage.setItem('openmobile.conversations', 'not json');
    expect(loadConversationStore()).toBeUndefined();

    window.localStorage.setItem(
      'openmobile.conversations',
      JSON.stringify({
        activeKey: 'x',
        items: [{ key: 'conv-1', label: 'ok', createdAt: 1 }, null],
      }),
    );
    expect(loadConversationStore()).toEqual({
      activeKey: 'x',
      items: [{ key: 'conv-1', label: 'ok', createdAt: 1 }],
    });

    window.localStorage.setItem('openmobile.conversations', JSON.stringify({ items: [] }));
    expect(loadConversationStore()).toBeUndefined();
  });
});

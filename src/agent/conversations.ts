export interface StoredConversation {
  key: string;
  label: string;
  createdAt: number;
}

export interface ConversationStore {
  activeKey?: string;
  items: StoredConversation[];
}

const STORAGE_KEY = 'openmobile.conversations';

export function loadConversationStore(): ConversationStore | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<ConversationStore>;
    if (!Array.isArray(parsed.items)) return undefined;
    const items = parsed.items
      .filter(
        (item): item is StoredConversation =>
          Boolean(item) &&
          typeof item.key === 'string' &&
          typeof item.label === 'string' &&
          typeof item.createdAt === 'number',
      )
      .map((item) => ({ key: item.key, label: item.label, createdAt: item.createdAt }));
    if (items.length === 0) return undefined;
    return {
      items,
      activeKey: typeof parsed.activeKey === 'string' ? parsed.activeKey : undefined,
    };
  } catch {
    return undefined;
  }
}

export function saveConversationStore(store: ConversationStore) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage may be unavailable (private mode); conversations stay in memory.
  }
}

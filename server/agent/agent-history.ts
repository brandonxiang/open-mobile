import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { t, type ServerLocale } from '../i18n';

/** UI-facing message shapes (structurally identical to `src/agent/types.ts`). */
export type HistoryToolStatus = 'running' | 'done' | 'failed';

export interface HistoryToolStep {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: HistoryToolStatus;
  summary?: string;
  error?: string;
}

export type HistoryMessage =
  | { id: string; role: 'user'; kind: 'user'; content: string }
  | {
      id: string;
      role: 'assistant';
      kind: 'assistant';
      thinking: string;
      text: string;
      tools: HistoryToolStep[];
    };

const MAX_TOOL_SUMMARY = 300;
const DEVICE_CONTEXT_PREFIX = /^当前设备状态：[^\n]*\n+用户请求：/;

export function sessionsRootDir() {
  return process.env.OPENMOB_SESSIONS_DIR || path.join(os.homedir(), '.openmob', 'sessions');
}

export function sessionDirFor(conversationId: string) {
  const safe = conversationId.replace(/[^\w.-]/g, '_');
  return path.join(sessionsRootDir(), safe);
}

export function findLatestSessionFile(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => {
      const file = path.join(dir, name);
      return { file, mtime: statSync(file).mtimeMs };
    })
    .sort((left, right) => right.mtime - left.mtime);
  return files[0]?.file;
}

/** Opens the persisted session of a conversation, or creates a fresh one on disk. */
export function openConversationSession(conversationId: string, cwd: string): SessionManager {
  const dir = sessionDirFor(conversationId);
  mkdirSync(dir, { recursive: true });
  const file = findLatestSessionFile(dir);
  if (file) {
    try {
      return SessionManager.open(file, dir, cwd);
    } catch {
      // A corrupt session file falls back to a new session.
    }
  }
  return SessionManager.create(cwd, dir);
}

export function deleteConversationSession(conversationId: string) {
  rmSync(sessionDirFor(conversationId), { recursive: true, force: true });
}

/** Rebuilds UI chat messages from a persisted pi session. */
export function readConversationHistory(
  conversationId: string,
  cwd: string,
  sessionFile?: string,
  locale: ServerLocale = 'zh',
): HistoryMessage[] {
  const dir = sessionDirFor(conversationId);
  const file = sessionFile ?? findLatestSessionFile(dir);
  if (!file) return [];
  try {
    const manager = SessionManager.open(file, dir, cwd);
    const messages = manager
      .getEntries()
      .filter((entry) => entry.type === 'message')
      .map((entry) => (entry as { message: unknown }).message);
    return buildHistory(messages, locale);
  } catch {
    return [];
  }
}

/** Pure mapper from pi `Message` objects to UI chat messages. */
export function buildHistory(messages: unknown[], locale: ServerLocale = 'zh'): HistoryMessage[] {
  const result: HistoryMessage[] = [];
  let currentAssistant: Extract<HistoryMessage, { role: 'assistant' }> | undefined;
  let index = 0;

  for (const raw of messages) {
    const message = raw as {
      role?: string;
      content?: unknown;
      toolCallId?: string;
      details?: { summary?: string; ok?: boolean };
      isError?: boolean;
      errorMessage?: string;
    };
    index += 1;

    if (message.role === 'user') {
      currentAssistant = undefined;
      const text = extractTextParts(message.content);
      const content = stripDeviceContext(text);
      if (content) {
        result.push({
          id: `history-user-${index}`,
          role: 'user',
          kind: 'user',
          content,
        });
      }
      continue;
    }

    if (message.role === 'assistant') {
      if (!currentAssistant) {
        currentAssistant = {
          id: `history-assistant-${index}`,
          role: 'assistant',
          kind: 'assistant',
          thinking: '',
          text: '',
          tools: [],
        };
        result.push(currentAssistant);
      }
      for (const part of Array.isArray(message.content) ? message.content : []) {
        const contentPart = part as {
          type?: string;
          text?: string;
          thinking?: string;
          id?: string;
          name?: string;
          arguments?: Record<string, unknown>;
        };
        if (contentPart.type === 'thinking' && contentPart.thinking) {
          currentAssistant.thinking += contentPart.thinking;
        } else if (contentPart.type === 'text' && contentPart.text) {
          currentAssistant.text += contentPart.text;
        } else if (contentPart.type === 'toolCall' && contentPart.id && contentPart.name) {
          currentAssistant.tools.push({
            id: contentPart.id,
            name: contentPart.name,
            arguments: contentPart.arguments ?? {},
            status: 'done',
          });
        }
      }
      if (message.errorMessage) {
        const failure = t(locale, 'agent.requestFailedPrefix', {
          message: message.errorMessage,
        });
        currentAssistant.text += currentAssistant.text ? `\n\n${failure}` : failure;
      }
      continue;
    }

    if (message.role === 'toolResult' && currentAssistant) {
      const tool = currentAssistant.tools.find((item) => item.id === message.toolCallId);
      if (!tool) continue;
      const text = truncate(extractTextParts(message.content), MAX_TOOL_SUMMARY);
      tool.status = message.isError ? 'failed' : 'done';
      tool.summary = message.details?.summary ?? text;
      if (message.isError) {
        tool.error = text;
      }
    }
  }

  return result;
}

function stripDeviceContext(text: string): string {
  return text.replace(DEVICE_CONTEXT_PREFIX, '').trim();
}

function extractTextParts(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter(
      (part): part is { type: 'text'; text: string } =>
        Boolean(part) &&
        (part as { type?: string }).type === 'text' &&
        typeof (part as { text?: string }).text === 'string',
    )
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

import { randomUUID } from 'node:crypto';
import {
  DefaultResourceLoader,
  SettingsManager,
  createAgentSession,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { createAdbClient, type AdbClient } from '../device/adb';
import { deleteConversationSession, openConversationSession } from './agent-history';
import {
  collectDeviceContext,
  formatDeviceContext,
  resolveDeviceSerial,
} from '../device/device-context';
import {
  bindAgentRecordingRun,
  finishAgentRecordingForRun,
  recordAgentToolExecution,
} from './agent-recording';
import { acquireDeviceLock, formatDeviceBusyError, releaseDeviceLock } from '../device/device-lock';
import {
  createPhoneTools,
  type PhoneToolContext,
  type PhoneTools,
  type ToolRisk,
} from './phone-tools';
import { getPiRuntime, resolvePiModel, resolveProjectRoot } from './pi-runtime';
import { localizeErrorMessage, normalizeServerLocale, t, type ServerLocale } from '../i18n';

export type ApprovalMode = 'always-ask' | 'auto-safe' | 'full-approve';

export const APPROVAL_MODES: ApprovalMode[] = ['always-ask', 'auto-safe', 'full-approve'];

export function normalizeApprovalMode(value: unknown): ApprovalMode {
  return value === 'always-ask' || value === 'full-approve' ? value : 'auto-safe';
}

export function needsApproval(mode: ApprovalMode, risk: ToolRisk): boolean {
  if (mode === 'full-approve') return false;
  if (mode === 'always-ask') return risk !== 'read';
  return risk === 'high';
}

export interface AgentRunRequest {
  conversationId: string;
  userMessage: string;
  deviceSerial?: string;
  /** UI language for errors, approval summaries and tool steps (default zh). */
  locale?: string;
  config: {
    model: string;
    approval?: ApprovalMode;
  };
}

export type AgentRunEvent =
  | { type: 'run-start'; runId: string }
  | { type: 'thinking-delta'; content: string }
  | { type: 'text-delta'; content: string }
  | {
      type: 'tool-start';
      toolCall: { id: string; name: string; arguments: Record<string, unknown> };
    }
  | { type: 'tool-end'; toolCallId: string; ok: boolean; summary: string; error?: string }
  | {
      type: 'approval-request';
      requestId: string;
      toolCallId: string;
      tool: { name: string; arguments: Record<string, unknown> };
      risk: ToolRisk;
      summary: string;
    }
  | { type: 'done' }
  | { type: 'error'; error: string };

const APPROVAL_TIMEOUT_MS = 10 * 60_000;

export const SYSTEM_PROMPT = [
  '你是 OpenMob 的 Android 手机操作助手，通过 adb 工具操作一台真机。用户只看到你的最终答复，看不到你的思考过程和工具调用细节。',
  '',
  '工作方式：',
  '- 动手前先观察当前界面：文字界面用 ui 读取控件树，游戏、Canvas、图片类界面用 screenshot 看图。',
  '- 先在思考里简要规划步骤，再逐步操作；每一步操作后用新的观察确认结果，不符合预期就重新规划。',
  '- 优先在 ui 结果里找目标节点，用 tap 的 node 参数按序号点击；只有控件树里没有合适节点时才用像素坐标。',
  '- 设备状态（分辨率、前台应用）会随每条用户消息给出；坐标使用设备原生像素。',
  '- 同一操作连续失败两次就停下来说明原因，不要盲试。',
  '',
  '安全边界：',
  '- 不要执行危险或不可逆的操作（清除数据、卸载应用、支付、删除文件、给他人发消息），除非用户明确要求。',
  '- 工具被用户拒绝时，换一种更安全的方式或向用户说明，不要反复重试同一操作。',
  '',
  '输出：',
  '- 最后用与用户相同的语言给一段简短结论（做了什么、结果如何），不要在答复里罗列工具调用细节。',
].join('\n');

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}

class AgentRun {
  readonly id = `run-${randomUUID()}`;
  private pendingApprovals = new Map<string, PendingApproval>();
  private closed = false;
  serial?: string;
  approvalMode: ApprovalMode = 'auto-safe';
  locale: ServerLocale = 'zh';

  constructor(
    private readonly write: (event: AgentRunEvent) => void,
    private readonly onClose: () => void,
  ) {}

  emit(event: AgentRunEvent) {
    if (this.closed) return;
    this.write(event);
  }

  requestApproval(request: {
    toolCallId: string;
    name: string;
    arguments: Record<string, unknown>;
    risk: ToolRisk;
    summary: string;
  }): Promise<boolean> {
    if (this.closed) {
      return Promise.resolve(false);
    }
    const requestId = `approval-${randomUUID()}`;
    this.emit({
      type: 'approval-request',
      requestId,
      toolCallId: request.toolCallId,
      tool: { name: request.name, arguments: request.arguments },
      risk: request.risk,
      summary: request.summary,
    });
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingApprovals.delete(requestId);
        resolve(false);
      }, APPROVAL_TIMEOUT_MS);
      this.pendingApprovals.set(requestId, {
        resolve: (approved) => {
          clearTimeout(timer);
          resolve(approved);
        },
        timer,
      });
    });
  }

  deliverApproval(requestId: string, approved: boolean) {
    const pending = this.pendingApprovals.get(requestId);
    if (!pending) return false;
    this.pendingApprovals.delete(requestId);
    pending.resolve(approved);
    return true;
  }

  close(error?: string) {
    if (this.closed) return;
    this.closed = true;

    for (const [requestId, pending] of this.pendingApprovals) {
      this.pendingApprovals.delete(requestId);
      clearTimeout(pending.timer);
      pending.resolve(false);
    }

    if (error) {
      this.write({ type: 'error', error });
    }
    this.write({ type: 'done' });
    this.onClose();
  }
}

interface ConversationSession {
  session: AgentSession;
  unsubscribe: () => void;
  modelKey: string;
  activeRun?: AgentRun;
}

const sessions = new Map<string, ConversationSession>();
let adbClient: AdbClient | undefined;

function getAdbClient() {
  adbClient ??= createAdbClient();
  return adbClient;
}

function modelKeyFor(model: { provider: string; id: string }) {
  return `${model.provider}/${model.id}`;
}

export function getActiveRunId(conversationId: string) {
  return sessions.get(conversationId)?.activeRun?.id;
}

export function getActiveRunInfo(conversationId: string) {
  const run = sessions.get(conversationId)?.activeRun;
  if (!run) return undefined;
  const info: { runId: string; serial?: string } = { runId: run.id };
  if (run.serial) info.serial = run.serial;
  return info;
}

export function cancelRun(conversationId: string) {
  const entry = sessions.get(conversationId);
  if (!entry) return false;

  void entry.session.abort().catch(() => undefined);
  entry.activeRun?.close();
  entry.activeRun = undefined;
  return true;
}

export function resetConversation(conversationId: string) {
  const entry = sessions.get(conversationId);
  if (entry) {
    entry.activeRun?.close();
    entry.unsubscribe();
    entry.session.dispose();
    sessions.delete(conversationId);
  }
  deleteConversationSession(conversationId);
  return Boolean(entry);
}

export function deliverApproval(conversationId: string, requestId: string, approved: boolean) {
  const run = sessions.get(conversationId)?.activeRun;
  if (!run) return false;
  return run.deliverApproval(requestId, approved);
}

function toolContextFor(conversationId: string): PhoneToolContext {
  const run = sessions.get(conversationId)?.activeRun;
  if (!run) {
    throw new Error(t('zh', 'agent.noActiveTask'));
  }
  if (!run.serial) {
    throw new Error(t(run.locale, 'agent.noDevice'));
  }
  const serial = run.serial;
  const approvalMode = run.approvalMode;
  return {
    adb: getAdbClient(),
    serial,
    locale: run.locale,
    async requestApproval(request) {
      if (!needsApproval(approvalMode, request.risk)) {
        return true;
      }
      return run.requestApproval(request);
    },
    onToolExecuted(record) {
      return recordAgentToolExecution(conversationId, run.id, record);
    },
  };
}

async function getOrCreateSession(conversationId: string, request: AgentRunRequest) {
  const locale = normalizeServerLocale(request.locale);
  const model = resolvePiModel(request.config.model);
  if (!model) {
    throw new Error(
      request.config.model
        ? t(locale, 'agent.modelNotFound', { model: request.config.model })
        : t(locale, 'agent.modelMissing'),
    );
  }

  const key = modelKeyFor(model);
  const existing = sessions.get(conversationId);
  if (existing && existing.modelKey === key) {
    return existing;
  }
  if (existing) {
    // Model changed: drop the live session but keep the persisted history on disk.
    existing.activeRun?.close();
    existing.unsubscribe();
    existing.session.dispose();
    sessions.delete(conversationId);
  }

  const { authStorage, modelRegistry } = getPiRuntime();
  const cwd = resolveProjectRoot();
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir: getAgentDir(),
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noContextFiles: true,
    systemPrompt: SYSTEM_PROMPT,
  });
  await resourceLoader.reload();

  const customTools: PhoneTools = createPhoneTools({
    getContext: () => toolContextFor(conversationId),
  });

  const { session } = await createAgentSession({
    cwd,
    agentDir: getAgentDir(),
    authStorage,
    modelRegistry,
    model,
    thinkingLevel: 'medium',
    sessionManager: openConversationSession(conversationId, cwd),
    settingsManager: SettingsManager.inMemory({
      compaction: { enabled: false },
      retry: { enabled: false },
    }),
    resourceLoader,
    tools: customTools.map((tool) => tool.name),
    customTools,
  });

  const entry: ConversationSession = {
    session,
    unsubscribe: () => undefined,
    modelKey: key,
  };

  entry.unsubscribe = session.subscribe((event) => {
    const run = entry.activeRun;
    if (!run) return;

    if (event.type === 'message_update') {
      const assistantEvent = event.assistantMessageEvent as {
        type?: string;
        delta?: string;
      };
      if (assistantEvent?.type === 'thinking_delta' && typeof assistantEvent.delta === 'string') {
        run.emit({ type: 'thinking-delta', content: assistantEvent.delta });
      }
      if (assistantEvent?.type === 'text_delta' && typeof assistantEvent.delta === 'string') {
        run.emit({ type: 'text-delta', content: assistantEvent.delta });
      }
      return;
    }

    if (event.type === 'tool_execution_start') {
      run.emit({
        type: 'tool-start',
        toolCall: {
          id: event.toolCallId,
          name: event.toolName,
          arguments: (event.args ?? {}) as Record<string, unknown>,
        },
      });
      return;
    }

    if (event.type === 'tool_execution_end') {
      const details = (event.result as { details?: { ok?: boolean; summary?: string } } | undefined)
        ?.details;
      const contentText = extractTextContent(event.result);
      run.emit({
        type: 'tool-end',
        toolCallId: event.toolCallId,
        ok: details?.ok ?? !event.isError,
        summary:
          details?.summary ??
          contentText ??
          t(run.locale, event.isError ? 'agent.toolFailed' : 'agent.toolDone'),
        error: event.isError ? contentText : undefined,
      });
    }
  });

  sessions.set(conversationId, entry);
  return entry;
}

function extractTextContent(result: unknown): string | undefined {
  const content = (result as { content?: Array<{ type?: string; text?: string }> } | undefined)
    ?.content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
  if (!text) return undefined;
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

export async function startAgentRun(
  request: AgentRunRequest,
  write: (event: AgentRunEvent) => void,
  onClose: () => void,
) {
  const run = new AgentRun(write, onClose);
  run.locale = normalizeServerLocale(request.locale);
  write({ type: 'run-start', runId: run.id });

  let lockedDevice: { serial: string; holderId: string } | undefined;
  const releaseDevice = () => {
    if (!lockedDevice) return;
    releaseDeviceLock(lockedDevice.serial, lockedDevice.holderId);
    lockedDevice = undefined;
  };

  try {
    const adb = getAdbClient();
    run.serial = await resolveDeviceSerial(adb, request.deviceSerial);
    run.approvalMode = normalizeApprovalMode(request.config.approval);
    if (run.serial) {
      const holderId = `agent-run:${run.id}`;
      const lock = acquireDeviceLock(run.serial, { holderId, kind: 'agent-run' });
      if (!lock.ok) {
        run.close(formatDeviceBusyError(run.serial, lock.current, run.locale));
        return;
      }
      lockedDevice = { serial: run.serial, holderId };
    }

    const entry = await getOrCreateSession(request.conversationId, request);
    if (entry.activeRun) {
      entry.activeRun.close();
    }
    entry.activeRun = run;

    const deviceContext = await collectDeviceContext(adb, run.serial);
    bindAgentRecordingRun(
      request.conversationId,
      run.id,
      deviceContext.foregroundApp?.split('/')[0]?.trim(),
    );
    const prompt = `${formatDeviceContext(deviceContext)}\n\n用户请求：${request.userMessage}`;
    await entry.session.prompt(prompt);
  } catch (error) {
    const message = localizeErrorMessage(error, run.locale);
    await finishAgentRecordingForRun(request.conversationId, run.id);
    releaseDevice();
    run.close(message);
    return;
  }

  const entry = sessions.get(request.conversationId);
  if (entry?.activeRun === run) {
    entry.activeRun = undefined;
  }
  await finishAgentRecordingForRun(request.conversationId, run.id);
  releaseDevice();
  run.close();
}

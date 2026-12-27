import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DeleteOutlined,
  EditOutlined,
  MessageOutlined,
  MobileOutlined,
  PlusOutlined,
  SettingOutlined,
  TranslationOutlined,
} from '@ant-design/icons';
import { Conversations } from '@ant-design/x';
import type { ConversationItemType } from '@ant-design/x';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, Input, Modal, Select, Tooltip } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { APPROVAL_MODES } from '@/agent/types';
import type { AgentChatMessage, ApprovalMode } from '@/agent/types';
import {
  DEFAULT_AGENT_PROVIDER_CONFIG,
  getDefaultAgentProviderModel,
  loadAgentProviderConfig,
  normalizeAgentProviderConfig,
  saveAgentProviderConfig,
} from '@/agent/providers/config';
import type { AgentProviderConfig } from '@/agent/providers/config';
import { createPiAgentProvider, fetchConversationHistory } from '@/agent/providers/pi';
import { loadConversationStore, saveConversationStore } from '@/agent/conversations';
import { AgentConversation } from '@/components/AgentConversation';
import { AssistantTurn } from '@/components/AgentConversation/AssistantTurn';
import type { PromptTemplate, ReviewMessage } from '@/components/AgentConversation';
import { MemoryDetail } from '@/components/MemoryDetail';
import { MemoryList } from '@/components/MemoryList';
import type { MemoryListItem } from '@/components/MemoryList';
import { RecordingReviewModal } from '@/components/RecordingReviewModal';
import { PhoneStage, phaseLabel } from '@/components/PhoneStage';
import { useAgentRun } from '@/hooks/useAgentRun';
import { useAgentRecording } from '@/hooks/useAgentRecording';
import { useMemoryRecorder } from '@/hooks/useMemoryRecorder';
import {
  formatAndroidCastError,
  getAndroidCastSupport,
  mapPointerToVideo,
  startAndroidCast,
} from '@/services/androidCast';
import type {
  AndroidCastDeviceInfo,
  AndroidCastPhase,
  AndroidCastSession,
  AndroidCastVideoSize,
  AndroidNavKey,
} from '@/services/androidCast';
import { listDevices } from '@/services/deviceApi';
import type { DeviceListEntry } from '@/services/deviceApi';
import {
  deleteMemory as deleteMemoryApi,
  getMemory,
  listMemories,
  listMemoryRuns,
} from '@/services/memoryApi';
import { translate, useI18n, type MessageKey } from '@/i18n';
import type { Memory } from '../server/memory/memory-model';
import './styles/App.scss';

// ---- 常量 ----

const DEFAULT_ASSISTANT_WIDTH = 460;
const DEFAULT_ASSISTANT_WIDTH_RATIO = 0.5;
const MIN_ASSISTANT_WIDTH = 340;
const ASSISTANT_WIDTH_STEP = 24;
const MIN_TARGET_WIDTH_RATIO = 0.3;
const RESIZER_WIDTH = 6;
const SHELL_COLUMN_GAP = 0;
const COLLAPSED_RAIL_WIDTH = 52;
const SIDEBAR_WIDTH = 240;
const DEFAULT_CONVERSATION_LABEL = '新对话';

const APPROVAL_LABEL_KEYS: Record<(typeof APPROVAL_MODES)[number], MessageKey> = {
  'always-ask': 'approval.always-ask',
  'auto-safe': 'approval.auto-safe',
  'full-approve': 'approval.full-approve',
};

// ---- 会话类型 ----

interface ModelOption {
  id: string;
  name?: string;
}

interface ConversationData {
  key: string;
  label: string;
  history: ReviewMessage[];
  createdAt: number;
}

function createConversation(label?: string): ConversationData {
  return {
    key: `conv-${crypto.randomUUID()}`,
    label: label ?? DEFAULT_CONVERSATION_LABEL,
    history: [],
    createdAt: Date.now(),
  };
}

/** 话题标题：取首条消息的第一行，去掉斜杠命令前缀并截断。 */
function deriveConversationTitle(content: string) {
  const firstLine = content.split('\n').find((line) => line.trim()) ?? content;
  const cleaned = firstLine.replace(/^\/[\w-]+\s*/, '').trim() || firstLine.trim();
  return cleaned.length > 28 ? `${cleaned.slice(0, 28)}…` : cleaned;
}

function createInitialConversations(): { conversations: ConversationData[]; activeKey: string } {
  const stored = loadConversationStore();
  if (stored && stored.items.length > 0) {
    const conversations = stored.items.map((item) => ({ ...item, history: [] }));
    const activeKey = conversations.some((c) => c.key === stored.activeKey)
      ? (stored.activeKey as string)
      : conversations[0]!.key;
    return { conversations, activeKey };
  }
  const conv = createConversation();
  return { conversations: [conv], activeKey: conv.key };
}

// ---- 工具函数 ----

function clampNumber(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getShellPaneWidth(shell: HTMLElement | null) {
  if (!shell) return 0;

  const shellRect = shell.getBoundingClientRect();
  const shellStyle = getComputedStyle(shell);
  const shellPaddingLeft = Number.parseFloat(shellStyle.paddingLeft) || 0;
  const shellPaddingRight = Number.parseFloat(shellStyle.paddingRight) || 0;
  const contentWidth = shellRect.width - shellPaddingLeft - shellPaddingRight;
  const gapCount = 3; // sidebar | chat | resizer | phone = 3 gaps

  // 读取当前 sidebar 和 phone 的实际宽度（考虑折叠状态）
  const sidebarWidthStr = shellStyle.getPropertyValue('--sidebar-width').trim();
  const phoneWidthStr = shellStyle.getPropertyValue('--phone-width').trim();
  const sidebarWidth = Number.parseInt(sidebarWidthStr, 10) || 44;
  const phoneWidth =
    phoneWidthStr === `${COLLAPSED_RAIL_WIDTH}px`
      ? COLLAPSED_RAIL_WIDTH
      : Number.parseInt(phoneWidthStr, 10) || DEFAULT_ASSISTANT_WIDTH;

  return contentWidth - RESIZER_WIDTH - SHELL_COLUMN_GAP * gapCount - sidebarWidth - phoneWidth;
}

function getAssistantWidthForRatio(shell: HTMLElement | null, ratio: number) {
  const paneWidth = getShellPaneWidth(shell);
  if (paneWidth <= 0) return DEFAULT_ASSISTANT_WIDTH;

  return Math.max(MIN_ASSISTANT_WIDTH, paneWidth * ratio);
}

function getAssistantMaxWidth(shell: HTMLElement | null) {
  const paneWidth = getShellPaneWidth(shell);
  if (paneWidth <= 0) return DEFAULT_ASSISTANT_WIDTH;

  return Math.max(MIN_ASSISTANT_WIDTH, paneWidth * (1 - MIN_TARGET_WIDTH_RATIO));
}

function formatAgentMessage(message: AgentChatMessage): ReviewMessage {
  if (message.role === 'user') {
    return {
      key: message.id,
      role: 'user',
      content: message.content,
    };
  }

  return {
    key: message.id,
    role: 'ai',
    content: <AssistantTurn message={message} />,
  };
}

function resetAgentConversation(conversationId: string) {
  return fetch('/api/agent/reset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId }),
  }).catch(() => undefined);
}

// ---- App ----

function App() {
  const { t, locale, toggleLocale } = useI18n();
  const [inputValue, setInputValue] = useState('');
  const [phase, setPhase] = useState<AndroidCastPhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState(() => translate('app.phase.ready'));
  const [session, setSession] = useState<AndroidCastSession>();
  const [deviceInfo, setDeviceInfo] = useState<AndroidCastDeviceInfo>();
  const [devices, setDevices] = useState<DeviceListEntry[]>([]);
  const [selectedDeviceSerial, setSelectedDeviceSerial] = useState<string>();
  const [videoSize, setVideoSize] = useState<AndroidCastVideoSize>();
  const [serverLogs, setServerLogs] = useState<string[]>([]);
  const [castError, setCastError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [assistantWidth, setAssistantWidth] = useState(DEFAULT_ASSISTANT_WIDTH);
  const [assistantMaxWidth, setAssistantMaxWidth] = useState(DEFAULT_ASSISTANT_WIDTH);
  const [isResizingAssistant, setIsResizingAssistant] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isPhonePaneCollapsed, setIsPhonePaneCollapsed] = useState(false);
  const [providerConfig, setProviderConfig] = useState<AgentProviderConfig>(() =>
    loadAgentProviderConfig(),
  );

  // ---- 多会话状态 ----
  const [initialConversations] = useState(createInitialConversations);
  const [conversations, setConversations] = useState<ConversationData[]>(
    initialConversations.conversations,
  );
  const [activeKey, setActiveKey] = useState(initialConversations.activeKey);
  const [renameTarget, setRenameTarget] = useState<ConversationData | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsModel, setSettingsModel] = useState(providerConfig.model);
  const [settingsApproval, setSettingsApproval] = useState<ApprovalMode>(providerConfig.approval);
  const [agentPrompts, setAgentPrompts] = useState<PromptTemplate[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'memories'>('chats');
  const [memoryItems, setMemoryItems] = useState<MemoryListItem[]>([]);
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | undefined>(undefined);
  const [reviewMemory, setReviewMemory] = useState<Memory | undefined>(undefined);
  const activeConv = useMemo(
    () => conversations.find((c) => c.key === activeKey) ?? conversations[0],
    [conversations, activeKey],
  );

  const hasCustomizedAssistantWidthRef = useRef(false);
  const shellRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<AndroidCastSession | null>(null);
  const historyLoadedRef = useRef<Set<string>>(new Set());
  const support = useMemo(() => getAndroidCastSupport(), []);

  const agentProvider = useMemo(() => createPiAgentProvider(providerConfig), [providerConfig]);
  const agentRun = useAgentRun({
    provider: agentProvider,
    conversationId: activeKey,
    deviceSerial: session?.device.serial,
  });

  const recorder = useMemoryRecorder({
    getSerial: () => sessionRef.current?.device.serial,
    getVideoSize: () => sessionRef.current?.videoSize,
    onError: (message) => {
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    },
  });
  const recordingActive = recorder.status.active;
  const agentRecording = useAgentRecording(activeKey, {
    onError: (message) => {
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    },
  });
  const agentRecordingActive = agentRecording.status.active;

  // 同步 agentRun 产出到当前会话（按 key 覆盖，支持流式更新）
  useEffect(() => {
    if (agentRun.messages.length === 0) return;

    setConversations((prev) =>
      prev.map((c) => {
        if (c.key !== activeKey) return c;

        const runMessages = agentRun.messages.map(formatAgentMessage);
        const byKey = new Map(c.history.map((m) => [m.key, m]));
        const order = c.history.map((m) => m.key);
        let changed = false;
        for (const message of runMessages) {
          if (!byKey.has(message.key)) order.push(message.key);
          byKey.set(message.key, message);
          changed = true;
        }
        if (!changed) return c;

        const history = order.map((key) => byKey.get(key)).filter(Boolean) as ReviewMessage[];
        return { ...c, history };
      }),
    );
  }, [agentRun.messages, activeKey]);

  // 显示消息 = 当前会话历史 + intro
  const messages = useMemo(() => {
    const intro: ReviewMessage = { key: 'intro', role: 'ai', content: t('app.intro') };
    return [intro, ...(activeConv?.history ?? [])];
  }, [activeConv?.history, t]);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  // 会话列表持久化（只存元信息，历史从服务端 pi session 恢复）
  useEffect(() => {
    saveConversationStore({
      activeKey,
      items: conversations.map(({ key, label, createdAt }) => ({ key, label, createdAt })),
    });
  }, [conversations, activeKey]);

  // 切换/首次加载会话时从服务端恢复历史
  const loadConversationHistory = useCallback(async (key: string) => {
    if (historyLoadedRef.current.has(key)) return;
    historyLoadedRef.current.add(key);
    const history = await fetchConversationHistory(key);
    if (history.length === 0) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.key === key && c.history.length === 0
          ? { ...c, history: history.map(formatAgentMessage) }
          : c,
      ),
    );
  }, []);

  useEffect(() => {
    void loadConversationHistory(activeKey);
  }, [activeKey, loadConversationHistory]);

  // auto-scroll: max 4 server logs
  const MAX_SERVER_LOGS = 4;

  // ---- 会话操作 ----

  const handleNewConversation = useCallback(() => {
    agentRun.reset();
    const conv = createConversation();
    historyLoadedRef.current.add(conv.key);
    setConversations((prev) => [...prev, conv]);
    setActiveKey(conv.key);
  }, [agentRun]);

  const handleActiveChange = useCallback(
    (key: string) => {
      if (key === activeKey) return;
      agentRun.reset();
      setActiveKey(key);
    },
    [activeKey, agentRun],
  );

  const handleRenameStart = useCallback((conv: ConversationData) => {
    setRenameTarget(conv);
    setRenameValue(conv.label);
  }, []);

  const handleRenameConfirm = useCallback(() => {
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;

    setConversations((prev) =>
      prev.map((c) => (c.key === renameTarget.key ? { ...c, label: trimmed } : c)),
    );
    setRenameTarget(null);
    setRenameValue('');
  }, [renameTarget, renameValue]);

  const handleDeleteConversation = useCallback(
    (conv: ConversationData) => {
      void resetAgentConversation(conv.key);
      historyLoadedRef.current.delete(conv.key);

      setConversations((prev) => {
        const next = prev.filter((c) => c.key !== conv.key);
        if (next.length === 0) {
          // 至少要有一个会话
          const fresh = createConversation();
          historyLoadedRef.current.add(fresh.key);
          return [fresh];
        }
        return next;
      });

      if (activeKey === conv.key) {
        agentRun.reset();
        setConversations((prev) => {
          setActiveKey(prev[0]!.key);
          return prev;
        });
      }
    },
    [activeKey, agentRun],
  );

  const handleSubmitMessage = useCallback(
    (value: string) => {
      const content = value.trim();
      if (!content) return;

      // 内置 /clear 命令：清空当前会话消息
      if (content === '/clear') {
        agentRun.reset();
        void resetAgentConversation(activeKey);
        setConversations((prev) =>
          prev.map((c) => (c.key === activeKey ? { ...c, history: [] } : c)),
        );
        return;
      }

      setConversations((prev) =>
        prev.map((c) =>
          c.key === activeKey && c.label === DEFAULT_CONVERSATION_LABEL && c.history.length === 0
            ? { ...c, label: deriveConversationTitle(content) }
            : c,
        ),
      );

      void agentRun.submit(content);
      setInputValue('');
    },
    [agentRun, activeKey],
  );

  const handleProviderConfigChange = useCallback((config: AgentProviderConfig) => {
    const nextConfig = normalizeAgentProviderConfig(config);
    saveAgentProviderConfig(nextConfig);
    setProviderConfig(nextConfig);
  }, []);

  // ---- 侧栏菜单 ----

  const conversationMenu = useCallback(
    (conv: ConversationItemType) => ({
      items: [
        {
          key: 'rename',
          label: t('app.menu.rename'),
          icon: <EditOutlined />,
          onClick: () => {
            const found = conversations.find((c) => c.key === conv.key);
            if (found) handleRenameStart(found);
          },
        },
        {
          key: 'delete',
          label: t('app.menu.delete'),
          icon: <DeleteOutlined />,
          danger: true,
          onClick: () => handleDeleteConversation(conv as unknown as ConversationData),
        },
      ],
    }),
    [conversations, handleRenameStart, handleDeleteConversation, t],
  );

  const conversationItems: ConversationItemType[] = useMemo(
    () =>
      conversations.map((c) => ({
        key: c.key,
        label: c.label === DEFAULT_CONVERSATION_LABEL ? t('app.newChat') : c.label,
        icon: <MessageOutlined />,
      })),
    [conversations, t],
  );

  // ---- 加载 pi slash 命令与可用模型 ----

  useEffect(() => {
    let cancelled = false;

    void fetch('/api/agent/prompts')
      .then((response) => (response.ok ? response.json() : undefined))
      .then((payload?: { ok?: boolean; prompts?: PromptTemplate[] }) => {
        if (cancelled || !payload?.ok || !Array.isArray(payload.prompts)) return;
        setAgentPrompts(payload.prompts);
      })
      .catch(() => undefined);

    void fetch('/api/agent/models')
      .then((response) => (response.ok ? response.json() : undefined))
      .then((payload?: { ok?: boolean; models?: ModelOption[] }) => {
        if (cancelled || !payload?.ok || !Array.isArray(payload.models)) return;
        setAvailableModels(payload.models);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  // ---- 键盘快捷键 ----

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      const isCmd = event.metaKey || event.ctrlKey;
      const isOpt = event.altKey;

      // Cmd+B: 左边折叠（折叠会话侧栏）
      if (isCmd && !isOpt && event.key === 'b') {
        event.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
        return;
      }

      // Cmd+Opt+B: 右边折叠（折叠手机面板）
      if (isCmd && isOpt && event.key === 'b') {
        event.preventDefault();
        setIsPhonePaneCollapsed((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ---- 投屏生命周期 ----

  useEffect(() => {
    if (!support.supported) {
      setPhase('unsupported');
      setPhaseDetail(support.reason ?? translate('app.phase.unsupported'));
    }
  }, [support.reason, support.supported]);

  useEffect(() => {
    return () => {
      void sessionRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const syncAssistantWidthBounds = () => {
      const nextMaxWidth = getAssistantMaxWidth(shellRef.current);
      const nextDefaultWidth = getAssistantWidthForRatio(
        shellRef.current,
        DEFAULT_ASSISTANT_WIDTH_RATIO,
      );
      setAssistantMaxWidth(nextMaxWidth);
      setAssistantWidth((current) =>
        clampNumber(
          hasCustomizedAssistantWidthRef.current ? current : nextDefaultWidth,
          MIN_ASSISTANT_WIDTH,
          nextMaxWidth,
        ),
      );
    };

    syncAssistantWidthBounds();
    window.addEventListener('resize', syncAssistantWidthBounds);
    return () => {
      window.removeEventListener('resize', syncAssistantWidthBounds);
    };
  }, []);

  const updatePhase = (nextPhase: AndroidCastPhase, detail?: string) => {
    setPhase(nextPhase);
    setPhaseDetail(detail ?? phaseLabel(nextPhase, t));
  };

  const refreshDevices = useCallback(async () => {
    try {
      const next = await listDevices();
      setDevices(next);
      setSelectedDeviceSerial((current) => {
        if (
          current &&
          next.some((device) => device.serial === current && device.state === 'device')
        ) {
          return current;
        }
        return next.find((device) => device.state === 'device')?.serial;
      });
      return next;
    } catch {
      setDevices([]);
      return [];
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const refreshMemories = useCallback(async () => {
    try {
      const memories = await listMemories();
      const items = await Promise.all(
        memories.map(async (memory) => {
          const runs = await listMemoryRuns(memory.id).catch(() => []);
          return { memory, lastRun: runs[0] };
        }),
      );
      setMemoryItems(items);
    } catch {
      setMemoryItems([]);
    }
  }, []);

  useEffect(() => {
    if (sidebarTab !== 'memories') return;
    void refreshMemories();
  }, [sidebarTab, refreshMemories]);

  const reviewedMemoryIdsRef = useRef<Set<string>>(new Set());
  const manualSavedId = recorder.status.lastSaved?.id;
  const agentSavedId = agentRecording.status.lastSaved?.id;
  useEffect(() => {
    for (const id of [manualSavedId, agentSavedId]) {
      if (!id || reviewedMemoryIdsRef.current.has(id)) continue;
      reviewedMemoryIdsRef.current.add(id);
      void getMemory(id)
        .then((memory) => setReviewMemory(memory))
        .catch(() => undefined);
      return;
    }
  }, [manualSavedId, agentSavedId]);

  const handleReviewConfirm = () => {
    setReviewMemory(undefined);
    void refreshMemories();
  };

  const handleReviewDiscard = () => {
    const id = reviewMemory?.id;
    setReviewMemory(undefined);
    if (!id) return;
    void deleteMemoryApi(id)
      .catch(() => undefined)
      .then(() => refreshMemories());
  };

  const handleCastToggle = async () => {
    if (sessionRef.current) {
      if (recorder.status.active) {
        void recorder.stop();
      }
      const activeSession = sessionRef.current;
      sessionRef.current = null;
      setSession(undefined);
      setDeviceInfo(undefined);
      setVideoSize(undefined);
      updatePhase('idle', translate('app.phase.disconnected'));
      await activeSession.close();
      void refreshDevices();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsConnecting(true);
    setCastError('');
    setServerLogs([]);

    try {
      await refreshDevices();
      const nextSession = await startAndroidCast({
        canvas,
        deviceSerial: selectedDeviceSerial,
        onPhaseChange: updatePhase,
        onVideoSizeChange: setVideoSize,
        onServerLog: (line) => {
          setServerLogs((current) => [line, ...current].slice(0, MAX_SERVER_LOGS));
        },
      });

      sessionRef.current = nextSession;
      setSession(nextSession);
      setDeviceInfo(nextSession.device);
      setVideoSize(nextSession.videoSize);
      setSelectedDeviceSerial(nextSession.device.serial);
      void refreshDevices();
    } catch (error) {
      const message = formatAndroidCastError(error);
      setCastError(message);
      updatePhase('error', message);
    } finally {
      setIsConnecting(false);
    }
  };

  const handlePointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;

    event.preventDefault();
    event.stopPropagation();
    // Source lock: while an agent recording is running the phone belongs to the agent.
    if (agentRecordingActive) return;
    void activeSession.injectPointerEvent(event.nativeEvent, event.currentTarget).catch((error) => {
      const message = formatAndroidCastError(error);
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    });

    if (recorder.status.active) {
      const pointerType = event.type;
      if (
        pointerType === 'pointerdown' ||
        pointerType === 'pointermove' ||
        pointerType === 'pointerup' ||
        pointerType === 'pointercancel'
      ) {
        const { pointerX, pointerY } = mapPointerToVideo(
          event.nativeEvent,
          event.currentTarget.getBoundingClientRect(),
          activeSession.videoSize,
        );
        recorder.recordPointer({
          type: pointerType,
          point: { x: pointerX, y: pointerY },
          timeStamp: event.nativeEvent.timeStamp,
        });
      }
    }
  };

  const handleNavKey = (key: AndroidNavKey) => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    if (agentRecordingActive) return;

    void activeSession.injectKey(key).catch((error) => {
      const message = formatAndroidCastError(error);
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    });
    recorder.recordKey(key);
  };

  const handleRecordText = (text: string) => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    if (agentRecordingActive) return;

    void activeSession.injectText(text).catch((error) => {
      const message = formatAndroidCastError(error);
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    });
    recorder.recordText(text);
  };

  const updateAssistantWidthFromPointer = (clientX: number) => {
    const shell = shellRef.current;
    if (!shell) return;

    const shellRect = shell.getBoundingClientRect();
    const shellStyle = getComputedStyle(shell);
    const shellPaddingLeft = Number.parseFloat(shellStyle.paddingLeft) || 0;
    const sidebarWidthStr = shellStyle.getPropertyValue('--sidebar-width').trim();
    const actualSidebarWidth = Number.parseInt(sidebarWidthStr, 10) || 44;
    const offsetX = clientX - shellRect.left - shellPaddingLeft - actualSidebarWidth;
    setAssistantWidth(clampNumber(offsetX, MIN_ASSISTANT_WIDTH, assistantMaxWidth));
  };

  const handleAssistantResizeStart = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    hasCustomizedAssistantWidthRef.current = true;
    setIsResizingAssistant(true);
    updateAssistantWidthFromPointer(event.clientX);
  };

  const handleAssistantResizeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isResizingAssistant) return;
    updateAssistantWidthFromPointer(event.clientX);
  };

  const handleAssistantResizeEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsResizingAssistant(false);
  };

  const handleAssistantResizeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      hasCustomizedAssistantWidthRef.current = true;
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      setAssistantWidth((current) =>
        clampNumber(
          current + direction * ASSISTANT_WIDTH_STEP,
          MIN_ASSISTANT_WIDTH,
          assistantMaxWidth,
        ),
      );
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      hasCustomizedAssistantWidthRef.current = true;
      setAssistantWidth(event.key === 'Home' ? MIN_ASSISTANT_WIDTH : assistantMaxWidth);
    }
  };

  const modelOptions = useMemo(() => {
    const options = availableModels.map((model) => ({
      value: model.id,
      label: model.name && model.name !== model.id ? `${model.id} · ${model.name}` : model.id,
    }));
    if (providerConfig.model && !options.some((option) => option.value === providerConfig.model)) {
      options.unshift({ value: providerConfig.model, label: providerConfig.model });
    }
    return options;
  }, [availableModels, providerConfig.model]);

  const checks = [
    {
      label: 'ADB',
      value: session ? 'authorized' : phaseLabel(phase, t),
      ok: Boolean(session),
    },
    {
      label: 'Screen stream',
      value: videoSize ? `${videoSize.width}x${videoSize.height}` : 'waiting',
      ok: phase === 'streaming',
    },
    {
      label: 'WebCodecs',
      value: support.webCodecs ? 'enabled' : 'missing',
      ok: support.webCodecs,
    },
  ];

  const connectedLabel = deviceInfo
    ? `${deviceInfo.manufacturer ?? 'Android'} ${deviceInfo.model ?? deviceInfo.name}`
    : 'Android USB';
  const shellStyle = {
    '--assistant-width': `${assistantWidth}px`,
    '--sidebar-width': isSidebarCollapsed ? `${COLLAPSED_RAIL_WIDTH}px` : `${SIDEBAR_WIDTH}px`,
    // 右侧手机区比左侧对话区窄 20%（1fr : 0.667fr -> 40% : 60%）
    '--phone-width': isPhonePaneCollapsed ? `${COLLAPSED_RAIL_WIDTH}px` : 'minmax(320px, 0.667fr)',
  } as CSSProperties;

  const resetAssistantWidth = () => {
    const nextMaxWidth = getAssistantMaxWidth(shellRef.current);
    const nextDefaultWidth = getAssistantWidthForRatio(
      shellRef.current,
      DEFAULT_ASSISTANT_WIDTH_RATIO,
    );
    hasCustomizedAssistantWidthRef.current = false;
    setAssistantMaxWidth(nextMaxWidth);
    setAssistantWidth(clampNumber(nextDefaultWidth, MIN_ASSISTANT_WIDTH, nextMaxWidth));
  };

  return (
    <ConfigProvider
      locale={locale === 'zh' ? zhCN : enUS}
      theme={{
        token: {
          colorPrimary: '#18b47d',
          colorInfo: '#2878d8',
          colorSuccess: '#18b47d',
          colorWarning: '#d1841f',
          colorBgLayout: '#f5f8fb',
          colorBgContainer: '#ffffff',
          colorBorder: 'rgba(25, 68, 54, 0.16)',
          colorText: '#18201d',
          colorTextSecondary: 'rgba(24, 32, 29, 0.66)',
          borderRadius: 10,
          fontFamily:
            'Avenir Next, Avenir, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
        },
      }}
    >
      <XProvider>
        <main
          ref={shellRef}
          className={`review-shell${isResizingAssistant ? ' is-resizing' : ''}`}
          style={shellStyle}
        >
          {/* 左侧会话侧栏 */}
          <aside
            className={`conversations-sidebar${isSidebarCollapsed ? ' is-collapsed' : ''}`}
            aria-label={t('app.sidebarAria')}
          >
            <div className="sidebar-header">
              <span className="brand" title="OpenMob">
                <img className="brand-logo" src="./logo.svg" alt="" aria-hidden />
                {!isSidebarCollapsed ? <strong>OpenMob</strong> : null}
              </span>
            </div>

            {!isSidebarCollapsed ? (
              <div className="sidebar-tabs" role="tablist" aria-label={t('app.sidebarViews')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'chats'}
                  className={`sidebar-tab${sidebarTab === 'chats' ? ' is-active' : ''}`}
                  onClick={() => setSidebarTab('chats')}
                >
                  {t('app.tabChats')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'memories'}
                  className={`sidebar-tab${sidebarTab === 'memories' ? ' is-active' : ''}`}
                  onClick={() => setSidebarTab('memories')}
                >
                  {t('app.tabMemories')}
                </button>
              </div>
            ) : null}

            {sidebarTab === 'chats' ? (
              <Tooltip title={isSidebarCollapsed ? t('app.newConversation') : undefined}>
                <button
                  type="button"
                  className={`new-thread-btn${isSidebarCollapsed ? ' is-rail' : ''}`}
                  aria-label={t('app.newConversation')}
                  onClick={handleNewConversation}
                >
                  <PlusOutlined />
                  {!isSidebarCollapsed ? <span>{t('app.newChat')}</span> : null}
                </button>
              </Tooltip>
            ) : null}

            <div className="sidebar-content">
              {sidebarTab === 'chats' ? (
                <Conversations
                  className="conversations-list"
                  items={conversationItems}
                  activeKey={activeKey}
                  onActiveChange={handleActiveChange}
                  menu={conversationMenu}
                />
              ) : (
                <MemoryList
                  items={memoryItems}
                  activeId={selectedMemoryId}
                  collapsed={isSidebarCollapsed}
                  onSelect={(memoryId) => setSelectedMemoryId(memoryId)}
                />
              )}
            </div>

            <div className="sidebar-footer">
              <div className="sidebar-footer-row">
                <Tooltip title={t('app.switchLanguage')}>
                  <button
                    type="button"
                    className="sidebar-setting-btn"
                    aria-label={t('app.switchLanguage')}
                    onClick={toggleLocale}
                  >
                    <TranslationOutlined />
                  </button>
                </Tooltip>
                {!isSidebarCollapsed ? <span>{t('app.switchLanguageHint')}</span> : null}
              </div>
              <div className="sidebar-footer-row">
                <Tooltip title={t('app.settings')}>
                  <button
                    type="button"
                    className="sidebar-setting-btn"
                    aria-label={t('app.openSettings')}
                    onClick={() => setSettingsOpen(true)}
                  >
                    <SettingOutlined />
                  </button>
                </Tooltip>
                {!isSidebarCollapsed ? <span>{t('app.settings')}</span> : null}
              </div>
            </div>
          </aside>

          {sidebarTab === 'memories' ? (
            selectedMemoryId ? (
              <MemoryDetail
                key={selectedMemoryId}
                memoryId={selectedMemoryId}
                onBack={() => setSelectedMemoryId(undefined)}
                onChanged={() => void refreshMemories()}
                onRerecord={() => {
                  if (!agentRecordingActive) void recorder.start();
                }}
              />
            ) : (
              <section className="assistant-pane memory-pane" aria-label={t('memory.detailAria')}>
                <div className="memory-placeholder">
                  <h1>{t('app.memoryPlaceholderTitle')}</h1>
                  <p>{t('app.memoryPlaceholderBody')}</p>
                </div>
              </section>
            )
          ) : (
            <AgentConversation
              inputValue={inputValue}
              messages={messages}
              onCancel={agentRun.cancel}
              onInputChange={setInputValue}
              onNewConversation={handleNewConversation}
              onRenameTitle={() => activeConv && handleRenameStart(activeConv)}
              onSubmit={handleSubmitMessage}
              onRespondApproval={agentRun.respondApproval}
              onTogglePhonePane={() => setIsPhonePaneCollapsed(!isPhonePaneCollapsed)}
              onToggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              pendingApproval={agentRun.pendingApproval}
              phonePaneCollapsed={isPhonePaneCollapsed}
              prompts={agentPrompts}
              runStatus={agentRun.status}
              sidebarCollapsed={isSidebarCollapsed}
              title={
                activeConv?.label === DEFAULT_CONVERSATION_LABEL
                  ? t('app.defaultConversation')
                  : activeConv?.label
              }
              inputDisabled={recordingActive}
              agentRecording={{
                active: agentRecording.status.active,
                busy: agentRecording.status.busy,
                stepCount: agentRecording.status.stepCount,
                startDisabled: recordingActive,
                lastSaved: agentRecording.status.lastSaved,
              }}
              onStartAgentRecording={() => {
                if (!recordingActive) void agentRecording.start();
              }}
              onStopAgentRecording={() => void agentRecording.stop()}
              onDiscardAgentRecording={() => void agentRecording.discard()}
            />
          )}

          <button
            type="button"
            role="separator"
            className={`conversation-resizer${isResizingAssistant ? ' is-dragging' : ''}`}
            aria-label={t('app.resizer')}
            aria-orientation="vertical"
            aria-valuemin={MIN_ASSISTANT_WIDTH}
            aria-valuemax={Math.round(assistantMaxWidth)}
            aria-valuenow={assistantWidth}
            onDoubleClick={resetAssistantWidth}
            onKeyDown={handleAssistantResizeKeyDown}
            onPointerCancel={handleAssistantResizeEnd}
            onPointerDown={handleAssistantResizeStart}
            onPointerMove={handleAssistantResizeMove}
            onPointerUp={handleAssistantResizeEnd}
          />

          {isPhonePaneCollapsed ? (
            <aside className="target-pane is-collapsed" aria-label={t('app.phonePane')}>
              <Tooltip title={t('app.phonePanelTitle', { phase: phaseLabel(phase, t) })}>
                <span className={`rail-indicator${session ? ' is-live' : ''}`}>
                  <MobileOutlined />
                </span>
              </Tooltip>
            </aside>
          ) : (
            <PhoneStage
              canvasRef={canvasRef}
              castError={castError}
              checks={checks}
              connectedLabel={connectedLabel}
              deviceInfo={deviceInfo}
              devices={devices}
              isConnecting={isConnecting}
              onCastToggle={handleCastToggle}
              onClearCastError={() => setCastError('')}
              onDiscardRecording={() => void recorder.discard()}
              onNavKey={handleNavKey}
              onPointer={handlePointer}
              onRecordText={handleRecordText}
              onSelectDevice={setSelectedDeviceSerial}
              onStartRecording={() => {
                if (!agentRecordingActive) void recorder.start();
              }}
              onStopRecording={() => void recorder.stop()}
              phase={phase}
              phaseDetail={phaseDetail}
              recording={{
                active: recorder.status.active,
                busy: recorder.status.busy,
                stepCount: recorder.status.stepCount,
                startedAt: recorder.status.startedAt,
                startDisabled: agentRecordingActive,
                lastSaved: recorder.status.lastSaved,
              }}
              selectedDeviceSerial={selectedDeviceSerial}
              serverLogs={serverLogs}
              session={session}
              support={support}
              videoSize={videoSize}
            />
          )}
        </main>
      </XProvider>

      <RecordingReviewModal
        memory={reviewMemory}
        onConfirm={handleReviewConfirm}
        onDiscard={handleReviewDiscard}
      />

      {/* 重命名弹窗 */}
      <Modal
        title={t('app.renameConversation')}
        open={renameTarget !== null}
        onOk={handleRenameConfirm}
        onCancel={() => {
          setRenameTarget(null);
          setRenameValue('');
        }}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPressEnter={handleRenameConfirm}
          placeholder={t('app.renamePlaceholder')}
          autoFocus
        />
      </Modal>

      {/* 设置弹窗 */}
      <Modal
        title={t('app.settingsTitle')}
        open={settingsOpen}
        onOk={() => {
          handleProviderConfigChange({
            ...providerConfig,
            model: settingsModel.trim() || getDefaultAgentProviderModel(providerConfig.kind),
            approval: settingsApproval,
          });
          setSettingsOpen(false);
        }}
        onCancel={() => {
          setSettingsModel(providerConfig.model);
          setSettingsApproval(providerConfig.approval);
          setSettingsOpen(false);
        }}
        afterOpenChange={(open) => {
          if (!open) return;
          setSettingsModel(providerConfig.model);
          setSettingsApproval(providerConfig.approval);
        }}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
          <label className="provider-label" style={{ margin: 0 }} htmlFor="agent-model">
            {t('app.model')}
          </label>
          <Select
            id="agent-model"
            aria-label="AI model"
            showSearch
            optionFilterProp="value"
            placeholder={DEFAULT_AGENT_PROVIDER_CONFIG.model}
            value={settingsModel || undefined}
            options={modelOptions}
            onChange={(value: string) => setSettingsModel(value)}
            notFoundContent={t('app.modelPlaceholder')}
          />
          <span style={{ color: 'var(--color-text-soft)', fontSize: 12, lineHeight: 1.5 }}>
            {t('app.modelHint')}
          </span>
          <label className="provider-label" style={{ margin: 0 }} htmlFor="agent-approval">
            {t('app.approval')}
          </label>
          <Select
            id="agent-approval"
            aria-label="Approval mode"
            value={settingsApproval}
            options={APPROVAL_MODES.map((mode) => ({
              value: mode,
              label: t(APPROVAL_LABEL_KEYS[mode]),
            }))}
            onChange={(value: ApprovalMode) => setSettingsApproval(value)}
          />
          <span style={{ color: 'var(--color-text-soft)', fontSize: 12, lineHeight: 1.5 }}>
            {t('app.approvalHint')}
          </span>
        </div>
      </Modal>
    </ConfigProvider>
  );
}

export default App;

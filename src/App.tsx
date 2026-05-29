import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudSyncOutlined,
  DeleteOutlined,
  EditOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
} from '@ant-design/icons';
import { Conversations } from '@ant-design/x';
import type { ConversationItemType } from '@ant-design/x';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, Input, Modal, Tag, Tooltip } from 'antd';
import type { AgentMessage } from '@/agent/types';
import { captureAgentObservation } from '@/agent/observations';
import {
  DEFAULT_AGENT_PROVIDER_CONFIG,
  getDefaultAgentProviderModel,
  loadAgentProviderConfig,
  saveAgentProviderConfig,
} from '@/agent/providers/config';
import type { AgentProviderConfig } from '@/agent/providers/config';
import type { PiPromptResponse } from '@/agent/providers/electron';
import { createElectronAgentProvider } from '@/agent/providers/electron';
import { AgentConversation } from '@/components/AgentConversation';
import type { PiPromptTemplate, ReviewMessage } from '@/components/AgentConversation';
import { PhoneStage, phaseCopy } from '@/components/PhoneStage';
import { useAgentRun } from '@/hooks/useAgentRun';
import {
  formatAndroidCastError,
  getAndroidCastSupport,
  startAndroidCast,
} from '@/services/androidCast';
import type {
  AndroidCastDeviceInfo,
  AndroidCastPhase,
  AndroidCastSession,
  AndroidCastVideoSize,
} from '@/services/androidCast';
import { executePhoneToolCall } from '@/services/phoneControl';
import './App.scss';

// ---- 常量 ----

const initialMessages: ReviewMessage[] = [
  {
    key: 'intro',
    role: 'ai',
    content:
      '先连接一台开启 USB 调试的 Android 手机。右侧会把真实屏幕投到浏览器 canvas，我会持续检查视觉状态、控件可点击性和控制台异常。',
  },
];

const DEFAULT_ASSISTANT_WIDTH = 420;
const DEFAULT_ASSISTANT_WIDTH_RATIO = 0.5;
const MIN_ASSISTANT_WIDTH = 300;
const ASSISTANT_WIDTH_STEP = 24;
const MIN_TARGET_WIDTH_RATIO = 0.3;
const RESIZER_WIDTH = 8;
const SHELL_COLUMN_GAP = 12;
const SIDEBAR_WIDTH = 220;
const SIDEBAR_SNAP = 1;

const TYPING_ANIMATION = { effect: 'typing' as const, step: 3, interval: 20 };

// ---- 会话类型 ----

interface ConversationData {
  key: string;
  label: string;
  history: ReviewMessage[];
  createdAt: number;
}

function createConversation(label?: string): ConversationData {
  return {
    key: `conv-${crypto.randomUUID()}`,
    label: label ?? '新对话',
    history: [],
    createdAt: Date.now(),
  };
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
  return contentWidth - RESIZER_WIDTH - SHELL_COLUMN_GAP * gapCount - SIDEBAR_WIDTH;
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

function formatAgentMessage(message: AgentMessage): ReviewMessage {
  if (message.kind === 'tool-call') {
    const actionLabel = message.toolCall.name === 'listApps' ? 'ADB 操作' : '手机操作';
    return {
      key: message.id,
      role: 'ai',
      content: `计划执行${actionLabel}：${message.toolCall.name}`,
    };
  }

  if (message.kind === 'tool-result') {
    return {
      key: message.id,
      role: 'ai',
      content: message.result.error
        ? `${message.result.summary}：${message.result.error}`
        : message.result.summary,
    };
  }

  const base: ReviewMessage = {
    key: message.id,
    role: message.role === 'user' ? 'user' : 'ai',
    content: message.content,
  };

  if (message.role === 'assistant' && message.kind === 'text') {
    return { ...base, typing: TYPING_ANIMATION };
  }

  return base;
}

// ---- App ----

function App() {
  const [inputValue, setInputValue] = useState('');
  const [phase, setPhase] = useState<AndroidCastPhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState('准备连接 Android 设备');
  const [session, setSession] = useState<AndroidCastSession>();
  const [deviceInfo, setDeviceInfo] = useState<AndroidCastDeviceInfo>();
  const [videoSize, setVideoSize] = useState<AndroidCastVideoSize>();
  const [serverLogs, setServerLogs] = useState<string[]>([]);
  const [castError, setCastError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [assistantWidth, setAssistantWidth] = useState(DEFAULT_ASSISTANT_WIDTH);
  const [assistantMaxWidth, setAssistantMaxWidth] = useState(DEFAULT_ASSISTANT_WIDTH);
  const [isResizingAssistant, setIsResizingAssistant] = useState(false);
  const [isCastSideCollapsed, setIsCastSideCollapsed] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isPhonePaneCollapsed, setIsPhonePaneCollapsed] = useState(false);
  const [providerConfig, setProviderConfig] = useState<AgentProviderConfig>(() =>
    loadAgentProviderConfig(),
  );
  const [piPrompts, setPiPrompts] = useState<PiPromptTemplate[]>([]);

  // ---- 多会话状态 ----
  const [conversations, setConversations] = useState<ConversationData[]>([createConversation()]);
  const [activeKey, setActiveKey] = useState(conversations[0].key);
  const [renameTarget, setRenameTarget] = useState<ConversationData | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const activeConv = useMemo(
    () => conversations.find((c) => c.key === activeKey) ?? conversations[0],
    [conversations, activeKey],
  );

  const hasCustomizedAssistantWidthRef = useRef(false);
  const shellRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<AndroidCastSession | null>(null);
  const support = useMemo(() => getAndroidCastSupport(), []);

  const agentProvider = useMemo(
    () => createElectronAgentProvider(providerConfig),
    [providerConfig],
  );
  const executeAgentTool = useCallback(
    (toolCall: Parameters<typeof executePhoneToolCall>[0]) =>
      executePhoneToolCall(toolCall, {
        castSession: sessionRef.current ?? undefined,
        target: canvasRef.current ?? undefined,
      }),
    [],
  );
  const getAgentObservation = useCallback(
    () =>
      captureAgentObservation({
        connected: Boolean(sessionRef.current),
        canvas: canvasRef.current,
        deviceInfo,
        videoSize,
        recentLogs: serverLogs,
      }),
    [deviceInfo, serverLogs, videoSize],
  );
  const agentRun = useAgentRun({
    provider: agentProvider,
    executeTool: executeAgentTool,
    getObservation: getAgentObservation,
  });

  // 同步 agentRun 产出到当前会话
  useEffect(() => {
    if (agentRun.messages.length === 0) return;

    setConversations((prev) =>
      prev.map((c) => {
        if (c.key !== activeKey) return c;

        const runMessages = agentRun.messages.map(formatAgentMessage);
        // 去重：已有相同 key 的消息不重复添加
        const existingKeys = new Set(c.history.map((m) => m.key));
        const newMessages = runMessages.filter((m) => !existingKeys.has(m.key));
        if (newMessages.length === 0) return c;

        return { ...c, history: [...c.history, ...newMessages] };
      }),
    );
  }, [agentRun.messages, activeKey]);

  // 显示消息 = 当前会话历史 + intro
  const messages = useMemo(() => {
    return [...initialMessages, ...(activeConv?.history ?? [])];
  }, [activeConv?.history]);

  // auto-scroll: max 4 server logs
  const MAX_SERVER_LOGS = 4;

  // ---- 会话操作 ----

  const handleNewConversation = useCallback(() => {
    agentRun.reset();
    const conv = createConversation();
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
      setConversations((prev) => {
        const next = prev.filter((c) => c.key !== conv.key);
        if (next.length === 0) {
          // 至少要有一个会话
          return [createConversation()];
        }
        return next;
      });

      if (activeKey === conv.key) {
        agentRun.reset();
        setConversations((prev) => {
          setActiveKey(prev[0].key);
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
        setConversations((prev) =>
          prev.map((c) => (c.key === activeKey ? { ...c, history: [] } : c)),
        );
        return;
      }

      void agentRun.submit(content);
      setInputValue('');
    },
    [agentRun, activeKey],
  );

  const handleProviderConfigChange = useCallback((config: AgentProviderConfig) => {
    const nextConfig = {
      ...DEFAULT_AGENT_PROVIDER_CONFIG,
      ...config,
      model: config.model.trim() || getDefaultAgentProviderModel(config.kind),
    };
    saveAgentProviderConfig(nextConfig);
    setProviderConfig(nextConfig);
  }, []);

  // ---- 侧栏菜单 ----

  const conversationMenu = useCallback(
    (conv: ConversationItemType) => ({
      items: [
        {
          key: 'rename',
          label: '重命名',
          icon: <EditOutlined />,
          onClick: () => {
            const found = conversations.find((c) => c.key === conv.key);
            if (found) handleRenameStart(found);
          },
        },
        {
          key: 'delete',
          label: '删除',
          icon: <DeleteOutlined />,
          danger: true,
          onClick: () => handleDeleteConversation(conv as unknown as ConversationData),
        },
      ],
    }),
    [conversations, handleRenameStart, handleDeleteConversation],
  );

  const conversationItems: ConversationItemType[] = useMemo(
    () =>
      conversations.map((c) => ({
        key: c.key,
        label: c.label,
        icon: <MessageOutlined />,
      })),
    [conversations],
  );

  // ---- 加载 pi slash 命令 ----

  useEffect(() => {
    const bridge = window.openMobile;
    if (!bridge?.prompts) return;

    void bridge.prompts.list().then((result: PiPromptResponse) => {
      if (result?.ok && Array.isArray(result.prompts)) {
        setPiPrompts(result.prompts as PiPromptTemplate[]);
      }
    });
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
      setPhaseDetail(support.reason ?? '当前浏览器环境不支持 Android 投屏。');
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
    setPhaseDetail(detail ?? phaseCopy[nextPhase]);
  };

  const handleCastToggle = async () => {
    if (sessionRef.current) {
      const activeSession = sessionRef.current;
      sessionRef.current = null;
      setSession(undefined);
      setDeviceInfo(undefined);
      setVideoSize(undefined);
      updatePhase('idle', '已断开 Android 投屏');
      await activeSession.close();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsConnecting(true);
    setCastError('');
    setServerLogs([]);

    try {
      const nextSession = await startAndroidCast({
        canvas,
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
    void activeSession.injectPointerEvent(event.nativeEvent, event.currentTarget).catch((error) => {
      const message = formatAndroidCastError(error);
      setCastError(message);
      setServerLogs((current) => [message, ...current].slice(0, MAX_SERVER_LOGS));
    });
  };

  const updateAssistantWidthFromPointer = (clientX: number) => {
    const shell = shellRef.current;
    if (!shell) return;

    const shellRect = shell.getBoundingClientRect();
    const shellStyle = getComputedStyle(shell);
    const shellPaddingLeft = Number.parseFloat(shellStyle.paddingLeft) || 0;
    const offsetX = clientX - shellRect.left - shellPaddingLeft - SIDEBAR_WIDTH - SIDEBAR_SNAP;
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

  const checks = [
    {
      label: 'WebUSB',
      value: support.webUsb ? 'ready' : 'missing',
      ok: support.webUsb,
    },
    {
      label: 'ADB bridge',
      value: session ? 'authorized' : phaseCopy[phase],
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
    '--sidebar-collapsed': isSidebarCollapsed ? '0' : '1',
    '--phone-collapsed': isPhonePaneCollapsed ? '0' : '1',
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
          {/* 会话侧栏 */}
          <aside
            className={`conversations-sidebar${isSidebarCollapsed ? ' is-collapsed' : ''}`}
            aria-label="会话列表"
          >
            <div className="sidebar-toggle-bar">
              <Tooltip title={isSidebarCollapsed ? '展开会话栏 (⌘B)' : '折叠会话栏 (⌘B)'}>
                <button
                  type="button"
                  className="sidebar-toggle-btn"
                  aria-label={isSidebarCollapsed ? '展开会话栏' : '折叠会话栏'}
                  onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                >
                  {isSidebarCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                </button>
              </Tooltip>
            </div>
            <Conversations
              className="conversations-list"
              items={conversationItems}
              activeKey={activeKey}
              onActiveChange={handleActiveChange}
              menu={conversationMenu}
              creation={{
                label: '新建会话',
                onClick: handleNewConversation,
              }}
            />
          </aside>

          <AgentConversation
            inputValue={inputValue}
            messages={messages}
            onInputChange={setInputValue}
            onCancel={agentRun.cancel}
            onNewConversation={handleNewConversation}
            onProviderConfigChange={handleProviderConfigChange}
            onSubmit={handleSubmitMessage}
            prompts={piPrompts}
            providerConfig={providerConfig}
            runStatus={agentRun.status}
          />

          <button
            type="button"
            role="separator"
            className={`conversation-resizer${isResizingAssistant ? ' is-dragging' : ''}`}
            aria-label="调整左侧对话栏宽度"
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
            <div
              className="target-pane is-collapsed"
              aria-label="Connected phone browser projection"
            >
              <div className="target-pane-header-row">
                <div className="phone-floating-info">
                  <div className="floating-info-row">
                    <Tag icon={<CloudSyncOutlined />} color={session ? 'success' : 'default'}>
                      {phaseCopy[phase]}
                    </Tag>
                    <span className="floating-device-name">{connectedLabel}</span>
                  </div>
                  {deviceInfo?.androidVersion && (
                    <span className="floating-android-ver">
                      Android {deviceInfo.androidVersion}
                    </span>
                  )}
                </div>
                <Tooltip title="展开手机面板 (⌘⌥B)">
                  <button
                    type="button"
                    className="phone-pane-collapse-btn"
                    aria-label="展开手机面板"
                    onClick={() => setIsPhonePaneCollapsed(false)}
                  >
                    <MenuUnfoldOutlined />
                  </button>
                </Tooltip>
              </div>
            </div>
          ) : (
            <div className="target-pane-wrapper">
              <div className="target-pane-collapse-corner">
                <Tooltip title="折叠手机面板 (⌘⌥B)">
                  <button
                    type="button"
                    className="phone-pane-collapse-btn"
                    aria-label="折叠手机面板"
                    onClick={() => setIsPhonePaneCollapsed(true)}
                  >
                    <MenuFoldOutlined />
                  </button>
                </Tooltip>
              </div>
              <PhoneStage
                canvasRef={canvasRef}
                castError={castError}
                checks={checks}
                connectedLabel={connectedLabel}
                deviceInfo={deviceInfo}
                isCastSideCollapsed={isCastSideCollapsed}
                isConnecting={isConnecting}
                onCastSideCollapsedChange={setIsCastSideCollapsed}
                onCastToggle={handleCastToggle}
                onClearCastError={() => setCastError('')}
                onPointer={handlePointer}
                phase={phase}
                phaseDetail={phaseDetail}
                serverLogs={serverLogs}
                session={session}
                support={support}
                videoSize={videoSize}
              />
            </div>
          )}
        </main>
      </XProvider>

      {/* 重命名弹窗 */}
      <Modal
        title="重命名会话"
        open={renameTarget !== null}
        onOk={handleRenameConfirm}
        onCancel={() => {
          setRenameTarget(null);
          setRenameValue('');
        }}
        okText="确认"
        cancelText="取消"
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onPressEnter={handleRenameConfirm}
          placeholder="输入会话名称"
          autoFocus
        />
      </Modal>
    </ConfigProvider>
  );
}

export default App;

import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { XProvider } from '@ant-design/x';
import type { PromptsItemType } from '@ant-design/x';
import { ConfigProvider } from 'antd';
import type { AgentMessage } from '@/agent/types';
import { captureAgentObservation } from '@/agent/observations';
import { createCommandAgentProvider } from '@/agent/providers/command';
import {
  DEFAULT_AGENT_PROVIDER_CONFIG,
  getDefaultAgentProviderModel,
  loadAgentProviderConfig,
  saveAgentProviderConfig,
} from '@/agent/providers/config';
import type { AgentProviderConfig } from '@/agent/providers/config';
import { createElectronAgentProvider } from '@/agent/providers/electron';
import { AgentConversation } from '@/components/AgentConversation';
import type { ReviewMessage } from '@/components/AgentConversation';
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

const promptCopy: Record<string, string> = {
  inspect: '检查当前投屏页面的可访问性、布局和关键用户路径。',
  issue: '列出这台手机目标页面上最可能影响转化的三个问题。',
  action: '生成一组可执行的修复建议，并按优先级排序。',
};

const initialMessages: ReviewMessage[] = [
  {
    key: 'intro',
    role: 'ai',
    content:
      '先连接一台开启 USB 调试的 Android 手机。右侧会把真实屏幕投到浏览器 canvas，我会持续检查视觉状态、控件可点击性和控制台异常。',
  },
  {
    key: 'user-goal',
    role: 'user',
    content: '帮我检查登录后的订单详情页，确认它适合移动端发布。',
  },
  {
    key: 'audit',
    role: 'ai',
    content:
      '当前目标页可读性良好，但主按钮与风险提示距离过近。建议先处理底部操作区，再复查表单错误态和加载态。',
  },
];

const DEFAULT_ASSISTANT_WIDTH = 420;
const DEFAULT_ASSISTANT_WIDTH_RATIO = 0.5;
const MIN_ASSISTANT_WIDTH = 300;
const ASSISTANT_WIDTH_STEP = 24;
const MIN_TARGET_WIDTH_RATIO = 0.3;
const RESIZER_WIDTH = 8;
const SHELL_COLUMN_GAP = 12;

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
  return contentWidth - RESIZER_WIDTH - SHELL_COLUMN_GAP * 2;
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

  return {
    key: message.id,
    role: message.role === 'user' ? 'user' : 'ai',
    content: message.content,
  };
}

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
  const [providerConfig, setProviderConfig] = useState<AgentProviderConfig>(() =>
    loadAgentProviderConfig(),
  );
  const hasCustomizedAssistantWidthRef = useRef(false);
  const shellRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<AndroidCastSession | null>(null);
  const support = useMemo(() => getAndroidCastSupport(), []);
  const agentProvider = useMemo(
    () =>
      providerConfig.kind === 'openai' || providerConfig.kind === 'deepseek'
        ? createElectronAgentProvider(providerConfig)
        : createCommandAgentProvider(),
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
  const messages = useMemo(
    () => [...initialMessages, ...agentRun.messages.map(formatAgentMessage)],
    [agentRun.messages],
  );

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

  const submitMessage = (value: string) => {
    const content = value.trim();
    if (!content) return;

    void agentRun.submit(content);
    setInputValue('');
  };

  const handlePromptClick = ({ data }: { data: PromptsItemType }) => {
    submitMessage(
      promptCopy[data.key] ?? (typeof data.label === 'string' ? data.label : '开始审查'),
    );
  };

  const handleProviderConfigChange = (config: AgentProviderConfig) => {
    const nextConfig = {
      ...DEFAULT_AGENT_PROVIDER_CONFIG,
      ...config,
      model: config.model.trim() || getDefaultAgentProviderModel(config.kind),
    };
    saveAgentProviderConfig(nextConfig);
    setProviderConfig(nextConfig);
  };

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
          setServerLogs((current) => [line, ...current].slice(0, 4));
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
      setServerLogs((current) => [message, ...current].slice(0, 4));
    });
  };

  const updateAssistantWidthFromPointer = (clientX: number) => {
    const shell = shellRef.current;
    if (!shell) return;

    const shellRect = shell.getBoundingClientRect();
    const shellStyle = getComputedStyle(shell);
    const shellPaddingLeft = Number.parseFloat(shellStyle.paddingLeft) || 0;
    const nextWidth = clientX - shellRect.left - shellPaddingLeft;
    setAssistantWidth(clampNumber(nextWidth, MIN_ASSISTANT_WIDTH, assistantMaxWidth));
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
          <AgentConversation
            inputValue={inputValue}
            messages={messages}
            onInputChange={setInputValue}
            onCancel={agentRun.cancel}
            onProviderConfigChange={handleProviderConfigChange}
            onPromptClick={handlePromptClick}
            onSubmit={submitMessage}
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
        </main>
      </XProvider>
    </ConfigProvider>
  );
}

export default App;

import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiOutlined,
  BugOutlined,
  CheckCircleFilled,
  CloudSyncOutlined,
  CodeOutlined,
  ControlOutlined,
  DesktopOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  RadarChartOutlined,
  RobotOutlined,
  SendOutlined,
  StopOutlined,
  UserOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { Bubble, Prompts, Sender, XProvider } from '@ant-design/x';
import type { BubbleItemType, PromptsItemType } from '@ant-design/x';
import { Alert, Avatar, Badge, Button, ConfigProvider, Space, Tag, Tooltip } from 'antd';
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
import './App.scss';

type ReviewMessage = BubbleItemType & {
  key: string;
  role: 'ai' | 'user';
};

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

const prompts: PromptsItemType[] = [
  {
    key: 'inspect',
    icon: <RadarChartOutlined />,
    label: '开始页面巡检',
    description: '布局、可访问性、控制台',
  },
  {
    key: 'issue',
    icon: <BugOutlined />,
    label: '提炼高风险问题',
    description: '按影响程度排序',
  },
  {
    key: 'action',
    icon: <CodeOutlined />,
    label: '生成修复建议',
    description: '形成可执行任务',
  },
];

const phaseCopy: Record<AndroidCastPhase, string> = {
  idle: '等待连接',
  unsupported: '环境不支持',
  'selecting-device': '选择设备中',
  authenticating: '等待授权',
  'pushing-server': '推送服务端',
  'starting-stream': '启动视频流',
  streaming: '投屏中',
  error: '连接失败',
};

function App() {
  const [messages, setMessages] = useState<ReviewMessage[]>(initialMessages);
  const [inputValue, setInputValue] = useState('');
  const [phase, setPhase] = useState<AndroidCastPhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState('准备连接 Android 设备');
  const [session, setSession] = useState<AndroidCastSession>();
  const [deviceInfo, setDeviceInfo] = useState<AndroidCastDeviceInfo>();
  const [videoSize, setVideoSize] = useState<AndroidCastVideoSize>();
  const [serverLogs, setServerLogs] = useState<string[]>([]);
  const [castError, setCastError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<AndroidCastSession | null>(null);
  const support = useMemo(() => getAndroidCastSupport(), []);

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

  const bubbleRoles = useMemo(
    () => ({
      ai: {
        placement: 'start' as const,
        variant: 'shadow' as const,
        shape: 'corner' as const,
        avatar: (
          <Avatar
            className="agent-avatar"
            icon={<RobotOutlined />}
            style={{ backgroundColor: '#69d5ab', color: '#07120f' }}
          />
        ),
      },
      user: {
        placement: 'end' as const,
        variant: 'filled' as const,
        shape: 'corner' as const,
        avatar: (
          <Avatar
            className="user-avatar"
            icon={<UserOutlined />}
            style={{ backgroundColor: '#f0b35b', color: '#1f1304' }}
          />
        ),
      },
    }),
    [],
  );

  const submitMessage = (value: string) => {
    const content = value.trim();
    if (!content) return;

    const nextIndex = messages.length + 1;
    const userMessage: ReviewMessage = {
      key: `user-${nextIndex}`,
      role: 'user',
      content,
    };
    const aiMessage: ReviewMessage = {
      key: `ai-${nextIndex}`,
      role: 'ai',
      content:
        '已收到。我会把这条目标拆成检查点：先看投屏画面中的关键控件，再比对移动端布局边界，最后给出可修复清单。',
      typing: { effect: 'typing', step: 8, interval: 24 },
    };

    setMessages((current) => [...current, userMessage, aiMessage]);
    setInputValue('');
  };

  const handlePromptClick = ({ data }: { data: PromptsItemType }) => {
    submitMessage(
      promptCopy[data.key] ?? (typeof data.label === 'string' ? data.label : '开始审查'),
    );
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

  const timeline = [
    phaseDetail,
    deviceInfo
      ? `${deviceInfo.manufacturer ?? 'Android'} ${deviceInfo.model ?? deviceInfo.name}`
      : '等待 Android USB 调试授权',
    videoSize ? `视频流尺寸 ${videoSize.width} x ${videoSize.height}` : 'canvas 等待首帧',
    serverLogs[0] ?? 'scrcpy 日志会显示在这里',
  ];

  const connectedLabel = deviceInfo
    ? `${deviceInfo.manufacturer ?? 'Android'} ${deviceInfo.model ?? deviceInfo.name}`
    : 'Android USB';

  return (
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: '#69d5ab',
          borderRadius: 10,
          fontFamily:
            'Avenir Next, Avenir, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
        },
      }}
    >
      <XProvider>
        <main className="review-shell">
          <section className="assistant-pane" aria-label="AI review conversation">
            <div className="pane-header">
              <div>
                <span className="eyebrow">Agent App Reviewer</span>
                <h1>助手式移动端审查台</h1>
              </div>
              <Badge status="processing" text="Live session" />
            </div>

            <div className="conversation-frame">
              <Bubble.List
                className="conversation-list"
                items={messages}
                role={bubbleRoles}
                autoScroll
              />
            </div>

            <Prompts
              className="prompt-strip"
              items={prompts}
              onItemClick={handlePromptClick}
              wrap
            />

            <Sender
              className="review-sender"
              value={inputValue}
              placeholder="输入审查目标，例如：检查支付页按钮和错误态"
              submitType="enter"
              onChange={(value) => setInputValue(value)}
              onSubmit={submitMessage}
              prefix={<ControlOutlined />}
              suffix={
                <Tooltip title="发送给审查助手">
                  <SendOutlined />
                </Tooltip>
              }
              autoSize={{ minRows: 2, maxRows: 4 }}
            />
          </section>

          <section className="target-pane" aria-label="Connected phone browser projection">
            <div className="target-header">
              <div>
                <span className="eyebrow">Target Surface</span>
                <h2>Android USB 投屏到浏览器</h2>
              </div>
              <Tag icon={<CloudSyncOutlined />} color={session ? 'success' : 'default'}>
                {phaseCopy[phase]}
              </Tag>
            </div>

            {castError && (
              <Alert
                className="cast-alert"
                type="warning"
                showIcon
                message={castError}
                closable
                onClose={() => setCastError('')}
              />
            )}

            <div className="cast-board">
              <div className="status-rail">
                {checks.map((item) => (
                  <div className="status-item" key={item.label}>
                    <CheckCircleFilled className={item.ok ? 'ok' : 'warn'} />
                    <div>
                      <span>{item.label}</span>
                      <strong>{item.value}</strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="phone-stage">
                <div className="browser-strip">
                  <Space size={8}>
                    <DesktopOutlined />
                    <span>{connectedLabel}</span>
                  </Space>
                  <WifiOutlined />
                </div>

                <div className="phone-frame" aria-label="Projected mobile screen preview">
                  <div className="phone-top">
                    <span>
                      {deviceInfo?.androidVersion
                        ? `Android ${deviceInfo.androidVersion}`
                        : 'Android'}
                    </span>
                    <span className="camera-pill" />
                    <span>USB</span>
                  </div>

                  <div className="mobile-screen">
                    <canvas
                      ref={canvasRef}
                      className="cast-canvas"
                      aria-label="Android live screen"
                      onPointerCancel={handlePointer}
                      onPointerDown={handlePointer}
                      onPointerMove={handlePointer}
                      onPointerUp={handlePointer}
                    />
                    {!session && (
                      <div className="cast-placeholder">
                        <MobileOutlined />
                        <strong>{phaseCopy[phase]}</strong>
                        <p>
                          开启 Android 开发者选项和 USB 调试，用 Chromium 浏览器打开 localhost
                          后点击连接。
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <aside className="review-queue" aria-label="Review timeline">
                <div className="queue-title">
                  <ApiOutlined />
                  <span>连接链路</span>
                </div>
                {timeline.map((item, index) => (
                  <div className="queue-step" key={item}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <p>{item}</p>
                  </div>
                ))}
                <Button
                  type={session ? 'default' : 'primary'}
                  danger={Boolean(session)}
                  icon={session ? <StopOutlined /> : <PlayCircleOutlined />}
                  block
                  disabled={!support.supported || isConnecting}
                  loading={isConnecting}
                  onClick={handleCastToggle}
                >
                  {session ? 'Disconnect Android' : 'Connect Android'}
                </Button>
              </aside>
            </div>
          </section>
        </main>
      </XProvider>
    </ConfigProvider>
  );
}

export default App;

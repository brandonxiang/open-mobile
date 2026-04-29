import { useMemo, useState } from 'react';
import {
  ApiOutlined,
  ArrowRightOutlined,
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
  UserOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { Bubble, Prompts, Sender, XProvider } from '@ant-design/x';
import type { BubbleItemType, PromptsItemType } from '@ant-design/x';
import { Avatar, Badge, Button, ConfigProvider, Progress, Space, Tag, Tooltip } from 'antd';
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
      '已检测到 iPhone 15 Pro 通过 USB 连接。右侧是浏览器内投屏目标界面，我会持续检查视觉状态、控件可点击性和控制台异常。',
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

const checks = [
  { label: 'USB bridge', value: 'stable', ok: true },
  { label: 'Screen stream', value: '60 fps', ok: true },
  { label: 'DOM probe', value: 'attached', ok: true },
  { label: 'Console', value: '1 warning', ok: false },
];

const timeline = [
  '设备握手完成',
  '镜像流进入浏览器',
  '目标页面识别完成',
  '等待下一条审查指令',
];

function App() {
  const [messages, setMessages] = useState<ReviewMessage[]>(initialMessages);
  const [inputValue, setInputValue] = useState('');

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
    submitMessage(promptCopy[data.key] ?? String(data.label ?? '开始审查'));
  };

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
                <h2>USB 手机投屏到浏览器</h2>
              </div>
              <Tag icon={<CloudSyncOutlined />} color="success">
                Connected
              </Tag>
            </div>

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
                    <span>localhost:5173/device/iphone-15-pro</span>
                  </Space>
                  <WifiOutlined />
                </div>

                <div className="phone-frame" aria-label="Projected mobile screen preview">
                  <div className="phone-top">
                    <span>9:41</span>
                    <span className="camera-pill" />
                    <span>5G</span>
                  </div>

                  <div className="mobile-screen">
                    <div className="app-title-row">
                      <MobileOutlined />
                      <div>
                        <span>Order Detail</span>
                        <strong>#A91-2478</strong>
                      </div>
                    </div>

                    <div className="health-card">
                      <span>AI confidence</span>
                      <Progress percent={86} showInfo={false} strokeColor="#69d5ab" />
                      <strong>Ready for focused review</strong>
                    </div>

                    <div className="mobile-section">
                      <span>Shipping status</span>
                      <strong>Arriving tomorrow</strong>
                      <p>Address block wraps correctly at 390px, but helper copy is close to the CTA.</p>
                    </div>

                    <div className="mobile-grid">
                      <button type="button">Receipt</button>
                      <button type="button">Refund</button>
                    </div>

                    <button className="primary-mobile-action" type="button">
                      Continue review
                      <ArrowRightOutlined />
                    </button>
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
                <Button type="primary" icon={<PlayCircleOutlined />} block>
                  Run next probe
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

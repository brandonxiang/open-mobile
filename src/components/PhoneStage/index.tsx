import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import {
  CheckCircleFilled,
  CloudSyncOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { Alert, Button, Tag, Tooltip } from 'antd';
import type {
  AndroidCastDeviceInfo,
  AndroidCastPhase,
  AndroidCastSession,
  AndroidCastSupport,
  AndroidCastVideoSize,
} from '@/services/androidCast';

export const phaseCopy: Record<AndroidCastPhase, string> = {
  idle: '等待连接',
  unsupported: '环境不支持',
  'selecting-device': '选择设备中',
  authenticating: '等待授权',
  'pushing-server': '推送服务端',
  'starting-stream': '启动视频流',
  streaming: '投屏中',
  error: '连接失败',
};

export interface CastStatusCheck {
  label: string;
  value: string;
  ok: boolean;
}

export interface PhoneStageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  castError: string;
  checks: CastStatusCheck[];
  connectedLabel: string;
  deviceInfo: AndroidCastDeviceInfo | undefined;
  isCastSideCollapsed: boolean;
  isConnecting: boolean;
  onCastToggle: () => void;
  onCastSideCollapsedChange: (collapsed: boolean) => void;
  onClearCastError: () => void;
  onPointer: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  phase: AndroidCastPhase;
  phaseDetail: string;
  serverLogs: string[];
  session: AndroidCastSession | undefined;
  support: AndroidCastSupport;
  videoSize: AndroidCastVideoSize | undefined;
}

export function PhoneStage({
  canvasRef,
  castError,
  checks,
  connectedLabel,
  deviceInfo,
  isCastSideCollapsed,
  isConnecting,
  onCastToggle,
  onCastSideCollapsedChange,
  onClearCastError,
  onPointer,
  phase,
  phaseDetail,
  serverLogs,
  session,
  support,
}: PhoneStageProps) {
  const castActionLabel = session ? 'Disconnect Android' : 'Connect Android';

  return (
    <section className="target-pane" aria-label="Connected phone browser projection">
      <div className="target-header">
        <div>
          <span className="eyebrow">Target Surface</span>
          <h2>OpenMobile Android 投屏</h2>
        </div>
        <div className="target-actions">
          <Tag icon={<CloudSyncOutlined />} color={session ? 'success' : 'default'}>
            {phaseCopy[phase]}
          </Tag>
          <Button
            aria-label={castActionLabel}
            type={session ? 'default' : 'primary'}
            danger={Boolean(session)}
            icon={session ? <StopOutlined /> : <PlayCircleOutlined />}
            disabled={!support.supported || isConnecting}
            loading={isConnecting}
            onClick={onCastToggle}
          >
            {castActionLabel}
          </Button>
        </div>
      </div>

      {castError && (
        <Alert
          className="cast-alert"
          type="warning"
          showIcon
          title={castError}
          description="WebUSB 设备选择器需要点页面里的 Connect Android 按钮触发；如果没有弹窗，请确认使用的是普通 Chrome/Edge 等 Chromium 浏览器窗口。"
          closable
          onClose={onClearCastError}
        />
      )}

      <div className={`cast-board${isCastSideCollapsed ? ' is-side-collapsed' : ''}`}>
        <div className="phone-stage">
          <div className="phone-frame" aria-label="Projected mobile screen preview">
            <div className="phone-top">
              <span>
                {deviceInfo?.androidVersion ? `Android ${deviceInfo.androidVersion}` : 'Android'}
              </span>
              <span className="camera-pill" />
              <span>USB</span>
            </div>

            <div className="mobile-screen">
              <canvas
                ref={canvasRef}
                className="cast-canvas"
                aria-label="Android live screen"
                onPointerCancel={onPointer}
                onPointerDown={onPointer}
                onPointerMove={onPointer}
                onPointerUp={onPointer}
              />
              {!session && (
                <div className="cast-placeholder">
                  <MobileOutlined />
                  <strong>{phaseCopy[phase]}</strong>
                  <p>开启 USB 调试后点击连接，手机画面会直接填满这里。</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <aside
          className={`cast-side-panel${isCastSideCollapsed ? ' is-collapsed' : ''}`}
          aria-label="Android cast status"
        >
          <div className="side-panel-head">
            {!isCastSideCollapsed && <span className="side-panel-title">Info</span>}
            <Tooltip title={isCastSideCollapsed ? '展开信息栏' : '折叠信息栏'}>
              <button
                type="button"
                className="side-panel-toggle"
                aria-expanded={!isCastSideCollapsed}
                aria-label={isCastSideCollapsed ? '展开手机信息栏' : '折叠手机信息栏'}
                onClick={() => onCastSideCollapsedChange(!isCastSideCollapsed)}
              >
                {isCastSideCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              </button>
            </Tooltip>
          </div>

          <div className="side-panel-content" hidden={isCastSideCollapsed}>
            <div className="meta-device">
              <MobileOutlined />
              <div>
                <span>{connectedLabel}</span>
                <strong>
                  {deviceInfo?.androidVersion
                    ? `Android ${deviceInfo.androidVersion}`
                    : phaseCopy[phase]}
                </strong>
              </div>
            </div>

            <div className="meta-checks">
              <span className="meta-label">Status</span>
              <div className="status-chip-list">
                {checks.map((item) => (
                  <span className="status-chip" key={item.label}>
                    <CheckCircleFilled className={item.ok ? 'ok' : 'warn'} />
                    <span>{item.label}</span>
                    <strong>{item.value}</strong>
                  </span>
                ))}
              </div>
            </div>

            <div className="meta-log">
              <CloudSyncOutlined />
              <span>{phaseDetail}</span>
              <strong>{serverLogs[0] ?? 'scrcpy 日志待命'}</strong>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

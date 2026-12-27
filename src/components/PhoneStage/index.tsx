import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  HomeOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { Alert, Button, Select, Tooltip } from 'antd';
import type {
  AndroidCastDeviceInfo,
  AndroidCastPhase,
  AndroidCastSession,
  AndroidCastSupport,
  AndroidCastVideoSize,
  AndroidNavKey,
} from '@/services/androidCast';
import type { DeviceListEntry } from '@/services/deviceApi';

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

function formatDeviceOption(device: DeviceListEntry): string {
  const suffix =
    device.state === 'unauthorized' ? '（未授权）' : device.state === 'offline' ? '（离线）' : '';
  return `${device.name || device.serial}${suffix}`;
}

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
  devices?: DeviceListEntry[];
  selectedDeviceSerial?: string;
  onSelectDevice?: (serial: string) => void;
  isConnecting: boolean;
  onCastToggle: () => void;
  onClearCastError: () => void;
  onNavKey?: (key: AndroidNavKey) => void;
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
  devices = [],
  selectedDeviceSerial,
  onSelectDevice,
  isConnecting,
  onCastToggle,
  onClearCastError,
  onNavKey,
  onPointer,
  phase,
  phaseDetail,
  serverLogs,
  session,
  support,
  videoSize,
}: PhoneStageProps) {
  const castActionLabel = session ? 'Disconnect Android' : 'Connect Android';
  const deviceTitle = deviceInfo?.androidVersion
    ? `${connectedLabel} · Android ${deviceInfo.androidVersion}`
    : connectedLabel;

  return (
    <section className="target-pane" aria-label="Connected phone browser projection">
      <header className="target-bar">
        <span className="bar-device" title={deviceTitle}>
          <MobileOutlined />
          {devices.length > 0 ? (
            <Select
              className="bar-device-select"
              size="small"
              aria-label="Android device"
              value={selectedDeviceSerial}
              placeholder="选择设备"
              options={devices.map((device) => ({
                value: device.serial,
                label: formatDeviceOption(device),
                disabled: device.state !== 'device',
              }))}
              onChange={(value: string) => onSelectDevice?.(value)}
              disabled={Boolean(session) || isConnecting}
              popupMatchSelectWidth={false}
            />
          ) : (
            <strong>{connectedLabel}</strong>
          )}
          {deviceInfo?.androidVersion ? <em>Android {deviceInfo.androidVersion}</em> : null}
        </span>

        <Tooltip
          title={
            <div className="bar-tooltip">
              <span>{castActionLabel}</span>
              <span>{phaseDetail}</span>
              {checks.map((item) => (
                <span key={item.label}>
                  {item.label}: {item.value}
                </span>
              ))}
              {serverLogs.slice(0, 4).map((line, index) => (
                <span key={`${index}-${line}`}>{line}</span>
              ))}
            </div>
          }
        >
          <Button
            className="bar-action"
            aria-label={castActionLabel}
            size="small"
            shape="circle"
            type={session ? 'default' : 'primary'}
            danger={Boolean(session)}
            icon={session ? <StopOutlined /> : <PlayCircleOutlined />}
            disabled={!support.supported || isConnecting}
            loading={isConnecting}
            onClick={onCastToggle}
          />
        </Tooltip>
      </header>

      {castError && (
        <Alert
          className="cast-alert"
          type="warning"
          showIcon
          title={castError}
          description="请确认手机已通过 USB 连接到运行服务的电脑，或已启动一台 adb 可见的模拟器；真机需在手机上允许 USB 调试授权。"
          closable
          onClose={onClearCastError}
        />
      )}

      <div className="phone-stage">
        <div className="phone-frame" aria-label="Projected mobile screen preview">
          <div className="phone-top">
            <span>
              {deviceInfo?.androidVersion ? `Android ${deviceInfo.androidVersion}` : 'Android'}
            </span>
            <span className="camera-pill" />
            <span>{videoSize ? `${videoSize.width}x${videoSize.height}` : 'USB'}</span>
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
                <p>开启 USB 调试（或启动模拟器）后点击连接，画面会直接填满这里。</p>
              </div>
            )}
          </div>
        </div>

        <div className="phone-keys" role="group" aria-label="Android navigation buttons">
          <Tooltip title="返回" placement="right">
            <Button
              className="phone-key"
              aria-label="返回"
              shape="circle"
              icon={<ArrowLeftOutlined />}
              disabled={!session}
              onClick={() => onNavKey?.('back')}
            />
          </Tooltip>
          <Tooltip title="主屏幕" placement="right">
            <Button
              className="phone-key"
              aria-label="主屏幕"
              shape="circle"
              icon={<HomeOutlined />}
              disabled={!session}
              onClick={() => onNavKey?.('home')}
            />
          </Tooltip>
          <Tooltip title="最近任务" placement="right">
            <Button
              className="phone-key"
              aria-label="最近任务"
              shape="circle"
              icon={<AppstoreOutlined />}
              disabled={!session}
              onClick={() => onNavKey?.('recents')}
            />
          </Tooltip>
        </div>
      </div>
    </section>
  );
}

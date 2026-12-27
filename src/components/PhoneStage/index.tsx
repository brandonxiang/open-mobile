import { useEffect, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  HomeOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Select, Tooltip } from 'antd';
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

export interface PhoneRecordingState {
  active: boolean;
  busy: boolean;
  stepCount: number;
  startedAt?: number;
  startDisabled?: boolean;
  lastSaved?: { name: string; stepCount: number };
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
  recording?: PhoneRecordingState;
  onStartRecording?: () => void;
  onStopRecording?: () => void;
  onDiscardRecording?: () => void;
  onRecordText?: (text: string) => void;
}

function formatElapsed(seconds: number) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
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
  recording,
  onStartRecording,
  onStopRecording,
  onDiscardRecording,
  onRecordText,
}: PhoneStageProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [textDraft, setTextDraft] = useState('');
  const recordingActive = recording?.active === true;
  const recordingStartedAt = recording?.startedAt;

  useEffect(() => {
    if (!recordingActive || !recordingStartedAt) {
      setElapsedSeconds(0);
      return;
    }
    const update = () => setElapsedSeconds(Math.floor((Date.now() - recordingStartedAt) / 1000));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [recordingActive, recordingStartedAt]);

  const submitRecordedText = () => {
    const value = textDraft;
    if (!value) return;
    onRecordText?.(value);
    setTextDraft('');
  };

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

      {recording ? (
        <div
          className={`record-bar${recording.active ? ' is-recording' : ''}`}
          role="group"
          aria-label="记忆录制"
        >
          {recording.active ? (
            <>
              <span className="record-dot" aria-hidden />
              <span className="record-label">
                录制中 {formatElapsed(elapsedSeconds)} · {recording.stepCount} 步
              </span>
              {onRecordText ? (
                <Input
                  className="record-text-input"
                  size="small"
                  aria-label="录制输入文本"
                  placeholder="输入文本，回车发送到手机"
                  value={textDraft}
                  onChange={(event) => setTextDraft(event.target.value)}
                  onPressEnter={submitRecordedText}
                />
              ) : null}
              <Button size="small" type="primary" onClick={onStopRecording}>
                结束录制
              </Button>
              <Button size="small" danger onClick={onDiscardRecording}>
                丢弃
              </Button>
            </>
          ) : (
            <>
              <Button
                size="small"
                onClick={onStartRecording}
                disabled={!session || recording.busy || recording.startDisabled}
                loading={recording.busy}
              >
                开始录制
              </Button>
              <span className="record-hint">
                {recording.lastSaved
                  ? `已保存「${recording.lastSaved.name}」共 ${recording.lastSaved.stepCount} 步`
                  : '在画面上操作一遍即可录制（仅手动来源）'}
              </span>
            </>
          )}
        </div>
      ) : null}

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

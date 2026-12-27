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
import { useI18n, type MessageKey, type TranslateFn } from '@/i18n';

export const PHASE_KEYS: Record<AndroidCastPhase, MessageKey> = {
  idle: 'phase.idle',
  unsupported: 'phase.unsupported',
  'selecting-device': 'phase.selecting-device',
  authenticating: 'phase.authenticating',
  'pushing-server': 'phase.pushing-server',
  'starting-stream': 'phase.starting-stream',
  streaming: 'phase.streaming',
  error: 'phase.error',
};

export function phaseLabel(phase: AndroidCastPhase, t: TranslateFn): string {
  return t(PHASE_KEYS[phase]);
}

function formatDeviceOption(device: DeviceListEntry, t: TranslateFn): string {
  const suffix =
    device.state === 'unauthorized'
      ? t('phone.unauthorized')
      : device.state === 'offline'
        ? t('phone.offline')
        : '';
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
  const { t } = useI18n();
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

  const castActionLabel = session ? t('phone.disconnectAction') : t('phone.connectAction');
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
              placeholder={t('phone.selectDevice')}
              options={devices.map((device) => ({
                value: device.serial,
                label: formatDeviceOption(device, t),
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
          aria-label={t('phone.recordingGroup')}
        >
          {recording.active ? (
            <>
              <span className="record-dot" aria-hidden />
              <span className="record-label">
                {t('phone.recordingActive', {
                  time: formatElapsed(elapsedSeconds),
                  count: recording.stepCount,
                })}
              </span>
              {onRecordText ? (
                <Input
                  className="record-text-input"
                  size="small"
                  aria-label={t('phone.recordTextAria')}
                  placeholder={t('phone.recordTextPlaceholder')}
                  value={textDraft}
                  onChange={(event) => setTextDraft(event.target.value)}
                  onPressEnter={submitRecordedText}
                />
              ) : null}
              <Button size="small" type="primary" onClick={onStopRecording}>
                {t('phone.stopRecording')}
              </Button>
              <Button size="small" danger onClick={onDiscardRecording}>
                {t('phone.discardRecording')}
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
                {t('phone.startRecording')}
              </Button>
              <span className="record-hint">
                {recording.lastSaved
                  ? t('phone.recordingSaved', {
                      name: recording.lastSaved.name,
                      count: recording.lastSaved.stepCount,
                    })
                  : t('phone.recordingHint')}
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
          description={t('phone.castAlertDescription')}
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
                <strong>{phaseLabel(phase, t)}</strong>
                <p>{t('phone.castPlaceholder')}</p>
              </div>
            )}
          </div>
        </div>

        <div className="phone-keys" role="group" aria-label="Android navigation buttons">
          <Tooltip title={t('phone.navBack')} placement="right">
            <Button
              className="phone-key"
              aria-label={t('phone.navBack')}
              shape="circle"
              icon={<ArrowLeftOutlined />}
              disabled={!session}
              onClick={() => onNavKey?.('back')}
            />
          </Tooltip>
          <Tooltip title={t('phone.navHome')} placement="right">
            <Button
              className="phone-key"
              aria-label={t('phone.navHome')}
              shape="circle"
              icon={<HomeOutlined />}
              disabled={!session}
              onClick={() => onNavKey?.('home')}
            />
          </Tooltip>
          <Tooltip title={t('phone.navRecents')} placement="right">
            <Button
              className="phone-key"
              aria-label={t('phone.navRecents')}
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

import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PhoneStage } from '../index';

describe('components/PhoneStage', () => {
  it('renders the compact status bar and connect action', () => {
    const onCastToggle = vi.fn();

    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[
          {
            label: 'ADB',
            value: 'ready',
            ok: true,
          },
        ]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={onCastToggle}
        onClearCastError={vi.fn()}
        onPointer={vi.fn()}
        phase="idle"
        phaseDetail="准备连接 Android 设备"
        serverLogs={[]}
        session={undefined}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'Connect Android' })).toBeInTheDocument();
    expect(screen.getAllByText('等待连接').length).toBeGreaterThan(0);
    expect(screen.getByText('Android USB')).toBeInTheDocument();
    // 顶部只保留设备信息和连接图标按钮
    expect(screen.queryByText('手机')).toBeNull();
    // 手机信息只在顶部一条，不再有右侧信息栏
    expect(screen.queryByRole('complementary', { name: 'Android cast status' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Android' }));

    expect(onCastToggle).toHaveBeenCalledTimes(1);
  });

  it('lets the user pick between connected devices', () => {
    const onSelectDevice = vi.fn();

    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        devices={[
          { serial: 'serial-1', state: 'device', name: 'Pixel 8' },
          { serial: 'serial-2', state: 'device', name: 'Mi 14' },
          { serial: 'serial-3', state: 'unauthorized', name: 'Old Phone' },
        ]}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onPointer={vi.fn()}
        onSelectDevice={onSelectDevice}
        phase="idle"
        phaseDetail="准备连接 Android 设备"
        selectedDeviceSerial="serial-1"
        serverLogs={[]}
        session={undefined}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={undefined}
      />,
    );

    expect(screen.getByText('Pixel 8')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Android device' }));
    fireEvent.click(screen.getByTitle('Mi 14'));
    expect(onSelectDevice).toHaveBeenCalledWith('serial-2');
    expect(screen.getByTitle('Old Phone（未授权）')).toBeInTheDocument();
  });

  it('sends navigation key events from the physical buttons', () => {
    const onNavKey = vi.fn();

    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onNavKey={onNavKey}
        onPointer={vi.fn()}
        phase="streaming"
        phaseDetail="576 x 1280"
        serverLogs={[]}
        session={
          {
            device: { serial: 'serial-1', name: 'Pixel 8' },
            serverVersion: '3.3.3',
            videoSize: { width: 576, height: 1280 },
          } as never
        }
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={{ width: 576, height: 1280 }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    fireEvent.click(screen.getByRole('button', { name: '主屏幕' }));
    fireEvent.click(screen.getByRole('button', { name: '最近任务' }));

    expect(onNavKey.mock.calls.map(([key]) => key)).toEqual(['back', 'home', 'recents']);
  });

  it('disables the navigation keys until a session is connected', () => {
    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onNavKey={vi.fn()}
        onPointer={vi.fn()}
        phase="idle"
        phaseDetail="准备连接 Android 设备"
        serverLogs={[]}
        session={undefined}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={undefined}
      />,
    );

    expect(screen.getByRole('button', { name: '返回' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '主屏幕' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '最近任务' })).toBeDisabled();
  });

  it('starts manual recording from the recording bar once connected', () => {
    const onStartRecording = vi.fn();
    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onPointer={vi.fn()}
        phase="streaming"
        phaseDetail="576 x 1280"
        recording={{ active: false, busy: false, stepCount: 0 }}
        onStartRecording={onStartRecording}
        serverLogs={[]}
        session={{ device: { serial: 'serial-1', name: 'Pixel 8' } } as never}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={{ width: 576, height: 1280 }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '开始录制' }));
    expect(onStartRecording).toHaveBeenCalledTimes(1);
  });

  it('shows the step counter, text input and stop/discard actions while recording', () => {
    const onStopRecording = vi.fn();
    const onDiscardRecording = vi.fn();
    const onRecordText = vi.fn();
    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onDiscardRecording={onDiscardRecording}
        onPointer={vi.fn()}
        onRecordText={onRecordText}
        onStopRecording={onStopRecording}
        phase="streaming"
        phaseDetail="576 x 1280"
        recording={{ active: true, busy: false, stepCount: 3, startedAt: Date.now() }}
        serverLogs={[]}
        session={{ device: { serial: 'serial-1', name: 'Pixel 8' } } as never}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={{ width: 576, height: 1280 }}
      />,
    );

    expect(screen.getByText(/录制中.*3 步/)).toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: '录制输入文本' });
    fireEvent.change(input, { target: { value: '13800000000' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onRecordText).toHaveBeenCalledWith('13800000000');

    fireEvent.click(screen.getByRole('button', { name: '结束录制' }));
    fireEvent.click(screen.getByRole('button', { name: /丢\s*弃/ }));
    expect(onStopRecording).toHaveBeenCalledTimes(1);
    expect(onDiscardRecording).toHaveBeenCalledTimes(1);
  });

  it('shows the saved summary after a recording ends', () => {
    render(
      <PhoneStage
        canvasRef={createRef<HTMLCanvasElement>()}
        castError=""
        checks={[]}
        connectedLabel="Android USB"
        deviceInfo={undefined}
        isConnecting={false}
        onCastToggle={vi.fn()}
        onClearCastError={vi.fn()}
        onPointer={vi.fn()}
        phase="streaming"
        phaseDetail="576 x 1280"
        recording={{
          active: false,
          busy: false,
          stepCount: 0,
          lastSaved: { name: '手动录制 01-02 03:04', stepCount: 4 },
        }}
        serverLogs={[]}
        session={{ device: { serial: 'serial-1', name: 'Pixel 8' } } as never}
        support={{ isSecureContext: true, webCodecs: true, supported: true }}
        videoSize={{ width: 576, height: 1280 }}
      />,
    );

    expect(screen.getByText('已保存「手动录制 01-02 03:04」共 4 步')).toBeInTheDocument();
  });
});

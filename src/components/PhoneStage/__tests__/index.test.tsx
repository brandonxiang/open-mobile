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
    expect(screen.getByLabelText('ADB: ready')).toBeInTheDocument();
    expect(screen.getByText('Android USB')).toBeInTheDocument();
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
});

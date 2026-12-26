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
            label: 'WebUSB',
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
        support={{ isSecureContext: true, webUsb: true, webCodecs: true, supported: true }}
        videoSize={undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'Connect Android' })).toBeInTheDocument();
    expect(screen.getAllByText('等待连接').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('WebUSB: ready')).toBeInTheDocument();
    expect(screen.getByText('Android USB')).toBeInTheDocument();
    // 手机信息只在顶部一条，不再有右侧信息栏
    expect(screen.queryByRole('complementary', { name: 'Android cast status' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Android' }));

    expect(onCastToggle).toHaveBeenCalledTimes(1);
  });
});

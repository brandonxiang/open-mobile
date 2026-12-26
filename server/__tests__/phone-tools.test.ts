// @vitest-environment node
import { describe, expect, it, vi } from 'vite-plus/test';
import { createPhoneTools } from '../phone-tools';

const dummyContext = {} as never;

function findTool(tools: ReturnType<typeof createPhoneTools>, name: string) {
  const tool = tools.find((item) => item.name === name);
  if (!tool) throw new Error(`missing tool: ${name}`);
  return tool;
}

describe('phone tools bridge', () => {
  it('forwards tool calls to the browser and returns its summary', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, summary: 'Tapped at 50%, 80%' });
    const tap = findTool(createPhoneTools(execute), 'tap');

    const result = await tap.execute(
      'call-1',
      { x: 0.5, y: 0.8 },
      undefined,
      undefined,
      dummyContext,
    );

    expect(execute).toHaveBeenCalledWith(
      { toolCallId: 'call-1', name: 'tap', arguments: { x: 0.5, y: 0.8 } },
      undefined,
    );
    expect(result.content).toEqual([{ type: 'text', text: 'Tapped at 50%, 80%' }]);
  });

  it('turns browser failures into tool errors', async () => {
    const execute = vi.fn().mockResolvedValue({
      ok: false,
      summary: 'Phone is not connected',
      error: 'Connect an Android device before running tap.',
    });
    const tap = findTool(createPhoneTools(execute), 'tap');

    await expect(
      tap.execute('call-2', { x: 0.5, y: 0.8 }, undefined, undefined, dummyContext),
    ).rejects.toThrow('Phone is not connected: Connect an Android device before running tap.');
  });

  it('returns screenshots as image content for the model', async () => {
    const execute = vi.fn().mockResolvedValue({
      ok: true,
      summary: 'Screenshot captured',
      screenshotDataUrl: 'data:image/png;base64,AAAA',
    });
    const screenshot = findTool(createPhoneTools(execute), 'screenshot');

    const result = await screenshot.execute('call-3', {}, undefined, undefined, dummyContext);

    expect(result.content).toEqual([
      { type: 'text', text: 'Screenshot captured' },
      { type: 'image', data: 'AAAA', mimeType: 'image/png' },
    ]);
    expect(execute).toHaveBeenCalledWith(
      { toolCallId: 'call-3', name: 'screenshot', arguments: {} },
      undefined,
    );
  });
});

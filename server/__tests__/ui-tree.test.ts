// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { extractUiXml, formatUiNodes, nodeCenter, parseUiDump } from '../ui-tree';

const SAMPLE_DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.android.settings" content-desc="" clickable="false" bounds="[0,0][1080,2400]"><node index="0" text="WLAN" resource-id="com.android.settings:id/title" class="android.widget.TextView" content-desc="" clickable="true" bounds="[0,100][1080,240]"><node index="0" text="" resource-id="" class="android.widget.ImageView" content-desc="更多选项" clickable="true" bounds="[900,100][1080,240]" /></node><node index="1" text="Hello &amp; &quot;world&quot;" resource-id="" class="android.widget.EditText" content-desc="" clickable="false" bounds="[0,300][1080,400]" /></node></hierarchy>`;

describe('ui-tree', () => {
  it('extracts the xml document from uiautomator output', () => {
    const output = `UI hierchary dumped to: /data/local/tmp/window_dump.xml\n${SAMPLE_DUMP}`;
    expect(extractUiXml(output)).toBe(SAMPLE_DUMP);
    expect(extractUiXml('ERROR: could not get idle state')).toBe('');
  });

  it('parses interesting nodes with bounds and flags', () => {
    const nodes = parseUiDump(SAMPLE_DUMP);
    expect(nodes).toEqual([
      {
        index: 0,
        text: 'WLAN',
        desc: undefined,
        id: 'com.android.settings:id/title',
        className: 'TextView',
        bounds: { left: 0, top: 100, right: 1080, bottom: 240 },
        clickable: true,
        longClickable: false,
        scrollable: false,
      },
      {
        index: 1,
        text: undefined,
        desc: '更多选项',
        id: undefined,
        className: 'ImageView',
        bounds: { left: 900, top: 100, right: 1080, bottom: 240 },
        clickable: true,
        longClickable: false,
        scrollable: false,
      },
      {
        index: 2,
        text: 'Hello & "world"',
        desc: undefined,
        id: undefined,
        className: 'EditText',
        bounds: { left: 0, top: 300, right: 1080, bottom: 400 },
        clickable: false,
        longClickable: false,
        scrollable: false,
      },
    ]);
  });

  it('formats nodes with indexes usable by tap', () => {
    const nodes = parseUiDump(SAMPLE_DUMP);
    const text = formatUiNodes(nodes);
    expect(text).toContain(
      '[0] text="WLAN" id=com.android.settings:id/title class=TextView clickable',
    );
    expect(text).toContain('[1] desc="更多选项"');
    expect(text).toContain('bounds=[0,100][1080,240]');
    expect(formatUiNodes([])).toContain('screenshot');
  });

  it('computes node centers', () => {
    const [node] = parseUiDump(SAMPLE_DUMP);
    expect(nodeCenter(node!)).toEqual({ x: 540, y: 170 });
  });
});

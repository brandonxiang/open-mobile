// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import {
  absoluteBounds,
  anchorFromPoint,
  appendSteps,
  boundsContainPoint,
  describeAction,
  relativeBounds,
  resolveAnchor,
  type Memory,
  type MemoryAnchor,
} from '../memory-model';
import type { UiNode } from '../../device/ui-tree';

const SCREEN = { width: 1080, height: 2400 };

function node(overrides: Partial<UiNode> = {}): UiNode {
  return {
    index: 0,
    bounds: { left: 0, top: 0, right: 100, bottom: 100 },
    clickable: false,
    longClickable: false,
    scrollable: false,
    ...overrides,
  };
}

const NODES: UiNode[] = [
  node({
    index: 0,
    id: 'com.demo:id/panel',
    className: 'FrameLayout',
    clickable: false,
    bounds: { left: 0, top: 200, right: 1080, bottom: 400 },
  }),
  node({
    index: 1,
    id: 'com.demo:id/login',
    text: '登录',
    className: 'Button',
    clickable: true,
    bounds: { left: 100, top: 200, right: 980, bottom: 400 },
  }),
  node({
    index: 2,
    id: 'com.demo:id/more',
    desc: '更多选项',
    className: 'ImageView',
    clickable: true,
    bounds: { left: 980, top: 200, right: 1080, bottom: 400 },
  }),
  node({
    index: 3,
    text: '搜索',
    className: 'TextView',
    clickable: true,
    bounds: { left: 0, top: 0, right: 200, bottom: 120 },
  }),
];

describe('memory-model bounds helpers', () => {
  it('stores relative bounds as screen fractions and converts back', () => {
    const rel = relativeBounds({ left: 0, top: 100, right: 540, bottom: 300 }, SCREEN);
    expect(rel).toEqual({ left: 0, top: 100 / 2400, right: 0.5, bottom: 0.125 });
    expect(absoluteBounds(rel, SCREEN)).toEqual({ left: 0, top: 100, right: 540, bottom: 300 });
  });

  it('clamps out-of-range bounds into 0..1', () => {
    const rel = relativeBounds({ left: -50, top: -10, right: 2000, bottom: 3000 }, SCREEN);
    expect(rel).toEqual({ left: 0, top: 0, right: 1, bottom: 1 });
  });

  it('checks whether a point lies inside bounds', () => {
    const bounds = { left: 10, top: 10, right: 20, bottom: 20 };
    expect(boundsContainPoint(bounds, { x: 15, y: 15 })).toBe(true);
    expect(boundsContainPoint(bounds, { x: 15, y: 25 })).toBe(false);
  });
});

describe('anchorFromPoint', () => {
  it('picks the smallest clickable node containing the tap point', () => {
    const anchor = anchorFromPoint(NODES, { x: 200, y: 300 }, SCREEN);
    expect(anchor).toEqual({
      id: 'com.demo:id/login',
      text: '登录',
      className: 'Button',
      relBounds: relativeBounds({ left: 100, top: 200, right: 980, bottom: 400 }, SCREEN),
    });
  });

  it('falls back to non-clickable nodes when none are clickable', () => {
    const anchors = [
      node({
        index: 0,
        id: 'com.demo:id/root',
        bounds: { left: 0, top: 0, right: 1080, bottom: 2400 },
      }),
      node({ index: 1, text: '卡片', bounds: { left: 100, top: 100, right: 500, bottom: 400 } }),
    ];
    const anchor = anchorFromPoint(anchors, { x: 200, y: 200 }, SCREEN);
    expect(anchor?.text).toBe('卡片');
  });

  it('returns undefined when the point hits nothing', () => {
    expect(anchorFromPoint(NODES, { x: 500, y: 1500 }, SCREEN)).toBeUndefined();
  });
});

describe('resolveAnchor', () => {
  const relBounds = { left: 0, top: 0, right: 0.2, bottom: 0.1 };

  it('prefers an exact resource id match even when bounds moved', () => {
    const moved = node({
      index: 9,
      id: 'com.demo:id/login',
      text: '登录',
      clickable: true,
      bounds: { left: 0, top: 1800, right: 1080, bottom: 1900 },
    });
    const anchor: MemoryAnchor = { id: 'com.demo:id/login', text: '登录', relBounds };
    expect(resolveAnchor([moved, ...NODES], anchor, SCREEN)?.index).toBe(9);
  });

  it('uses text when the id is gone', () => {
    const renamed = NODES.map((item) =>
      item.id === 'com.demo:id/login' ? { ...item, id: 'com.demo:id/login_v2' } : item,
    );
    const anchor: MemoryAnchor = { id: 'com.demo:id/login', text: '登录', relBounds };
    expect(resolveAnchor(renamed, anchor, SCREEN)?.index).toBe(1);
  });

  it('uses content-desc when neither id nor text matches', () => {
    const anchor: MemoryAnchor = { desc: '更多选项', relBounds };
    expect(resolveAnchor(NODES, anchor, SCREEN)?.index).toBe(2);
  });

  it('degrades to relative bounds when no labels match', () => {
    const anchor: MemoryAnchor = {
      text: '登录按钮',
      relBounds: { left: 0.1, top: 0.1, right: 0.5, bottom: 0.2 },
    };
    const resolved = resolveAnchor(NODES, anchor, SCREEN);
    expect(resolved?.index).toBe(1);
  });

  it('returns undefined when nothing matches', () => {
    const anchor: MemoryAnchor = {
      id: 'com.demo:id/ghost',
      text: '幽灵',
      relBounds: { left: 0.9, top: 0.9, right: 0.95, bottom: 0.95 },
    };
    expect(resolveAnchor(NODES, anchor, SCREEN)).toBeUndefined();
  });
});

describe('describeAction', () => {
  it('uses the anchor label for taps when available', () => {
    expect(
      describeAction(
        { tool: 'tap', x: 1, y: 2 },
        {
          text: '登录',
          relBounds: relativeBounds({ left: 0, top: 0, right: 1, bottom: 1 }, SCREEN),
        },
      ),
    ).toBe('点击 登录');
    expect(describeAction({ tool: 'tap', x: 1, y: 2 })).toBe('点击 (1, 2)');
    expect(describeAction({ tool: 'tap', x: 1, y: 2, durationMs: 800 })).toBe('长按 (1, 2)');
    expect(describeAction({ tool: 'swipe', fromX: 1, fromY: 2, toX: 3, toY: 4 })).toBe(
      '滑动 (1, 2) → (3, 4)',
    );
    expect(describeAction({ tool: 'type', text: 'hello world, this text is long enough' })).toBe(
      '输入文本「hello world, this text i…」',
    );
    expect(describeAction({ tool: 'key', key: 'back' })).toBe('按键 back');
    expect(describeAction({ tool: 'app', packageName: 'com.demo' })).toBe('启动 com.demo');
  });
});

describe('appendSteps', () => {
  const memory: Memory = {
    id: 'm1',
    name: 'demo',
    source: 'manual',
    steps: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('appends steps of the same source and bumps updatedAt', () => {
    const next = appendSteps(
      memory,
      'manual',
      [{ id: 's1', title: '点击 登录', action: { tool: 'tap', x: 1, y: 2 } }],
      '2026-01-02T00:00:00.000Z',
    );
    expect(next.steps).toHaveLength(1);
    expect(next.updatedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(memory.steps).toHaveLength(0);
  });

  it('refuses to mix recording sources', () => {
    expect(() =>
      appendSteps(memory, 'agent', [
        { id: 's1', title: 'x', action: { tool: 'key', key: 'back' } },
      ]),
    ).toThrow(/一种录制来源/);
  });
});

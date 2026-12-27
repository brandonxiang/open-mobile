// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import type { MemoryStep } from '../memory-model';
import { cleanRecordedSteps, detectRiskSteps } from '../recording-cleanup';

function tap(overrides: Partial<MemoryStep> = {}): MemoryStep {
  return {
    id: 's1',
    title: '点击',
    action: { tool: 'tap', x: 540, y: 600 },
    ...overrides,
  };
}

function swipe(id: string, toY: number, durationMs = 300): MemoryStep {
  return {
    id,
    title: '滑动',
    action: { tool: 'swipe', fromX: 540, fromY: 1800, toX: 540, toY, durationMs },
  };
}

const ANCHOR = {
  id: 'com.demo:id/checkin',
  text: '签到',
  relBounds: { left: 0.1, top: 0.2, right: 0.9, bottom: 0.3 },
};

describe('cleanRecordedSteps', () => {
  it('drops taps that hit no control node', () => {
    const steps = [tap(), tap({ id: 's2', anchor: ANCHOR })];
    const cleaned = cleanRecordedSteps(steps);
    expect(cleaned.map((step) => step.id)).toEqual(['s2']);
  });

  it('keeps unanchored swipes and non-gesture steps', () => {
    const steps: MemoryStep[] = [
      swipe('w1', 600),
      { id: 'k1', title: '按键 back', action: { tool: 'key', key: 'back' } },
      { id: 't1', title: '输入', action: { tool: 'type', text: 'abc' } },
      { id: 'a1', title: '启动', action: { tool: 'app', packageName: 'com.demo' } },
    ];
    expect(cleanRecordedSteps(steps).map((step) => step.id)).toEqual(['w1', 'k1', 't1', 'a1']);
  });

  it('merges adjacent identical swipes, keeping the latest', () => {
    const steps = [swipe('w1', 600, 200), swipe('w2', 603, 350), swipe('w3', 300)];
    const cleaned = cleanRecordedSteps(steps);
    expect(cleaned.map((step) => step.id)).toEqual(['w2', 'w3']);
  });

  it('does not merge swipes separated by another step', () => {
    const steps: MemoryStep[] = [
      swipe('w1', 600),
      { id: 'k1', title: '按键', action: { tool: 'key', key: 'back' } },
      swipe('w2', 600),
    ];
    expect(cleanRecordedSteps(steps).map((step) => step.id)).toEqual(['w1', 'k1', 'w2']);
  });
});

describe('detectRiskSteps', () => {
  it('flags steps whose target text looks like a side-effectful action', () => {
    const steps: MemoryStep[] = [
      tap({ id: 's1', anchor: { ...ANCHOR, text: '立即支付' } }),
      tap({ id: 's2', anchor: { ...ANCHOR, text: '首页' } }),
      tap({ id: 's3', anchor: { ...ANCHOR, text: '发送验证码' } }),
      { id: 's4', title: '输入 123', action: { tool: 'type', text: '123' } },
    ];
    const hints = detectRiskSteps(steps);
    expect(hints).toEqual([
      { stepIndex: 0, stepId: 's1', key: 'pay', label: '支付', text: '立即支付' },
      { stepIndex: 2, stepId: 's3', key: 'code', label: '发送验证码', text: '发送验证码' },
    ]);
  });

  it('returns an empty list when nothing looks risky', () => {
    expect(detectRiskSteps([tap({ anchor: { ...ANCHOR, text: '签到' } })])).toEqual([]);
  });
});

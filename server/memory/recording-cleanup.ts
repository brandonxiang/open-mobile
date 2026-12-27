import type { MemoryAction, MemoryStep } from './memory-model';

const SWIPE_DUP_TOLERANCE_PX = 8;

export type RiskKey = 'pay' | 'order' | 'money' | 'delete' | 'code';

const RISKY_PATTERNS: Array<{ pattern: RegExp; label: string; key: RiskKey }> = [
  { pattern: /支付|付款|买单|收银台/, label: '支付', key: 'pay' },
  { pattern: /下单|提交订单|确认订单|立即购买|购买/, label: '下单/购买', key: 'order' },
  { pattern: /转账|提现|充值/, label: '资金操作', key: 'money' },
  { pattern: /删除|注销|退出登录|解绑/, label: '删除/注销', key: 'delete' },
  { pattern: /发送验证码|获取验证码/, label: '发送验证码', key: 'code' },
];

function isGesture(step: MemoryStep): boolean {
  return step.action.tool === 'tap' || step.action.tool === 'swipe';
}

/**
 * Cleans a freshly recorded step list:
 * - drops taps that hit no control node (empty clicks on the background),
 * - merges adjacent identical swipes (same start/end within a few pixels).
 * type/key/app steps are always kept.
 */
export function cleanRecordedSteps(steps: MemoryStep[]): MemoryStep[] {
  const result: MemoryStep[] = [];
  for (const step of steps) {
    if (step.action.tool === 'tap' && !step.anchor) continue;
    const previous = result[result.length - 1];
    if (previous && isDuplicateSwipe(previous.action, step.action)) {
      // Keep the latest swipe of an identical adjacent run.
      result[result.length - 1] = step;
      continue;
    }
    result.push(step);
  }
  return result;
}

function isDuplicateSwipe(previous: MemoryAction, next: MemoryAction): boolean {
  if (previous.tool !== 'swipe' || next.tool !== 'swipe') return false;
  return (
    close(previous.fromX, next.fromX) &&
    close(previous.fromY, next.fromY) &&
    close(previous.toX, next.toX) &&
    close(previous.toY, next.toY)
  );
}

function close(left: number, right: number): boolean {
  return Math.abs(left - right) <= SWIPE_DUP_TOLERANCE_PX;
}

export interface RiskHint {
  stepIndex: number;
  stepId: string;
  key: RiskKey;
  label: string;
  text: string;
}

/** Heuristically flags steps that may repeat side effects when replayed on a schedule. */
export function detectRiskSteps(steps: MemoryStep[]): RiskHint[] {
  const hints: RiskHint[] = [];
  steps.forEach((step, stepIndex) => {
    if (!isGesture(step)) return;
    const label = step.anchor?.text || step.anchor?.desc || step.anchor?.id || step.title;
    if (!label) return;
    const matched = RISKY_PATTERNS.find((item) => item.pattern.test(label));
    if (!matched) return;
    hints.push({
      stepIndex,
      stepId: step.id,
      key: matched.key,
      label: matched.label,
      text: label,
    });
  });
  return hints;
}

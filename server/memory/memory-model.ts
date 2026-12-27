import type { UiBounds, UiNode } from '../device/ui-tree';
import { LocaleError, t, type ServerLocale } from '../i18n';
import type { MemorySchedule } from './schedule';

export interface ScreenSize {
  width: number;
  height: number;
}

export type MemorySource = 'manual' | 'agent';

export interface RelativeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Semantic locator captured while recording; used to find the target node again on replay. */
export interface MemoryAnchor {
  id?: string;
  text?: string;
  desc?: string;
  className?: string;
  /** Node bounds as a fraction (0..1) of the recording screen. */
  relBounds: RelativeBounds;
}

export interface MemoryPoint {
  x: number;
  y: number;
}

export type MemoryAction =
  | { tool: 'tap'; x: number; y: number; durationMs?: number }
  | { tool: 'swipe'; fromX: number; fromY: number; toX: number; toY: number; durationMs?: number }
  | { tool: 'type'; text: string }
  | { tool: 'key'; key: string }
  | { tool: 'app'; packageName?: string; appName?: string; activityName?: string };

export interface MemoryStep {
  id: string;
  title: string;
  action: MemoryAction;
  anchor?: MemoryAnchor;
  /** Absolute device-pixel coordinates at record time; last-resort fallback for taps. */
  point?: MemoryPoint;
}

/** Step shape accepted by recording endpoints before id/title are filled in. */
export interface MemoryStepInput {
  id?: string;
  title?: string;
  action: MemoryAction;
  anchor?: MemoryAnchor;
  point?: MemoryPoint;
}

export interface Memory {
  id: string;
  name: string;
  source: MemorySource;
  packageName?: string;
  /** Screen size of the recording device. */
  screen?: ScreenSize;
  device?: { serial?: string; model?: string };
  steps: MemoryStep[];
  schedule?: MemorySchedule;
  /** ISO timestamp of the next scheduled replay; absent when unscheduled. */
  nextRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export function relativeBounds(bounds: UiBounds, screen: ScreenSize): RelativeBounds {
  const width = Math.max(1, screen.width);
  const height = Math.max(1, screen.height);
  return {
    left: clampFraction(bounds.left / width),
    top: clampFraction(bounds.top / height),
    right: clampFraction(bounds.right / width),
    bottom: clampFraction(bounds.bottom / height),
  };
}

export function absoluteBounds(bounds: RelativeBounds, screen: ScreenSize): UiBounds {
  return {
    left: Math.round(bounds.left * screen.width),
    top: Math.round(bounds.top * screen.height),
    right: Math.round(bounds.right * screen.width),
    bottom: Math.round(bounds.bottom * screen.height),
  };
}

export function boundsContainPoint(bounds: UiBounds, point: MemoryPoint): boolean {
  return (
    point.x >= bounds.left &&
    point.x <= bounds.right &&
    point.y >= bounds.top &&
    point.y <= bounds.bottom
  );
}

function boundsArea(bounds: UiBounds): number {
  return Math.max(0, bounds.right - bounds.left) * Math.max(0, bounds.bottom - bounds.top);
}

/**
 * Reverse-resolves a tapped point to the node that was clicked: nodes containing the point,
 * preferring clickable ones and, inside those, the smallest (deepest) node.
 */
export function anchorFromPoint(
  nodes: UiNode[],
  point: MemoryPoint,
  screen: ScreenSize,
): MemoryAnchor | undefined {
  const hits = nodes.filter((node) => boundsContainPoint(node.bounds, point));
  if (hits.length === 0) return undefined;
  const clickable = hits.filter((node) => node.clickable);
  const pool = clickable.length > 0 ? clickable : hits;
  const best = [...pool].sort(
    (left, right) => boundsArea(left.bounds) - boundsArea(right.bounds),
  )[0];
  if (!best) return undefined;
  const anchor: MemoryAnchor = { relBounds: relativeBounds(best.bounds, screen) };
  if (best.id) anchor.id = best.id;
  if (best.text) anchor.text = best.text;
  if (best.desc) anchor.desc = best.desc;
  if (best.className) anchor.className = best.className;
  return anchor;
}

function intersectionArea(left: UiBounds, right: UiBounds): number {
  const width = Math.min(left.right, right.right) - Math.max(left.left, right.left);
  const height = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
  if (width <= 0 || height <= 0) return 0;
  return width * height;
}

function iou(left: UiBounds, right: UiBounds): number {
  const inter = intersectionArea(left, right);
  if (inter === 0) return 0;
  const union = boundsArea(left) + boundsArea(right) - inter;
  return union > 0 ? inter / union : 0;
}

function boundsDistance(left: UiBounds, right: UiBounds): number {
  const leftCenterX = (left.left + left.right) / 2;
  const leftCenterY = (left.top + left.bottom) / 2;
  const rightCenterX = (right.left + right.right) / 2;
  const rightCenterY = (right.top + right.bottom) / 2;
  return Math.hypot(leftCenterX - rightCenterX, leftCenterY - rightCenterY);
}

const MIN_BOUNDS_IOU = 0.3;

/**
 * Finds the node matching an anchor, degrading id → text → desc → relative bounds.
 * Returns undefined when nothing matches so the replayer can decide to stop.
 */
export function resolveAnchor(
  nodes: UiNode[],
  anchor: MemoryAnchor,
  screen: ScreenSize,
): UiNode | undefined {
  if (anchor.id) {
    const byId = nodes.filter((node) => node.id === anchor.id);
    if (byId.length === 1) return byId[0];
    if (byId.length > 1) {
      if (anchor.text) {
        const withText = byId.find((node) => node.text === anchor.text);
        if (withText) return withText;
      }
      if (anchor.desc) {
        const withDesc = byId.find((node) => node.desc === anchor.desc);
        if (withDesc) return withDesc;
      }
      return [...byId].sort(
        (left, right) =>
          boundsDistance(left.bounds, expectedBounds(anchor, screen)) -
          boundsDistance(right.bounds, expectedBounds(anchor, screen)),
      )[0];
    }
  }
  if (anchor.text) {
    const matches = nodes.filter((node) => node.text === anchor.text);
    if (matches.length > 0) return closestToExpected(matches, anchor, screen);
  }
  if (anchor.desc) {
    const matches = nodes.filter((node) => node.desc === anchor.desc);
    if (matches.length > 0) return closestToExpected(matches, anchor, screen);
  }
  return resolveByBounds(nodes, anchor, screen);
}

function expectedBounds(anchor: MemoryAnchor, screen: ScreenSize): UiBounds {
  return absoluteBounds(anchor.relBounds, screen);
}

function closestToExpected(
  nodes: UiNode[],
  anchor: MemoryAnchor,
  screen: ScreenSize,
): UiNode | undefined {
  const expected = expectedBounds(anchor, screen);
  return [...nodes].sort(
    (left, right) => boundsDistance(left.bounds, expected) - boundsDistance(right.bounds, expected),
  )[0];
}

function resolveByBounds(
  nodes: UiNode[],
  anchor: MemoryAnchor,
  screen: ScreenSize,
): UiNode | undefined {
  const expected = expectedBounds(anchor, screen);
  let best: { node: UiNode; score: number; distance: number } | undefined;
  for (const node of nodes) {
    const score = iou(node.bounds, expected);
    if (score < MIN_BOUNDS_IOU) continue;
    const distance = boundsDistance(node.bounds, expected);
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { node, score, distance };
    }
  }
  return best?.node;
}

export function describeAction(
  action: MemoryAction,
  anchor?: MemoryAnchor,
  locale: ServerLocale = 'zh',
): string {
  switch (action.tool) {
    case 'tap': {
      const long = (action.durationMs ?? 0) > 0;
      const target = anchorLabel(anchor) ?? `(${action.x}, ${action.y})`;
      return t(locale, long ? 'step.longPress' : 'step.tap', { target });
    }
    case 'swipe':
      return t(locale, 'step.swipe', {
        fromX: action.fromX,
        fromY: action.fromY,
        toX: action.toX,
        toY: action.toY,
      });
    case 'type':
      return t(locale, 'step.type', { text: truncate(action.text, 24) });
    case 'key':
      return t(locale, 'step.key', { key: action.key });
    case 'app': {
      const target = action.packageName || action.appName || t(locale, 'step.appDefault');
      return t(locale, 'step.app', { target });
    }
    default:
      return t(locale, 'step.unknown');
  }
}

function anchorLabel(anchor: MemoryAnchor | undefined): string | undefined {
  if (!anchor) return undefined;
  const label = anchor.text || anchor.desc || anchor.id;
  return label ? truncate(label, 24) : undefined;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Appends steps to a memory, refusing to mix recording sources in one memory. */
export function appendSteps(
  memory: Memory,
  source: MemorySource,
  steps: MemoryStep[],
  now = new Date().toISOString(),
): Memory {
  if (memory.source !== source) {
    throw new LocaleError('memory.sourceMismatch', {
      memorySource: memory.source,
      source,
    });
  }
  return { ...memory, steps: [...memory.steps, ...steps], updatedAt: now };
}

export interface UiBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface UiNode {
  index: number;
  text?: string;
  desc?: string;
  id?: string;
  className?: string;
  bounds: UiBounds;
  clickable: boolean;
  longClickable: boolean;
  scrollable: boolean;
}

const MAX_TEXT_LENGTH = 80;
const MAX_NODES = 120;

/** Extracts the XML document from `uiautomator dump` output (which prints a status line first). */
export function extractUiXml(output: string): string {
  const start = output.indexOf('<?xml');
  const hierarchyStart = start >= 0 ? start : output.indexOf('<hierarchy');
  const end = output.lastIndexOf('>');
  if (hierarchyStart < 0 || end <= hierarchyStart) {
    return '';
  }
  return output.slice(hierarchyStart, end + 1);
}

/** Parses a `uiautomator dump` XML document into a compact, indexed node list. */
export function parseUiDump(xml: string): UiNode[] {
  const nodes: UiNode[] = [];
  const nodePattern = /<node\b([^>]*)>/g;
  let match: RegExpExecArray | null;

  while ((match = nodePattern.exec(xml)) !== null && nodes.length < MAX_NODES) {
    const attrs = parseAttributes(match[1] ?? '');
    const text = truncate(attrs.text);
    const desc = truncate(attrs['content-desc']);
    const id = attrs['resource-id'] || undefined;
    const clickable = attrs.clickable === 'true';
    const longClickable = attrs['long-clickable'] === 'true';
    const scrollable = attrs.scrollable === 'true';
    const hasContent = Boolean(text || desc || id);
    if (!hasContent && !clickable && !longClickable && !scrollable) continue;
    const bounds = parseBounds(attrs.bounds);
    if (!bounds) continue;
    nodes.push({
      index: nodes.length,
      text,
      desc,
      id,
      className: shortClassName(attrs.class),
      bounds,
      clickable,
      longClickable,
      scrollable,
    });
  }

  return nodes;
}

export function formatUiNodes(nodes: UiNode[]): string {
  if (nodes.length === 0) {
    return '控件树为空（当前界面可能没有可读的控件，试试 screenshot）。';
  }
  const lines = [`控件树（共 ${nodes.length} 个节点，用 tap 的 node 参数按序号点击）：`];
  for (const node of nodes) {
    const parts = [`[${node.index}]`];
    if (node.text) parts.push(`text=${quote(node.text)}`);
    if (node.desc) parts.push(`desc=${quote(node.desc)}`);
    if (node.id) parts.push(`id=${node.id}`);
    if (node.className) parts.push(`class=${node.className}`);
    const flags: string[] = [];
    if (node.clickable) flags.push('clickable');
    if (node.longClickable) flags.push('longClickable');
    if (node.scrollable) flags.push('scrollable');
    if (flags.length > 0) parts.push(flags.join(','));
    parts.push(
      `bounds=[${node.bounds.left},${node.bounds.top}][${node.bounds.right},${node.bounds.bottom}]`,
    );
    lines.push(parts.join(' '));
  }
  return lines.join('\n');
}

export function nodeCenter(node: UiNode): { x: number; y: number } {
  return {
    x: Math.round((node.bounds.left + node.bounds.right) / 2),
    y: Math.round((node.bounds.top + node.bounds.bottom) / 2),
  };
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([\w-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    attrs[match[1]!] = decodeXmlEntities(match[2] ?? '');
  }
  return attrs;
}

function parseBounds(raw: string | undefined): UiBounds | undefined {
  if (!raw) return undefined;
  const match = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(raw);
  if (!match) return undefined;
  return {
    left: Number.parseInt(match[1]!, 10),
    top: Number.parseInt(match[2]!, 10),
    right: Number.parseInt(match[3]!, 10),
    bottom: Number.parseInt(match[4]!, 10),
  };
}

function truncate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_TEXT_LENGTH ? `${trimmed.slice(0, MAX_TEXT_LENGTH)}…` : trimmed;
}

function shortClassName(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parts = value.split('.');
  return parts[parts.length - 1];
}

function quote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number.parseInt(code, 10)));
}

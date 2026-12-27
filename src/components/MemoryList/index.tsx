import { HistoryOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import type { Memory } from '../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../server/memory/replay-history';
import { formatTimestamp } from '@/services/memoryFormat';

export interface MemoryListItem {
  memory: Memory;
  lastRun?: ReplayRunResult;
}

export interface MemoryListProps {
  items: MemoryListItem[];
  activeId?: string;
  onSelect: (memoryId: string) => void;
  collapsed?: boolean;
}

export function sourceLabel(source: Memory['source']) {
  return source === 'manual' ? '手动录制' : 'Agent 录制';
}

export function runStatusLabel(lastRun: ReplayRunResult | undefined) {
  if (!lastRun) return '未运行';
  if (lastRun.status === 'ok') return '上次成功';
  if (lastRun.status === 'cancelled') return '上次已取消';
  return '上次失败';
}

export function MemoryList({ items, activeId, onSelect, collapsed = false }: MemoryListProps) {
  if (collapsed) {
    return (
      <div className="memory-list is-collapsed" aria-label="记忆列表">
        {items.map(({ memory }) => (
          <Tooltip key={memory.id} title={memory.name} placement="right">
            <button
              type="button"
              className={`memory-rail-item${activeId === memory.id ? ' is-active' : ''}`}
              aria-label={memory.name}
              onClick={() => onSelect(memory.id)}
            >
              <HistoryOutlined />
            </button>
          </Tooltip>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <p className="memory-empty">
        还没有记忆。在右侧手机画面点「开始录制」，或在对话里开始 Agent 录制。
      </p>
    );
  }

  return (
    <ul className="memory-list" aria-label="记忆列表">
      {items.map(({ memory, lastRun }) => (
        <li key={memory.id}>
          <button
            type="button"
            className={`memory-item${activeId === memory.id ? ' is-active' : ''}`}
            aria-current={activeId === memory.id ? 'true' : undefined}
            onClick={() => onSelect(memory.id)}
          >
            <span className="memory-item-title">{memory.name}</span>
            <span className="memory-item-meta">
              <span className={`memory-source-badge is-${memory.source}`}>
                {sourceLabel(memory.source)}
              </span>
              <span>{memory.steps.length} 步</span>
            </span>
            <span className="memory-item-meta">
              <span
                className={`memory-run-status${
                  lastRun
                    ? lastRun.status === 'ok'
                      ? ' is-ok'
                      : lastRun.status === 'cancelled'
                        ? ' is-cancelled'
                        : ' is-failed'
                    : ''
                }`}
              >
                {runStatusLabel(lastRun)}
              </span>
              <span>
                {memory.nextRunAt ? `下次 ${formatTimestamp(memory.nextRunAt)}` : '未调度'}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

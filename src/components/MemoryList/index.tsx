import { HistoryOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import type { Memory } from '../../../server/memory/memory-model';
import type { ReplayRunResult } from '../../../server/memory/replay-history';
import { useI18n, type TranslateFn } from '@/i18n';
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

export function sourceLabel(source: Memory['source'], t: TranslateFn) {
  return source === 'manual' ? t('memory.source.manual') : t('memory.source.agent');
}

export function runStatusLabel(lastRun: ReplayRunResult | undefined, t: TranslateFn) {
  if (!lastRun) return t('memory.status.never');
  if (lastRun.status === 'ok') return t('memory.status.ok');
  if (lastRun.status === 'cancelled') return t('memory.status.cancelled');
  return t('memory.status.failed');
}

export function MemoryList({ items, activeId, onSelect, collapsed = false }: MemoryListProps) {
  const { t } = useI18n();

  if (collapsed) {
    return (
      <div className="memory-list is-collapsed" aria-label={t('memory.listAria')}>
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
    return <p className="memory-empty">{t('memory.emptyList')}</p>;
  }

  return (
    <ul className="memory-list" aria-label={t('memory.listAria')}>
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
                {sourceLabel(memory.source, t)}
              </span>
              <span>{t('memory.stepsCount', { count: memory.steps.length })}</span>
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
                {runStatusLabel(lastRun, t)}
              </span>
              <span>
                {memory.nextRunAt
                  ? t('memory.nextRun', { time: formatTimestamp(memory.nextRunAt) })
                  : t('memory.unscheduled')}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

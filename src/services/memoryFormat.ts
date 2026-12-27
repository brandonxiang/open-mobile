import type { MemorySchedule } from '../../server/memory/schedule';
import type { MessageKey, TranslateFn } from '@/i18n';

const pad = (value: number) => String(value).padStart(2, '0');

/** Local `MM-DD HH:mm` label for ISO timestamps; returns the raw string when unparsable. */
export function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m${seconds}s`;
}

/** Localized one-line description of a replay schedule, e.g. "每天 09:00" / "Daily 09:00". */
export function describeSchedule(schedule: MemorySchedule, t: TranslateFn): string {
  const rule = schedule.rule;
  if (rule.kind === 'interval') return t('schedule.interval', { minutes: rule.everyMinutes });
  if (rule.kind === 'daily') return t('schedule.daily', { at: rule.at });
  const days = [...rule.days]
    .sort((left, right) => left - right)
    .map((day) => t(`weekday.short.${day}` as MessageKey))
    .join(t('schedule.daySeparator'));
  return t('schedule.weekly', { days, at: rule.at });
}

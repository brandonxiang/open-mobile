import { LocaleError, t, type ServerLocale } from '../i18n';

export type ScheduleRule =
  | { kind: 'interval'; everyMinutes: number }
  | { kind: 'daily'; at: string }
  | { kind: 'weekly'; days: number[]; at: string };

export interface MemorySchedule {
  enabled: boolean;
  rule: ScheduleRule;
}

const AT_PATTERN = /^(\d{1,2}):(\d{2})$/;

function parseAt(value: unknown): { hours: number; minutes: number } {
  if (typeof value !== 'string') {
    throw new LocaleError('schedule.invalidFormat');
  }
  const match = AT_PATTERN.exec(value.trim());
  if (!match) throw new LocaleError('schedule.invalidFormat');
  const hours = Number.parseInt(match[1]!, 10);
  const minutes = Number.parseInt(match[2]!, 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new LocaleError('schedule.outOfRange');
  }
  return { hours, minutes };
}

/** Validates a schedule payload from API input and returns a normalized copy. */
export function normalizeSchedule(input: unknown): MemorySchedule {
  if (!input || typeof input !== 'object') {
    throw new LocaleError('schedule.invalidConfig');
  }
  const record = input as { enabled?: unknown; rule?: unknown };
  const enabled = record.enabled === true;
  const ruleInput = record.rule;
  if (!ruleInput || typeof ruleInput !== 'object') {
    throw new LocaleError('schedule.missingRule');
  }
  const ruleRecord = ruleInput as {
    kind?: unknown;
    everyMinutes?: unknown;
    at?: unknown;
    days?: unknown;
  };
  if (ruleRecord.kind === 'interval') {
    const everyMinutes = ruleRecord.everyMinutes;
    if (typeof everyMinutes !== 'number' || !Number.isFinite(everyMinutes) || everyMinutes < 1) {
      throw new LocaleError('schedule.invalidInterval');
    }
    return { enabled, rule: { kind: 'interval', everyMinutes: Math.round(everyMinutes) } };
  }
  if (ruleRecord.kind === 'daily') {
    const at = ruleRecord.at;
    parseAt(at);
    return { enabled, rule: { kind: 'daily', at: (at as string).trim() } };
  }
  if (ruleRecord.kind === 'weekly') {
    const at = ruleRecord.at;
    parseAt(at);
    const days = ruleRecord.days;
    if (
      !Array.isArray(days) ||
      days.length === 0 ||
      !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    ) {
      throw new LocaleError('schedule.invalidDays');
    }
    const normalizedDays = [...new Set(days as number[])].sort((left, right) => left - right);
    return { enabled, rule: { kind: 'weekly', days: normalizedDays, at: (at as string).trim() } };
  }
  throw new LocaleError('schedule.unsupportedKind');
}

/** Human-readable summary of a schedule rule. */
export function formatSchedule(schedule: MemorySchedule, locale: ServerLocale = 'zh'): string {
  const rule = schedule.rule;
  if (rule.kind === 'interval') {
    return t(locale, 'schedule.interval', { minutes: rule.everyMinutes });
  }
  if (rule.kind === 'daily') return t(locale, 'schedule.daily', { at: rule.at });
  const days = rule.days
    .map((day) => t(locale, `weekday.short.${day}` as Parameters<typeof t>[1]))
    .join(t(locale, 'schedule.daySeparator'));
  return t(locale, 'schedule.weekly', { days, at: rule.at });
}

/** Next run timestamp for a schedule, or undefined when the schedule is disabled. */
export function computeNextRunAt(schedule: MemorySchedule, from: Date): string | undefined {
  if (!schedule.enabled) return undefined;
  const rule = schedule.rule;
  if (rule.kind === 'interval') {
    return new Date(from.getTime() + rule.everyMinutes * 60_000).toISOString();
  }
  const { hours, minutes } = parseAt(rule.at);
  if (rule.kind === 'daily') {
    const candidate = new Date(from);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() <= from.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.toISOString();
  }
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(from);
    candidate.setDate(candidate.getDate() + offset);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() <= from.getTime()) continue;
    if (!rule.days.includes(candidate.getDay())) continue;
    return candidate.toISOString();
  }
  return undefined;
}

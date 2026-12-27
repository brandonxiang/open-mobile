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
    throw new Error('计划时间格式应为 HH:mm');
  }
  const match = AT_PATTERN.exec(value.trim());
  if (!match) throw new Error('计划时间格式应为 HH:mm');
  const hours = Number.parseInt(match[1]!, 10);
  const minutes = Number.parseInt(match[2]!, 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error('计划时间超出范围（HH 0-23，mm 0-59）');
  }
  return { hours, minutes };
}

/** Validates a schedule payload from API input and returns a normalized copy. */
export function normalizeSchedule(input: unknown): MemorySchedule {
  if (!input || typeof input !== 'object') {
    throw new Error('计划配置格式不正确');
  }
  const record = input as { enabled?: unknown; rule?: unknown };
  const enabled = record.enabled === true;
  const ruleInput = record.rule;
  if (!ruleInput || typeof ruleInput !== 'object') {
    throw new Error('缺少计划规则 rule');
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
      throw new Error('间隔计划的 everyMinutes 必须是大于等于 1 的数字');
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
      throw new Error('每周计划的 days 必须是 0-6 之间的非空数组');
    }
    const normalizedDays = [...new Set(days as number[])].sort((left, right) => left - right);
    return { enabled, rule: { kind: 'weekly', days: normalizedDays, at: (at as string).trim() } };
  }
  throw new Error('不支持的计划类型（支持 interval / daily / weekly）');
}

/** Human-readable summary of a schedule rule. */
export function formatSchedule(schedule: MemorySchedule): string {
  const rule = schedule.rule;
  if (rule.kind === 'interval') return `每 ${rule.everyMinutes} 分钟`;
  if (rule.kind === 'daily') return `每天 ${rule.at}`;
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const days = rule.days.map((day) => weekdays[day] ?? '?').join('、');
  return `每周${days} ${rule.at}`;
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

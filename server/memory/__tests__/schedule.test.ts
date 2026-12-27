// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { computeNextRunAt, formatSchedule, normalizeSchedule } from '../schedule';

describe('normalizeSchedule', () => {
  it('accepts interval, daily and weekly rules', () => {
    expect(
      normalizeSchedule({ enabled: true, rule: { kind: 'interval', everyMinutes: 15 } }),
    ).toEqual({ enabled: true, rule: { kind: 'interval', everyMinutes: 15 } });
    expect(normalizeSchedule({ enabled: false, rule: { kind: 'daily', at: '9:05' } })).toEqual({
      enabled: false,
      rule: { kind: 'daily', at: '9:05' },
    });
    expect(
      normalizeSchedule({ enabled: true, rule: { kind: 'weekly', days: [5, 1, 5], at: '08:00' } }),
    ).toEqual({
      enabled: true,
      rule: { kind: 'weekly', days: [1, 5], at: '08:00' },
    });
  });

  it('rejects malformed schedules', () => {
    expect(() => normalizeSchedule(undefined)).toThrow(/格式不正确/);
    expect(() => normalizeSchedule({ enabled: true })).toThrow(/缺少计划规则/);
    expect(() => normalizeSchedule({ rule: { kind: 'monthly' } })).toThrow(/不支持的计划类型/);
    expect(() => normalizeSchedule({ rule: { kind: 'interval', everyMinutes: 0 } })).toThrow(
      /everyMinutes/,
    );
    expect(() => normalizeSchedule({ rule: { kind: 'daily', at: '25:00' } })).toThrow(/超出范围/);
    expect(() => normalizeSchedule({ rule: { kind: 'daily', at: '9am' } })).toThrow(/HH:mm/);
    expect(() => normalizeSchedule({ rule: { kind: 'weekly', days: [], at: '08:00' } })).toThrow(
      /days/,
    );
    expect(() => normalizeSchedule({ rule: { kind: 'weekly', days: [7], at: '08:00' } })).toThrow(
      /days/,
    );
  });
});

describe('computeNextRunAt', () => {
  const interval = normalizeSchedule({
    enabled: true,
    rule: { kind: 'interval', everyMinutes: 15 },
  });
  const daily = normalizeSchedule({ enabled: true, rule: { kind: 'daily', at: '09:30' } });

  it('adds the interval to the reference time', () => {
    const from = new Date(2026, 0, 5, 8, 0, 0);
    expect(computeNextRunAt(interval, from)).toBe(new Date(2026, 0, 5, 8, 15, 0).toISOString());
  });

  it('returns undefined when the schedule is disabled', () => {
    expect(computeNextRunAt({ ...interval, enabled: false }, new Date(2026, 0, 5))).toBeUndefined();
  });

  it('picks today for a daily schedule that is still ahead, tomorrow otherwise', () => {
    expect(computeNextRunAt(daily, new Date(2026, 0, 5, 8, 0, 0))).toBe(
      new Date(2026, 0, 5, 9, 30, 0).toISOString(),
    );
    expect(computeNextRunAt(daily, new Date(2026, 0, 5, 9, 30, 0))).toBe(
      new Date(2026, 0, 6, 9, 30, 0).toISOString(),
    );
    expect(computeNextRunAt(daily, new Date(2026, 0, 5, 12, 0, 0))).toBe(
      new Date(2026, 0, 6, 9, 30, 0).toISOString(),
    );
  });

  it('finds the next matching weekday for a weekly schedule', () => {
    // 2026-01-05 is a Monday (getDay() === 1).
    const monday = new Date(2026, 0, 5, 8, 0, 0);
    const wednesday = normalizeSchedule({
      enabled: true,
      rule: { kind: 'weekly', days: [3], at: '09:00' },
    });
    expect(computeNextRunAt(wednesday, monday)).toBe(new Date(2026, 0, 7, 9, 0, 0).toISOString());

    const mondayNoon = normalizeSchedule({
      enabled: true,
      rule: { kind: 'weekly', days: [1], at: '09:00' },
    });
    // Monday 09:00 already passed at 10:00 → next Monday.
    expect(computeNextRunAt(mondayNoon, new Date(2026, 0, 5, 10, 0, 0))).toBe(
      new Date(2026, 0, 12, 9, 0, 0).toISOString(),
    );
  });
});

describe('formatSchedule', () => {
  it('formats each rule kind', () => {
    expect(
      formatSchedule(
        normalizeSchedule({ enabled: true, rule: { kind: 'interval', everyMinutes: 30 } }),
      ),
    ).toBe('每 30 分钟');
    expect(
      formatSchedule(normalizeSchedule({ enabled: true, rule: { kind: 'daily', at: '09:00' } })),
    ).toBe('每天 09:00');
    expect(
      formatSchedule(
        normalizeSchedule({ enabled: true, rule: { kind: 'weekly', days: [1, 3], at: '08:30' } }),
      ),
    ).toBe('每周一、三 08:30');
  });

  it('formats schedules in English', () => {
    expect(
      formatSchedule(
        normalizeSchedule({ enabled: true, rule: { kind: 'interval', everyMinutes: 30 } }),
        'en',
      ),
    ).toBe('Every 30 min');
    expect(
      formatSchedule(
        normalizeSchedule({ enabled: true, rule: { kind: 'daily', at: '09:00' } }),
        'en',
      ),
    ).toBe('Daily 09:00');
    expect(
      formatSchedule(
        normalizeSchedule({ enabled: true, rule: { kind: 'weekly', days: [1, 3], at: '08:30' } }),
        'en',
      ),
    ).toBe('Weekly Mon, Wed 08:30');
  });
});

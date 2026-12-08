import { describe, expect, it } from 'vitest';
import { nextRunAt } from '../../src/modules/email/mailings.js';

const base = { weekday: null, monthDay: null, endDate: null } as const;
const iso = (d: Date | null) => d?.toISOString() ?? null;

describe('mailing schedule (India time)', () => {
  it('once: the set day and time, then nothing', () => {
    const m = { ...base, frequency: 'ONCE' as const, sendTime: '09:30', startDate: '2026-12-01' };
    expect(iso(nextRunAt(m, new Date('2026-11-29T10:00:00Z')))).toBe('2026-12-01T04:00:00.000Z');
    expect(nextRunAt(m, new Date('2026-12-01T04:00:00Z'))).toBeNull();
  });
  it('daily: later today, else tomorrow', () => {
    const m = { ...base, frequency: 'DAILY' as const, sendTime: '18:00', startDate: '2026-11-01' };
    // 29 Nov 17:00 IST → 18:00 IST today
    expect(iso(nextRunAt(m, new Date('2026-11-29T11:30:00Z')))).toBe('2026-11-29T12:30:00.000Z');
    // 29 Nov 18:00 IST exactly → tomorrow
    expect(iso(nextRunAt(m, new Date('2026-11-29T12:30:00Z')))).toBe('2026-11-30T12:30:00.000Z');
  });
  it('weekly on Monday', () => {
    const m = {
      ...base,
      frequency: 'WEEKLY' as const,
      weekday: 1,
      sendTime: '08:00',
      startDate: '2026-11-01',
    };
    // Sun 29 Nov 2026 → Mon 30 Nov 08:00 IST
    expect(iso(nextRunAt(m, new Date('2026-11-29T10:00:00Z')))).toBe('2026-11-30T02:30:00.000Z');
  });
  it('monthly on the 31st uses the last day of a short month', () => {
    const m = {
      ...base,
      frequency: 'MONTHLY' as const,
      monthDay: 31,
      sendTime: '10:00',
      startDate: '2026-01-01',
    };
    expect(iso(nextRunAt(m, new Date('2027-02-01T00:00:00Z')))).toBe('2027-02-28T04:30:00.000Z');
  });
  it('stops after the end date and waits for the start date', () => {
    const m = {
      ...base,
      frequency: 'DAILY' as const,
      sendTime: '09:00',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
    };
    expect(iso(nextRunAt(m, new Date('2026-11-29T00:00:00Z')))).toBe('2026-12-10T03:30:00.000Z');
    expect(nextRunAt(m, new Date('2026-12-11T04:00:00Z'))).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { istDayStart, nextIstMidnight } from '../../src/shared/time.js';

describe('IST day boundaries (daily sending limit)', () => {
  it('23:59 IST belongs to the same IST day', () =>
    expect(istDayStart(new Date('2026-11-29T18:29:00Z')).toISOString()).toBe(
      '2026-11-28T18:30:00.000Z',
    ));
  it('00:01 IST starts a new day', () =>
    expect(istDayStart(new Date('2026-11-29T18:31:00Z')).toISOString()).toBe(
      '2026-11-29T18:30:00.000Z',
    ));
  it('next midnight', () =>
    expect(nextIstMidnight(new Date('2026-11-29T18:29:00Z')).toISOString()).toBe(
      '2026-11-29T18:30:00.000Z',
    ));
});

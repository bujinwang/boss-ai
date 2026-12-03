import { describe, expect, it } from 'vitest';
import { dateInZone, timezoneOffsetMs, zonedDateTimeToUtc } from '../lib/dates';

describe('timezone date helpers', () => {
  it('attributes UTC instants to the store local date', () => {
    // 05:30Z on June 2 is 23:30 on June 1 in Edmonton (MDT, UTC-6).
    expect(dateInZone(new Date('2025-06-02T05:30:00Z'), 'America/Edmonton')).toBe('2025-06-01');
    expect(dateInZone(new Date('2025-06-02T06:30:00Z'), 'America/Edmonton')).toBe('2025-06-02');
    expect(dateInZone(new Date('2025-06-02T06:30:00Z'), 'UTC')).toBe('2025-06-02');
  });

  it('reports daylight-saving offsets', () => {
    expect(timezoneOffsetMs(new Date('2025-01-15T12:00:00Z'), 'America/Edmonton')).toBe(
      -7 * 3_600_000,
    );
    expect(timezoneOffsetMs(new Date('2025-07-15T12:00:00Z'), 'America/Edmonton')).toBe(
      -6 * 3_600_000,
    );
  });

  it('converts local midnight to the matching UTC instant', () => {
    expect(zonedDateTimeToUtc('2025-06-01', '00:00', 'America/Edmonton').toISOString()).toBe(
      '2025-06-01T06:00:00.000Z',
    );
    expect(zonedDateTimeToUtc('2025-12-01', '00:00', 'America/Edmonton').toISOString()).toBe(
      '2025-12-01T07:00:00.000Z',
    );
  });

  it('handles both daylight-saving transition days', () => {
    expect(zonedDateTimeToUtc('2025-03-09', '00:00', 'America/Edmonton').toISOString()).toBe(
      '2025-03-09T07:00:00.000Z',
    );
    expect(zonedDateTimeToUtc('2025-03-10', '00:00', 'America/Edmonton').toISOString()).toBe(
      '2025-03-10T06:00:00.000Z',
    );
    expect(zonedDateTimeToUtc('2025-11-02', '00:00', 'America/Edmonton').toISOString()).toBe(
      '2025-11-02T06:00:00.000Z',
    );
  });
});

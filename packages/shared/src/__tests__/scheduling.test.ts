import { describe, expect, it } from 'vitest';
import {
  ALBERTA_DEFAULT_POLICY,
  findReplacementCandidates,
  generateSchedule,
  validateShiftSet,
  type StaffProfile,
} from '../scheduling';

const alice: StaffProfile = {
  id: 'alice',
  name: 'Alice',
  certifications: ['food_handler'],
  availability: [
    { weekday: 'mon', start: '09:00', end: '17:00' },
    { weekday: 'sat', start: '09:00', end: '18:00' },
  ],
};

const bob: StaffProfile = {
  id: 'bob',
  name: 'Bob',
  certifications: [],
  availability: [{ weekday: 'mon', start: '09:00', end: '22:00' }],
};

describe('scheduling', () => {
  it('accepts a compliant shift', () => {
    const violations = validateShiftSet(
      [{ id: 's1', staffId: 'alice', date: '2026-12-07', start: '10:00', end: '16:00' }],
      [alice],
    );
    expect(violations.filter((v) => v.severity === 'error')).toHaveLength(0);
  });

  it('blocks a shift outside availability and without a certificate', () => {
    const violations = validateShiftSet(
      [{ id: 's1', staffId: 'bob', date: '2026-12-08', start: '10:00', end: '12:00' }],
      [bob],
    );
    expect(violations.map((v) => v.code)).toContain('MISSING_CERTIFICATION');
    expect(violations.map((v) => v.code)).toContain('OUTSIDE_AVAILABILITY');
  });

  it('detects overlapping shifts', () => {
    const violations = validateShiftSet(
      [
        { id: 's1', staffId: 'alice', date: '2026-12-07', start: '10:00', end: '14:00' },
        { id: 's2', staffId: 'alice', date: '2026-12-07', start: '13:00', end: '16:00' },
      ],
      [alice],
    );
    expect(violations.some((v) => v.code === 'OVERLAP')).toBe(true);
  });

  it('flags insufficient rest between shifts', () => {
    const violations = validateShiftSet(
      [
        { id: 's1', staffId: 'alice', date: '2026-12-07', start: '16:00', end: '22:00' },
        { id: 's2', staffId: 'alice', date: '2026-12-08', start: '05:00', end: '08:00' },
      ],
      [alice],
    );
    expect(violations.some((v) => v.code === 'INSUFFICIENT_REST')).toBe(true);
  });

  it('ranks eligible replacements first', () => {
    const candidates = findReplacementCandidates(
      { id: 's1', staffId: 'absent', date: '2026-12-05', start: '10:00', end: '16:00' },
      [],
      [alice, bob],
      ALBERTA_DEFAULT_POLICY,
    );
    expect(candidates[0]?.staffId).toBe('alice');
    expect(candidates[0]?.eligible).toBe(true);
    expect(candidates.find((c) => c.staffId === 'bob')?.eligible).toBe(false);
  });

  it('generates an explainable schedule and reports unfilled demand', () => {
    const result = generateSchedule(
      [
        { date: '2026-12-07', start: '10:00', end: '16:00', count: 1 },
        { date: '2026-12-08', start: '10:00', end: '16:00', count: 1 },
      ],
      [alice],
    );
    expect(result.shifts).toHaveLength(1);
    expect(result.unfilled).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import { formatCad, parseCadInput, percentOf, toCents } from '../money';

describe('money', () => {
  it('parses CAD strings into integer cents', () => {
    expect(toCents('C$1,240.50')).toBe(124050);
    expect(toCents('0.01')).toBe(1);
    expect(toCents('-42')).toBe(-4200);
  });

  it('rejects invalid values', () => {
    expect(() => toCents('12.345')).toThrow();
    expect(parseCadInput('abc')).toBeNull();
  });

  it('formats CAD', () => {
    expect(formatCad(124050)).toBe('C$1,240.50');
    expect(formatCad(124050, { decimals: false })).toBe('C$1,241');
  });

  it('computes percentage in cents without floats leaking', () => {
    expect(percentOf(10_000, 15)).toBe(1500);
  });
});

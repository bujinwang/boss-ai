import { describe, expect, it } from 'vitest';
import { calculatePayrollLine, resolveRates } from '../payroll';

describe('payroll', () => {
  it('produces a balanced pay line', () => {
    const line = calculatePayrollLine({
      staffId: 'staff-1',
      grossCents: 200_000,
      taxYear: 2025,
      payPeriodsPerYear: 26,
    });
    expect(line.grossCents).toBe(200_000);
    expect(line.cppCents).toBeGreaterThan(0);
    expect(line.eiCents).toBeGreaterThan(0);
    expect(line.deductionsCents).toBe(
      line.cppCents + line.eiCents + line.federalTaxCents + line.provincialTaxCents,
    );
    expect(line.netCents).toBe(line.grossCents - line.deductionsCents);
    expect(line.netCents).toBeLessThan(line.grossCents);
  });

  it('stops CPP deductions once the annual maximum is reached', () => {
    const rates = resolveRates(2025);
    const line = calculatePayrollLine({
      staffId: 'staff-1',
      grossCents: 300_000,
      ytdCppCents: rates.cpp.maxEmployeeContributionCents,
      taxYear: 2025,
    });
    expect(line.cppCents).toBe(0);
  });

  it('marks provisional rate years', () => {
    const line = calculatePayrollLine({
      staffId: 'staff-1',
      grossCents: 200_000,
      taxYear: 2026,
    });
    expect(line.provisionalRates).toBe(true);
    expect(line.warnings.length).toBeGreaterThan(0);
  });
});

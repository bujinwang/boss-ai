import { describe, expect, it } from 'vitest';
import { calculateHourlyPay, calculatePayrollLine, resolveRates } from '../payroll';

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

describe('Alberta overtime pay', () => {
  const days = (entries: Array<[string, number]>) =>
    entries.map(([date, hours]) => ({ date, hours }));

  it('pays straight time when no daily or weekly threshold is exceeded', () => {
    const pay = calculateHourlyPay(
      days([
        ['2025-06-02', 8],
        ['2025-06-03', 8],
        ['2025-06-04', 8],
        ['2025-06-05', 8],
        ['2025-06-06', 8],
      ]),
      2_000,
    );
    expect(pay.totalHours).toBe(40);
    expect(pay.regularHours).toBe(40);
    expect(pay.overtimeHours).toBe(0);
    expect(pay.grossCents).toBe(80_000);
    expect(pay.overtimePremiumCents).toBe(0);
    expect(pay.warnings).toHaveLength(0);
  });

  it('pays 1.5x for hours over 8 per day', () => {
    const pay = calculateHourlyPay(
      days([
        ['2025-06-02', 10],
        ['2025-06-03', 10],
      ]),
      2_000,
    );
    expect(pay.regularHours).toBe(16);
    expect(pay.overtimeHours).toBe(4);
    expect(pay.regularPayCents).toBe(32_000);
    expect(pay.overtimePayCents).toBe(12_000);
    expect(pay.overtimePremiumCents).toBe(4_000);
    expect(pay.grossCents).toBe(44_000);
    expect(pay.warnings.length).toBe(1);
  });

  it('uses the greater of daily and weekly overtime without double counting', () => {
    // 9h × 5 days = 45h: daily OT 5h, weekly OT 1h → pay 5h at 1.5×.
    const pay = calculateHourlyPay(
      days([
        ['2025-06-02', 9],
        ['2025-06-03', 9],
        ['2025-06-04', 9],
        ['2025-06-05', 9],
        ['2025-06-06', 9],
      ]),
      2_000,
    );
    expect(pay.dailyOvertimeHours).toBe(5);
    expect(pay.weeklyOvertimeHours).toBe(1);
    expect(pay.overtimeHours).toBe(5);
    expect(pay.grossCents).toBe(40 * 2_000 + 5 * 2_000 * 1.5);
  });

  it('pays weekly overtime when no single day exceeds the daily threshold', () => {
    // 8h × 6 days = 48h: daily OT 0h, weekly OT 4h.
    const pay = calculateHourlyPay(
      days([
        ['2025-06-02', 8],
        ['2025-06-03', 8],
        ['2025-06-04', 8],
        ['2025-06-05', 8],
        ['2025-06-06', 8],
        ['2025-06-07', 8],
      ]),
      2_000,
    );
    expect(pay.overtimeHours).toBe(4);
    expect(pay.regularHours).toBe(44);
    expect(pay.grossCents).toBe(44 * 2_000 + 4 * 2_000 * 1.5);
  });

  it('evaluates each Monday–Sunday work week separately', () => {
    const pay = calculateHourlyPay(
      days([
        ['2025-06-02', 10],
        ['2025-06-03', 10],
        ['2025-06-09', 10],
        ['2025-06-10', 10],
      ]),
      2_000,
    );
    expect(pay.totalHours).toBe(40);
    expect(pay.overtimeHours).toBe(8);
    expect(pay.dailyOvertimeHours).toBe(8);
  });

  it('respects store-level overtime thresholds', () => {
    const pay = calculateHourlyPay(days([['2025-06-02', 10]]), 2_000, {
      dailyOvertimeHours: 10,
      weeklyOvertimeHours: 44,
      multiplier: 1.5,
    });
    expect(pay.overtimeHours).toBe(0);
    expect(pay.grossCents).toBe(20_000);
  });
});

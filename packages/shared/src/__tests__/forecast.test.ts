import { describe, expect, it } from 'vitest';
import { expiryRisk, forecastQuantity, suggestReorder } from '../forecast';

describe('forecast', () => {
  const history = [
    { date: '2026-11-07', quantity: 10 },
    { date: '2026-11-08', quantity: 8 },
    { date: '2026-11-14', quantity: 12 },
    { date: '2026-11-15', quantity: 9 },
    { date: '2026-11-21', quantity: 14 },
    { date: '2026-11-22', quantity: 10 },
    { date: '2026-11-28', quantity: 16 },
    { date: '2026-11-29', quantity: 11 },
  ];

  it('uses weekday seasonality and explains its basis', () => {
    const result = forecastQuantity(history, '2026-12-05');
    expect(result.weekday).toBe('sat');
    expect(result.samples).toBe(4);
    expect(result.quantity).toBeGreaterThan(13);
    expect(result.basis.length).toBeGreaterThan(2);
  });

  it('suggests a case-rounded reorder when stock is short', () => {
    const result = suggestReorder({
      onHand: 2,
      incoming: 0,
      safetyStock: 4,
      dailyForecast: 2,
      leadTimeDays: 2,
      caseSize: 6,
    });
    expect(result.needsReorder).toBe(true);
    expect(result.suggestedQuantity % 6).toBe(0);
  });

  it('flags expiring stock that cannot be consumed in time', () => {
    const risk = expiryRisk('2026-12-03', '2026-12-02', 10, 1);
    expect(risk.level).toBe('critical');
    expect(risk.daysLeft).toBe(1);
  });
});

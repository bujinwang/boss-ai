import { describe, expect, it } from 'vitest';
import { prepareDailyClose, reconcileSettlements } from '../reconciliation';

describe('reconciliation', () => {
  it('separates platform fees from unexplained variance', () => {
    const result = reconcileSettlements([
      { channel: 'pos_card', expectedCents: 100_000, actualCents: 100_000 },
      { channel: 'pos_cash', expectedCents: 50_000, actualCents: 45_800, note: '录错小票' },
      {
        channel: 'ubereats',
        expectedCents: 30_000,
        actualCents: 25_500,
        feeCents: 4_500,
      },
    ]);
    expect(result.expectedCents).toBe(180_000);
    expect(result.feesCents).toBe(4_500);
    expect(result.expectedNetCents).toBe(175_500);
    expect(result.receivedCents).toBe(171_300);
    expect(result.varianceCents).toBe(4_200);
    expect(result.unexplainedCents).toBe(0);
    expect(result.channels.find((c) => c.channel === 'pos_cash')?.kind).toBe('recording_error');
    expect(result.closeable).toBe(true);
  });

  it('blocks daily close when cash count differs', () => {
    const result = prepareDailyClose({
      rows: [{ channel: 'pos_cash', expectedCents: 50_000, actualCents: 50_000 }],
      countedCashCents: 49_500,
    });
    expect(result.cashDifferenceCents).toBe(-500);
    expect(result.canClose).toBe(false);
  });

  it('closes when everything reconciles', () => {
    const result = prepareDailyClose({
      rows: [{ channel: 'pos_cash', expectedCents: 50_000, actualCents: 50_000 }],
      countedCashCents: 50_000,
    });
    expect(result.canClose).toBe(true);
  });
});

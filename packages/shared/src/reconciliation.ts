import type { SalesChannel } from './domain';
import { CHANNEL_LABELS } from './domain';

export interface ChannelSettlement {
  channel: SalesChannel;
  /** Gross sales recorded by the POS / platform. */
  expectedCents: number;
  /** Net amount that actually landed in the bank / drawer. */
  actualCents: number;
  /** Platform fee documented by the provider, if known. */
  feeCents?: number;
  note?: string;
}

export type VarianceKind = 'platform_fee' | 'recording_error' | 'missing_receipt' | 'rounding' | 'unexplained';

export interface ChannelReconciliation {
  channel: SalesChannel;
  label: string;
  expectedCents: number;
  actualCents: number;
  feeCents: number;
  varianceCents: number;
  kind: VarianceKind;
  attributed: boolean;
  note: string;
}

export interface ReconciliationResult {
  expectedCents: number;
  feesCents: number;
  expectedNetCents: number;
  receivedCents: number;
  varianceCents: number;
  unexplainedCents: number;
  channels: ChannelReconciliation[];
  closeable: boolean;
}

function classify(row: ChannelSettlement, varianceCents: number): VarianceKind {
  if (varianceCents === 0) return 'rounding';
  if (row.feeCents && Math.abs(varianceCents - row.feeCents) <= 1) return 'platform_fee';
  const note = (row.note ?? '').toLowerCase();
  if (note.includes('platform_fee') || note.includes('抽成') || note.includes('fee')) return 'platform_fee';
  if (note.includes('misrecord') || note.includes('录错') || note.includes('记错')) return 'recording_error';
  if (note.includes('receipt') || note.includes('小票') || note.includes('missing')) return 'missing_receipt';
  if (Math.abs(varianceCents) <= 2) return 'rounding';
  return 'unexplained';
}

export function reconcileSettlements(rows: ChannelSettlement[]): ReconciliationResult {
  const channels: ChannelReconciliation[] = rows.map((row) => {
    const feeCents = row.feeCents ?? 0;
    const expectedNetCents = row.expectedCents - feeCents;
    const varianceCents = expectedNetCents - row.actualCents;
    const kind = classify(row, varianceCents);
    return {
      channel: row.channel,
      label: CHANNEL_LABELS[row.channel],
      expectedCents: row.expectedCents,
      actualCents: row.actualCents,
      feeCents,
      varianceCents,
      kind,
      attributed: kind !== 'unexplained',
      note: row.note ?? '',
    };
  });

  const expectedCents = channels.reduce((a, c) => a + c.expectedCents, 0);
  const feesCents = channels.reduce((a, c) => a + c.feeCents, 0);
  const expectedNetCents = expectedCents - feesCents;
  const receivedCents = channels.reduce((a, c) => a + c.actualCents, 0);
  const varianceCents = expectedNetCents - receivedCents;
  const unexplainedCents = channels
    .filter((c) => !c.attributed)
    .reduce((a, c) => a + c.varianceCents, 0);

  return {
    expectedCents,
    feesCents,
    expectedNetCents,
    receivedCents,
    varianceCents,
    unexplainedCents,
    channels,
    closeable: Math.abs(unexplainedCents) <= 1,
  };
}

export interface DailyCloseInput {
  rows: ChannelSettlement[];
  countedCashCents?: number;
}

export interface DailyCloseResult extends ReconciliationResult {
  cashDifferenceCents: number;
  canClose: boolean;
  blockers: string[];
}

export function prepareDailyClose(input: DailyCloseInput): DailyCloseResult {
  const result = reconcileSettlements(input.rows);
  const cashRow = result.channels.find((c) => c.channel === 'pos_cash');
  const cashDifferenceCents =
    input.countedCashCents !== undefined && cashRow
      ? input.countedCashCents - cashRow.actualCents
      : 0;
  const blockers: string[] = [];
  if (!result.closeable) {
    blockers.push(`还有 ${(result.unexplainedCents / 100).toFixed(2)} 加元未归因`);
  }
  if (Math.abs(cashDifferenceCents) > 2) {
    blockers.push(`现金清点差额 ${(cashDifferenceCents / 100).toFixed(2)} 加元`);
  }
  return {
    ...result,
    cashDifferenceCents,
    canClose: blockers.length === 0,
    blockers,
  };
}

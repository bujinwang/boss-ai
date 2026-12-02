import { z } from 'zod';

/** All monetary values are integer CAD cents. Never use floats for storage or arithmetic. */
export type Cents = number;

export function toCents(value: number | string): Cents {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invalid money value');
    return Math.round(value * 100);
  }
  const trimmed = value.trim().replace(/[,\s]/g, '').replace(/^C\$/i, '');
  if (!/^-?\d*(\.\d{0,2})?$/.test(trimmed)) throw new Error(`Invalid money value: ${value}`);
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole = '0', frac = ''] = unsigned.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function fromCents(cents: Cents): number {
  return cents / 100;
}

export function formatCad(cents: Cents, opts: { decimals?: boolean } = {}): string {
  const decimals = opts.decimals ?? true;
  return (
    'C$' +
    (cents / 100).toLocaleString('en-CA', {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })
  );
}

export const MONEY_MAX_CENTS = 1_000_000_000; // C$10M

export const MoneyInputSchema = z.union([
  z.number().int().min(-MONEY_MAX_CENTS).max(MONEY_MAX_CENTS),
  z.string().transform((value, ctx) => {
    try {
      const cents = toCents(value);
      if (Math.abs(cents) > MONEY_MAX_CENTS) {
        ctx.addIssue({ code: 'custom', message: '金额超出允许范围' });
        return z.NEVER;
      }
      return cents;
    } catch {
      ctx.addIssue({ code: 'custom', message: '请输入有效金额' });
      return z.NEVER;
    }
  }),
]);

/** For revenue, costs, wages, fees and other fields that must never be negative. */
export const NonNegativeMoneySchema = z.union([
  z.number().int().min(0).max(MONEY_MAX_CENTS),
  z.string().transform((value, ctx) => {
    try {
      const cents = toCents(value);
      if (cents < 0) {
        ctx.addIssue({ code: 'custom', message: '金额不能为负数' });
        return z.NEVER;
      }
      if (cents > MONEY_MAX_CENTS) {
        ctx.addIssue({ code: 'custom', message: '金额超出允许范围' });
        return z.NEVER;
      }
      return cents;
    } catch {
      ctx.addIssue({ code: 'custom', message: '请输入有效金额' });
      return z.NEVER;
    }
  }),
]);

export function sumCents(values: Cents[]): Cents {
  return values.reduce((a, b) => a + b, 0);
}

export function percentOf(cents: Cents, percent: number): Cents {
  return Math.round(cents * (percent / 100));
}

export function clampCents(cents: Cents, min = 0): Cents {
  return Math.max(min, cents);
}

/** Parse user-facing CAD input without throwing. Returns null on invalid input. */
export function parseCadInput(input: string): Cents | null {
  try {
    return toCents(input);
  } catch {
    return null;
  }
}

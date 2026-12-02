/**
 * Canadian payroll deduction estimator.
 *
 * IMPORTANT: This is an estimate engine for operational planning. Statutory
 * remittances must be verified with CRA's PDOC / a payroll advisor. Rates are
 * versioned and surfaced to the UI, including a `provisional` flag when the
 * configured year has not been confirmed.
 */

export interface TaxBracket {
  upToCents: number | null;
  rate: number;
}

export interface PayrollRateSet {
  year: number;
  province: 'AB';
  provisional: boolean;
  cpp: {
    employeeRate: number;
    basicExemptionCents: number;
    ympeCents: number;
    maxEmployeeContributionCents: number;
  };
  ei: {
    employeeRate: number;
    maxInsurableCents: number;
    maxEmployeePremiumCents: number;
  };
  federal: {
    brackets: TaxBracket[];
    basicPersonalAmountCents: number;
    bpaPhaseOutStartCents: number;
  };
  provincial: {
    brackets: TaxBracket[];
    basicPersonalAmountCents: number;
  };
}

const CAD = 100;

export const PAYROLL_RATES: Record<number, PayrollRateSet> = {
  2025: {
    year: 2025,
    province: 'AB',
    provisional: false,
    cpp: {
      employeeRate: 0.0595,
      basicExemptionCents: 3_500 * CAD,
      ympeCents: 71_300 * CAD,
      maxEmployeeContributionCents: 4_034.1 * CAD,
    },
    ei: {
      employeeRate: 0.0164,
      maxInsurableCents: 65_700 * CAD,
      maxEmployeePremiumCents: 1_077.48 * CAD,
    },
    federal: {
      brackets: [
        { upToCents: 57_375 * CAD, rate: 0.15 },
        { upToCents: 114_750 * CAD, rate: 0.205 },
        { upToCents: 177_882 * CAD, rate: 0.26 },
        { upToCents: 253_414 * CAD, rate: 0.29 },
        { upToCents: null, rate: 0.33 },
      ],
      basicPersonalAmountCents: 16_129 * CAD,
      bpaPhaseOutStartCents: 177_882 * CAD,
    },
    provincial: {
      brackets: [
        { upToCents: 60_000 * CAD, rate: 0.08 },
        { upToCents: 151_234 * CAD, rate: 0.1 },
        { upToCents: 181_481 * CAD, rate: 0.12 },
        { upToCents: 241_974 * CAD, rate: 0.13 },
        { upToCents: 362_961 * CAD, rate: 0.14 },
        { upToCents: null, rate: 0.15 },
      ],
      basicPersonalAmountCents: 22_323 * CAD,
    },
  },
};

// The 2026 federal budget rates are not published in this repository yet. We
// seed a clearly-marked provisional copy of the latest confirmed table so the
// product remains usable while an admin confirms the new year's rates.
PAYROLL_RATES[2026] = { ...PAYROLL_RATES[2025], year: 2026, provisional: true };

export function resolveRates(year: number): PayrollRateSet {
  if (PAYROLL_RATES[year]) return PAYROLL_RATES[year];
  const available = Object.keys(PAYROLL_RATES)
    .map(Number)
    .sort((a, b) => b - a);
  const latest = available[0];
  if (!latest) throw new Error('No payroll rates configured');
  return { ...PAYROLL_RATES[latest], year, provisional: true };
}

function roundCents(value: number): number {
  return Math.round(value);
}

export function progressiveTaxCents(taxableCents: number, brackets: TaxBracket[]): number {
  if (taxableCents <= 0) return 0;
  let remaining = taxableCents;
  let previous = 0;
  let tax = 0;
  for (const bracket of brackets) {
    const ceiling = bracket.upToCents ?? Infinity;
    const slice = Math.min(remaining, ceiling - previous);
    if (slice <= 0) break;
    tax += slice * bracket.rate;
    remaining -= slice;
    previous = ceiling;
    if (remaining <= 0) break;
  }
  return roundCents(tax);
}

/**
 * Federal BPA phases out at 5% of income above the phase-out start, down to
 * the minimum BPA. We approximate the credit with the lowest federal rate.
 */
export function federalBasicPersonalCreditCents(
  incomeCents: number,
  rates: PayrollRateSet,
): number {
  const { federal } = rates;
  const reduction = Math.max(
    0,
    Math.round((incomeCents - federal.bpaPhaseOutStartCents) * 0.05),
  );
  const bpa = Math.max(0, federal.basicPersonalAmountCents - reduction);
  const lowestRate = federal.brackets[0]?.rate ?? 0.15;
  return roundCents(bpa * lowestRate);
}

export interface PayrollLineInput {
  staffId: string;
  grossCents: number;
  ytdGrossCents?: number;
  ytdCppCents?: number;
  ytdEiCents?: number;
  taxYear: number;
  payPeriodsPerYear?: number;
}

export interface PayrollLineResult {
  staffId: string;
  grossCents: number;
  cppCents: number;
  eiCents: number;
  federalTaxCents: number;
  provincialTaxCents: number;
  totalTaxCents: number;
  deductionsCents: number;
  netCents: number;
  annualizedIncomeCents: number;
  ratesYear: number;
  provisionalRates: boolean;
  warnings: string[];
}

export function calculatePayrollLine(input: PayrollLineInput): PayrollLineResult {
  const periods = input.payPeriodsPerYear ?? 26;
  const rates = resolveRates(input.taxYear);
  const warnings: string[] = [];
  if (rates.provisional) {
    warnings.push(
      `${rates.year} 年税率尚未确认，当前按最近已发布税率估算，请核对 CRA PDOC 后再申报。`,
    );
  }
  if (input.grossCents < 0) throw new Error('Gross pay cannot be negative');
  if (periods <= 0 || periods > 52) throw new Error('Invalid pay period count');

  const ytdGross = Math.max(0, input.ytdGrossCents ?? 0);
  const ytdCpp = Math.max(0, input.ytdCppCents ?? 0);
  const ytdEi = Math.max(0, input.ytdEiCents ?? 0);

  const periodExemption = rates.cpp.basicExemptionCents / periods;
  const cppBase = Math.max(0, input.grossCents - periodExemption);
  const cppRemaining = Math.max(
    0,
    rates.cpp.maxEmployeeContributionCents - ytdCpp,
  );
  const cppCents = roundCents(Math.min(cppBase * rates.cpp.employeeRate, cppRemaining));

  const eiRemaining = Math.max(0, rates.ei.maxEmployeePremiumCents - ytdEi);
  const eiCents = roundCents(Math.min(input.grossCents * rates.ei.employeeRate, eiRemaining));

  const annualizedIncomeCents = Math.max(
    0,
    Math.round((input.grossCents * periods) / 1),
  );
  const annualCpp = roundCents(Math.min(
    Math.max(0, annualizedIncomeCents - rates.cpp.basicExemptionCents) * rates.cpp.employeeRate,
    rates.cpp.maxEmployeeContributionCents,
  ));
  const annualEi = roundCents(Math.min(
    annualizedIncomeCents * rates.ei.employeeRate,
    rates.ei.maxEmployeePremiumCents,
  ));

  const taxableAnnualCents = Math.max(
    0,
    annualizedIncomeCents - annualCpp - annualEi,
  );
  const federalGrossTax = progressiveTaxCents(taxableAnnualCents, rates.federal.brackets);
  const federalCredits =
    federalBasicPersonalCreditCents(taxableAnnualCents, rates) +
    roundCents((annualCpp + annualEi) * (rates.federal.brackets[0]?.rate ?? 0.15));
  const federalAnnual = Math.max(0, federalGrossTax - federalCredits);

  const provincialGrossTax = progressiveTaxCents(taxableAnnualCents, rates.provincial.brackets);
  const provincialCredits = roundCents(
    rates.provincial.basicPersonalAmountCents * (rates.provincial.brackets[0]?.rate ?? 0.1),
  );
  const provincialAnnual = Math.max(0, provincialGrossTax - provincialCredits);

  const federalTaxCents = roundCents(federalAnnual / periods);
  const provincialTaxCents = roundCents(provincialAnnual / periods);

  const deductionsCents = cppCents + eiCents + federalTaxCents + provincialTaxCents;
  const netCents = input.grossCents - deductionsCents;

  if (netCents < 0) {
    warnings.push('代扣合计超过本期应发，请检查工资与抵扣设置。');
  }
  if (ytdGross + input.grossCents > rates.cpp.ympeCents) {
    warnings.push('年累计收入已超过 CPP 缴费上限，本期按剩余额度计算。');
  }

  return {
    staffId: input.staffId,
    grossCents: input.grossCents,
    cppCents,
    eiCents,
    federalTaxCents,
    provincialTaxCents,
    totalTaxCents: federalTaxCents + provincialTaxCents,
    deductionsCents,
    netCents,
    annualizedIncomeCents,
    ratesYear: rates.year,
    provisionalRates: rates.provisional,
    warnings,
  };
}

export interface PayrollRunInput {
  taxYear: number;
  payPeriodsPerYear?: number;
  lines: Omit<PayrollLineInput, 'taxYear' | 'payPeriodsPerYear'>[];
}

export interface PayrollRunResult {
  lines: PayrollLineResult[];
  totals: {
    grossCents: number;
    cppCents: number;
    eiCents: number;
    federalTaxCents: number;
    provincialTaxCents: number;
    deductionsCents: number;
    netCents: number;
  };
  provisionalRates: boolean;
  warnings: string[];
}

export function calculatePayrollRun(input: PayrollRunInput): PayrollRunResult {
  const lines = input.lines.map((line) =>
    calculatePayrollLine({
      ...line,
      taxYear: input.taxYear,
      payPeriodsPerYear: input.payPeriodsPerYear,
    }),
  );
  const totals = lines.reduce(
    (acc, line) => ({
      grossCents: acc.grossCents + line.grossCents,
      cppCents: acc.cppCents + line.cppCents,
      eiCents: acc.eiCents + line.eiCents,
      federalTaxCents: acc.federalTaxCents + line.federalTaxCents,
      provincialTaxCents: acc.provincialTaxCents + line.provincialTaxCents,
      deductionsCents: acc.deductionsCents + line.deductionsCents,
      netCents: acc.netCents + line.netCents,
    }),
    {
      grossCents: 0,
      cppCents: 0,
      eiCents: 0,
      federalTaxCents: 0,
      provincialTaxCents: 0,
      deductionsCents: 0,
      netCents: 0,
    },
  );
  return {
    lines,
    totals,
    provisionalRates: lines.some((l) => l.provisionalRates),
    warnings: [...new Set(lines.flatMap((l) => l.warnings))],
  };
}

/** CRA remittance and GST/HST dates for a given calendar year (monthly filer). */
export function remittanceDueDate(year: number, month: number): string {
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  return `${next.y}-${String(next.m).padStart(2, '0')}-15`;
}

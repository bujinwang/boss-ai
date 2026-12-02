import { WEEKDAYS, WEEKDAY_LABELS, type Weekday } from './domain';
import { weekdayFromIso } from './scheduling';

export interface DemandPoint {
  date: string;
  quantity: number;
}

export interface ForecastOptions {
  lookbackDays?: number;
  weekendUplift?: number;
  trendWeight?: number;
  minimumSamples?: number;
}

export interface ForecastResult {
  quantity: number;
  weekday: Weekday;
  weekdayLabel: string;
  samples: number;
  weekdayAverage: number;
  trendMultiplier: number;
  weekendMultiplier: number;
  basis: string[];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function roundQuantity(value: number): number {
  if (value >= 100) return Math.round(value);
  if (value >= 10) return Math.round(value * 10) / 10;
  return Math.round(value * 100) / 100;
}

/**
 * Weekday-seasonal demand forecast with a capped recent trend factor.
 * Deliberately simple and auditable: every output carries its basis.
 */
export function forecastQuantity(
  history: DemandPoint[],
  targetDate: string,
  options: ForecastOptions = {},
): ForecastResult {
  const lookbackDays = options.lookbackDays ?? 56;
  const weekendUplift = options.weekendUplift ?? 1.25;
  const trendWeight = options.trendWeight ?? 0.35;
  const minimumSamples = options.minimumSamples ?? 2;
  const weekday = weekdayFromIso(targetDate);

  const sorted = [...history]
    .filter((p) => p.date < targetDate)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-lookbackDays);

  const sameWeekday = sorted.filter((p) => weekdayFromIso(p.date) === weekday);
  const samples = sameWeekday.length;
  const weekdayAverage =
    samples >= minimumSamples ? mean(sameWeekday.map((p) => p.quantity)) : mean(sorted.map((p) => p.quantity));

  const recent = sorted.slice(-7);
  const prior = sorted.slice(-14, -7);
  const recentAvg = mean(recent.map((p) => p.quantity));
  const priorAvg = mean(prior.map((p) => p.quantity));
  const rawTrend = priorAvg > 0 ? recentAvg / priorAvg : 1;
  const trendMultiplier = 1 + (Math.max(0.75, Math.min(1.35, rawTrend)) - 1) * trendWeight;

  const isWeekend = weekday === 'fri' || weekday === 'sat' || weekday === 'sun';
  const weekendMultiplier = isWeekend ? weekendUplift : 1;
  const quantity = roundQuantity(Math.max(0, weekdayAverage * trendMultiplier * weekendMultiplier));

  const basis = [
    samples >= minimumSamples
      ? `${WEEKDAY_LABELS[weekday]}历史均值 ${weekdayAverage.toFixed(2)}（${samples} 个样本）`
      : `同星期样本不足，用近 ${sorted.length} 天均值 ${weekdayAverage.toFixed(2)}`,
    `近期趋势 ×${trendMultiplier.toFixed(2)}`,
    isWeekend ? `周末因子 ×${weekendMultiplier.toFixed(2)}` : '工作日，不叠加周末因子',
  ];

  return {
    quantity,
    weekday,
    weekdayLabel: WEEKDAY_LABELS[weekday],
    samples,
    weekdayAverage,
    trendMultiplier,
    weekendMultiplier,
    basis,
  };
}

export interface ReorderInput {
  onHand: number;
  incoming: number;
  safetyStock: number;
  dailyForecast: number;
  leadTimeDays: number;
  coverDays?: number;
  caseSize?: number;
}

export interface ReorderResult {
  needsReorder: boolean;
  suggestedQuantity: number;
  projectedDaysOfCover: number;
  reason: string;
}

export function suggestReorder(input: ReorderInput): ReorderResult {
  const coverDays = input.coverDays ?? 2;
  const caseSize = input.caseSize ?? 1;
  const available = input.onHand + input.incoming;
  const target = input.dailyForecast * (input.leadTimeDays + coverDays) + input.safetyStock;
  const gap = target - available;
  const projectedDaysOfCover =
    input.dailyForecast > 0 ? Math.round((available / input.dailyForecast) * 10) / 10 : Infinity;

  if (gap <= 0) {
    return {
      needsReorder: false,
      suggestedQuantity: 0,
      projectedDaysOfCover,
      reason: `可用库存 ${available}，覆盖 ${projectedDaysOfCover} 天，高于目标 ${target.toFixed(1)}`,
    };
  }

  const cases = Math.ceil(gap / caseSize);
  const suggestedQuantity = roundQuantity(cases * caseSize);
  return {
    needsReorder: true,
    suggestedQuantity,
    projectedDaysOfCover,
    reason: `目标备货 ${target.toFixed(1)}，可用 ${available}，缺口 ${gap.toFixed(1)}`,
  };
}

export function expiryRisk(
  expiryDate: string | null | undefined,
  today: string,
  onHand: number,
  dailyUsage: number,
): { level: 'ok' | 'watch' | 'critical'; daysLeft: number; message: string } {
  if (!expiryDate) return { level: 'ok', daysLeft: Infinity, message: '无保质期' };
  const daysLeft = Math.floor(
    (Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  const usableDays = dailyUsage > 0 ? onHand / dailyUsage : Infinity;
  if (daysLeft <= 0) {
    return { level: 'critical', daysLeft, message: '今天到期，优先消耗，不要再补货' };
  }
  if (daysLeft <= 2 || usableDays > daysLeft) {
    return {
      level: 'critical',
      daysLeft,
      message: `${daysLeft} 天后到期，但按当前用量需要 ${usableDays.toFixed(1)} 天，按 FIFO 优先使用`,
    };
  }
  if (daysLeft <= 5) {
    return { level: 'watch', daysLeft, message: `${daysLeft} 天后到期，安排 FIFO` };
  }
  return { level: 'ok', daysLeft, message: `${daysLeft} 天后到期` };
}

export { WEEKDAYS };

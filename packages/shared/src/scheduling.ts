import { WEEKDAYS, type Weekday } from './domain';

export interface AvailabilityWindow {
  weekday: Weekday;
  start: string;
  end: string;
}

export interface StaffProfile {
  id: string;
  name: string;
  certifications: string[];
  availability: AvailabilityWindow[];
  isMinor?: boolean;
  hourlyWageCents?: number;
}

export interface ShiftInput {
  id?: string;
  staffId: string;
  date: string;
  start: string;
  end: string;
  status?: string;
}

export interface SchedulingPolicy {
  minRestHours: number;
  weeklyOvertimeHours: number;
  dailyOvertimeHours: number;
  maxWeeklyHours: number;
  maxConsecutiveDays: number;
  requiredCertifications: string[];
  minorRestriction?: {
    earliestStart: string;
    latestEnd: string;
  };
}

/**
 * Defaults follow Alberta's Employment Standards Code for general hospitality
 * work: 8h daily / 44h weekly overtime thresholds, 8h rest between shifts and
 * food-handler certification for food service. Organizations can override the
 * policy; this is operational tooling, not legal advice.
 */
export const ALBERTA_DEFAULT_POLICY: SchedulingPolicy = {
  minRestHours: 8,
  weeklyOvertimeHours: 44,
  dailyOvertimeHours: 8,
  maxWeeklyHours: 60,
  maxConsecutiveDays: 6,
  requiredCertifications: ['food_handler'],
  minorRestriction: { earliestStart: '06:00', latestEnd: '22:00' },
};

export type ViolationSeverity = 'error' | 'warning';

export interface ShiftViolation {
  code:
    | 'OVERLAP'
    | 'OUTSIDE_AVAILABILITY'
    | 'MISSING_CERTIFICATION'
    | 'INSUFFICIENT_REST'
    | 'DAILY_OVERTIME'
    | 'WEEKLY_OVERTIME'
    | 'EXCESSIVE_WEEKLY_HOURS'
    | 'EXCESSIVE_CONSECUTIVE_DAYS'
    | 'MINOR_HOURS'
    | 'INVALID_TIME_RANGE';
  severity: ViolationSeverity;
  message: string;
  staffId: string;
  date?: string;
  shiftIds?: string[];
}

export interface ScheduleDemand {
  date: string;
  start: string;
  end: string;
  count: number;
  requiredCertifications?: string[];
  label?: string;
}

export interface GeneratedShift {
  date: string;
  start: string;
  end: string;
  staffId: string;
  label?: string;
}

export interface GenerationResult {
  shifts: GeneratedShift[];
  unfilled: { demand: ScheduleDemand; remaining: number }[];
}

export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function weekdayFromIso(date: string): Weekday {
  const [y, m, d] = date.split('-').map(Number);
  // Date.UTC weekday: 0=Sunday. Convert to Monday-first index.
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return WEEKDAYS[(day + 6) % 7];
}

export function shiftMinutes(start: string, end: string): number {
  const s = toMinutes(start);
  const e = toMinutes(end);
  return e >= s ? e - s : e + 24 * 60 - s;
}

export function shiftHours(start: string, end: string): number {
  return shiftMinutes(start, end) / 60;
}

function timestamp(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00Z`);
}

export function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function shiftsOverlap(a: ShiftInput, b: ShiftInput): boolean {
  return intervalsOverlap(
    timestamp(a.date, a.start),
    timestamp(a.date, a.end),
    timestamp(b.date, b.start),
    timestamp(b.date, b.end),
  );
}

export function isAvailable(staff: StaffProfile, shift: Pick<ShiftInput, 'date' | 'start' | 'end'>): boolean {
  if (staff.availability.length === 0) return true; // no constraints configured
  const weekday = weekdayFromIso(shift.date);
  const s = toMinutes(shift.start);
  const e = toMinutes(shift.end);
  return staff.availability.some((window) => {
    if (window.weekday !== weekday) return false;
    const ws = toMinutes(window.start);
    const we = toMinutes(window.end);
    // Overnight availability window
    return we >= ws ? s >= ws && e <= we : s >= ws || e <= we;
  });
}

export function hasRequiredCertifications(
  staff: StaffProfile,
  required: string[],
  roleCertifications: string[] = [],
): boolean {
  if (required.length === 0) return true;
  return required.every(
    (cert) => staff.certifications.includes(cert) || roleCertifications.includes(cert),
  );
}

function weeklyHoursFor(
  staffId: string,
  shifts: ShiftInput[],
  weekStart: string,
): number {
  const start = timestamp(weekStart, '00:00');
  const end = start + 7 * 24 * 60 * 60 * 1000;
  return shifts
    .filter((s) => s.staffId === staffId)
    .filter((s) => {
      const t = timestamp(s.date, s.start);
      return t >= start && t < end;
    })
    .reduce((total, s) => total + shiftHours(s.start, s.end), 0);
}

export function mondayOf(date: string): string {
  const weekdayIndex = WEEKDAYS.indexOf(weekdayFromIso(date));
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - weekdayIndex));
  return dt.toISOString().slice(0, 10);
}

export function validateShiftSet(
  shifts: ShiftInput[],
  staff: StaffProfile[],
  policy: SchedulingPolicy = ALBERTA_DEFAULT_POLICY,
): ShiftViolation[] {
  const violations: ShiftViolation[] = [];
  const byStaff = new Map<string, ShiftInput[]>();
  const staffById = new Map(staff.map((s) => [s.id, s]));

  for (const shift of shifts) {
    if (shiftMinutes(shift.start, shift.end) <= 0) {
      violations.push({
        code: 'INVALID_TIME_RANGE',
        severity: 'error',
        message: '班次结束时间必须晚于开始时间',
        staffId: shift.staffId,
        date: shift.date,
        shiftIds: shift.id ? [shift.id] : undefined,
      });
    }
    const list = byStaff.get(shift.staffId) ?? [];
    list.push(shift);
    byStaff.set(shift.staffId, list);
  }

  for (const [staffId, list] of byStaff) {
    const person = staffById.get(staffId);
    if (!person) continue;
    const sorted = [...list].sort(
      (a, b) => timestamp(a.date, a.start) - timestamp(b.date, b.start),
    );

    for (let i = 0; i < sorted.length; i += 1) {
      const shift = sorted[i];
      const hours = shiftHours(shift.start, shift.end);

      if (!isAvailable(person, shift)) {
        violations.push({
          code: 'OUTSIDE_AVAILABILITY',
          severity: 'warning',
          message: `${person.name} 在 ${shift.date} 不在可排班时间`,
          staffId,
          date: shift.date,
        });
      }

      if (!hasRequiredCertifications(person, policy.requiredCertifications)) {
        violations.push({
          code: 'MISSING_CERTIFICATION',
          severity: 'error',
          message: `${person.name} 缺少食品处理证`,
          staffId,
          date: shift.date,
        });
      }

      if (person.isMinor && policy.minorRestriction) {
        if (
          toMinutes(shift.start) < toMinutes(policy.minorRestriction.earliestStart) ||
          toMinutes(shift.end) > toMinutes(policy.minorRestriction.latestEnd)
        ) {
          violations.push({
            code: 'MINOR_HOURS',
            severity: 'error',
            message: `${person.name} 为未成年员工，班次超出允许时段`,
            staffId,
            date: shift.date,
          });
        }
      }

      if (hours > policy.dailyOvertimeHours) {
        violations.push({
          code: 'DAILY_OVERTIME',
          severity: 'warning',
          message: `${shift.date} 班次 ${hours.toFixed(1)}h，超过每日 ${policy.dailyOvertimeHours}h，需付加班`,
          staffId,
          date: shift.date,
        });
      }

      const next = sorted[i + 1];
      if (next) {
        const restHours =
          (timestamp(next.date, next.start) - timestamp(shift.date, shift.end)) / 3_600_000;
        if (restHours < policy.minRestHours) {
          violations.push({
            code: 'INSUFFICIENT_REST',
            severity: 'error',
            message: `${person.name} 两班之间仅休息 ${restHours.toFixed(1)}h，低于 ${policy.minRestHours}h`,
            staffId,
            date: next.date,
            shiftIds: [shift.id, next.id].filter((v): v is string => Boolean(v)),
          });
        }
      }

      for (let j = i + 1; j < sorted.length; j += 1) {
        if (sorted[j].date !== shift.date) break;
        if (shiftsOverlap(shift, sorted[j])) {
          violations.push({
            code: 'OVERLAP',
            severity: 'error',
            message: `${person.name} 在 ${shift.date} 有重叠班次`,
            staffId,
            date: shift.date,
            shiftIds: [shift.id, sorted[j].id].filter((v): v is string => Boolean(v)),
          });
        }
      }
    }

    const weekStart = mondayOf(sorted[0].date);
    const weekly = weeklyHoursFor(staffId, sorted, weekStart);
    if (weekly > policy.weeklyOvertimeHours) {
      violations.push({
        code: 'WEEKLY_OVERTIME',
        severity: 'warning',
        message: `${person.name} 本周 ${weekly.toFixed(1)}h，超过 ${policy.weeklyOvertimeHours}h，需付加班`,
        staffId,
      });
    }
    if (weekly > policy.maxWeeklyHours) {
      violations.push({
        code: 'EXCESSIVE_WEEKLY_HOURS',
        severity: 'error',
        message: `${person.name} 本周 ${weekly.toFixed(1)}h，超过上限 ${policy.maxWeeklyHours}h`,
        staffId,
      });
    }

    const distinctDays = [...new Set(sorted.map((s) => s.date))].sort();
    let run = 0;
    let previous: string | null = null;
    for (const day of distinctDays) {
      if (previous) {
        const prevDate = new Date(`${previous}T00:00:00Z`).getTime();
        const curDate = new Date(`${day}T00:00:00Z`).getTime();
        run = curDate - prevDate === 86_400_000 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > policy.maxConsecutiveDays) {
        violations.push({
          code: 'EXCESSIVE_CONSECUTIVE_DAYS',
          severity: 'warning',
          message: `${person.name} 连续工作超过 ${policy.maxConsecutiveDays} 天`,
          staffId,
          date: day,
        });
        break;
      }
      previous = day;
    }
  }

  return violations;
}

export interface ReplacementCandidate {
  staffId: string;
  name: string;
  weeklyHoursAfter: number;
  eligible: boolean;
  blockers: string[];
  reasons: string[];
}

export function findReplacementCandidates(
  shift: ShiftInput,
  allShifts: ShiftInput[],
  staff: StaffProfile[],
  policy: SchedulingPolicy = ALBERTA_DEFAULT_POLICY,
): ReplacementCandidate[] {
  const weekStart = mondayOf(shift.date);
  const otherShifts = allShifts.filter((s) => s.id !== shift.id);
  return staff
    .filter((person) => person.id !== shift.staffId)
    .map((person) => {
      const blockers: string[] = [];
      const reasons: string[] = [];
      const personShifts = otherShifts.filter((s) => s.staffId === person.id);
      const proposed = [...personShifts, { ...shift, staffId: person.id }];
      const violations = validateShiftSet(proposed, [person], policy).filter(
        (v) => v.severity === 'error',
      );
      for (const v of violations) blockers.push(v.message);

      const weeklyBefore = weeklyHoursFor(person.id, personShifts, weekStart);
      const shiftLen = shiftHours(shift.start, shift.end);
      const after = weeklyBefore + shiftLen;
      if (!isAvailable(person, shift)) blockers.push('该时段不可用');
      if (after > policy.maxWeeklyHours) blockers.push(`接班会达到 ${after.toFixed(1)}h，超过上限`);
      if (after > policy.weeklyOvertimeHours) reasons.push(`接班后 ${after.toFixed(1)}h，需付加班`);
      if (hasRequiredCertifications(person, policy.requiredCertifications)) {
        reasons.push('证书符合');
      }
      if (isAvailable(person, shift)) reasons.push('时间可用');
      if (weeklyBefore <= policy.weeklyOvertimeHours && after <= policy.weeklyOvertimeHours) {
        reasons.push(`接班后 ${after.toFixed(1)}h，不超时`);
      }

      return {
        staffId: person.id,
        name: person.name,
        weeklyHoursAfter: after,
        eligible: blockers.length === 0,
        blockers: [...new Set(blockers)],
        reasons: [...new Set(reasons)],
      };
    })
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return a.weeklyHoursAfter - b.weeklyHoursAfter;
    });
}

/**
 * Greedy scheduler: fills each demand with the eligible employee who currently
 * has the fewest assigned hours. Deterministic and explainable; the API exposes
 * unfilled demand so a manager can intervene.
 */
export function generateSchedule(
  demands: ScheduleDemand[],
  staff: StaffProfile[],
  policy: SchedulingPolicy = ALBERTA_DEFAULT_POLICY,
): GenerationResult {
  const shifts: GeneratedShift[] = [];
  const unfilled: GenerationResult['unfilled'] = [];

  for (const demand of demands) {
    let remaining = demand.count;
    const alreadyFilled = shifts.filter(
      (s) => s.date === demand.date && s.start === demand.start && s.end === demand.end,
    );
    remaining -= alreadyFilled.length;
    let guard = 0;

    while (remaining > 0 && guard < 50) {
      guard += 1;
      const candidates = staff
        .map((person) => ({ person, hours: shifts.filter((s) => s.staffId === person.id).length }))
        .filter(({ person }) => {
          if (!isAvailable(person, demand)) return false;
          if (
            !hasRequiredCertifications(
              person,
              demand.requiredCertifications ?? policy.requiredCertifications,
            )
          ) {
            return false;
          }
          const proposed: ShiftInput = {
            staffId: person.id,
            date: demand.date,
            start: demand.start,
            end: demand.end,
          };
          const dayShifts = shifts
            .filter((s) => s.staffId === person.id)
            .map((s) => ({ ...s, staffId: person.id })) as ShiftInput[];
          const errors = validateShiftSet([...dayShifts, proposed], [person], policy).filter(
            (v) => v.severity === 'error',
          );
          return errors.length === 0;
        })
        .sort((a, b) => a.hours - b.hours);

      const chosen = candidates[0];
      if (!chosen) break;
      shifts.push({
        date: demand.date,
        start: demand.start,
        end: demand.end,
        staffId: chosen.person.id,
        label: demand.label,
      });
      remaining -= 1;
    }

    if (remaining > 0) unfilled.push({ demand, remaining });
  }

  return { shifts, unfilled };
}

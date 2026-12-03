const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = dateFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatters.set(timezone, formatter);
  }
  return formatter;
}

export function todayInZone(timezone = 'America/Edmonton', now = new Date()): string {
  return dateInZone(now, timezone);
}

/** The local calendar date (`YYYY-MM-DD`) of an instant in an IANA timezone. */
export function dateInZone(date: Date, timezone = 'America/Edmonton'): string {
  return dateFormatter(timezone).format(date);
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function offsetFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = offsetFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    offsetFormatters.set(timezone, formatter);
  }
  return formatter;
}

/** Milliseconds the timezone is ahead of UTC at the given instant. */
export function timezoneOffsetMs(date: Date, timezone = 'America/Edmonton'): number {
  const parts = offsetFormatter(timezone).formatToParts(date);
  const values: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(
    values.year ?? 0,
    (values.month ?? 1) - 1,
    values.day ?? 1,
    values.hour ?? 0,
    values.minute ?? 0,
    values.second ?? 0,
  );
  // Formatted parts have second precision; discard milliseconds before diffing.
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Convert a local wall-clock date/time in an IANA timezone to the matching UTC
 * instant. Resolves the timezone offset at the guessed instant and refines it
 * once so DST transition days are handled.
 */
export function zonedDateTimeToUtc(
  date: string,
  time = '00:00',
  timezone = 'America/Edmonton',
): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstOffset = timezoneOffsetMs(new Date(naive), timezone);
  let instant = naive - firstOffset;
  const secondOffset = timezoneOffsetMs(new Date(instant), timezone);
  if (secondOffset !== firstOffset) instant = naive - secondOffset;
  return new Date(instant);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function startOfMonth(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

export function endOfMonth(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m, 0));
  return dt.toISOString().slice(0, 10);
}

export function mondayOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const diff = (day + 6) % 7;
  return addDays(isoDate, -diff);
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

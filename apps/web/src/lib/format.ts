export function formatCad(cents: number | null | undefined, opts: { decimals?: boolean } = {}): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '—';
  const decimals = opts.decimals ?? true;
  return (
    'C$' +
    (cents / 100).toLocaleString('en-CA', {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })
  );
}

export function formatHours(hours: number): string {
  return `${Math.round(hours * 10) / 10}h`;
}

export function formatDate(iso: string): string {
  if (!iso) return '—';
  const date = iso.length > 10 ? new Date(iso) : new Date(`${iso}T00:00:00`);
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(date);
}

export function formatDateFull(iso: string): string {
  if (!iso) return '—';
  const date = iso.length > 10 ? new Date(iso) : new Date(`${iso}T00:00:00`);
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
}

export function todayIso(): string {
  const now = new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function weekRange(base = todayIso()): { from: string; to: string } {
  const [y, m, d] = base.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const monday = addDays(base, -((day + 6) % 7));
  return { from: monday, to: addDays(monday, 6) };
}

export function monthRange(base = todayIso()): { from: string; to: string } {
  const [y, m] = base.split('-').map(Number);
  return {
    from: `${base.slice(0, 7)}-01`,
    to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
  };
}

export function cnDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日`;
}

export function pct(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function cad(n: number, opts: { decimals?: boolean } = {}): string {
  const decimals = opts.decimals ?? true;
  return (
    'C$' +
    n.toLocaleString('en-CA', {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })
  );
}

export function pct(n: number, digits = 1): string {
  return `${n.toFixed(digits)}%`;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 2026-12-02 -> 12月2日 */
export function cnDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日`;
}

/** 2026-12-02 -> 周三 */
export function weekday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

/** 2026-12-02 -> 12月2日 周三 */
export function cnDateFull(iso: string): string {
  return `${cnDate(iso)} ${weekday(iso)}`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

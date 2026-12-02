import type { ReactNode } from 'react';
import { StoreSwitcher } from './StoreSwitcher';

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  right,
  showStore = true,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  right?: ReactNode;
  showStore?: boolean;
}) {
  return (
    <header className="px-5 pb-3 pt-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-deep">
              {eyebrow}
            </div>
          ) : null}
          <h1 className="text-[24px] font-bold leading-[30px] tracking-tight text-ink">{title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          {right ?? (showStore ? <StoreSwitcher /> : null)}
        </div>
      </div>
      {subtitle ? <p className="mt-1 text-small text-ink-3">{subtitle}</p> : null}
    </header>
  );
}

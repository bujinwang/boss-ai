import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Tone } from '../types';

export const toneText: Record<Tone, string> = {
  default: 'text-ink',
  success: 'text-success',
  warn: 'text-warn',
  danger: 'text-danger',
  info: 'text-brand-deep',
};

export const toneSoft: Record<Tone, string> = {
  default: 'bg-[#F1F0EC] text-ink-3',
  success: 'bg-[#E8F6EF] text-success',
  warn: 'bg-[#FEF4E4] text-[#B97708]',
  danger: 'bg-[#FDECEC] text-danger',
  info: 'bg-brand-soft text-brand-deep',
};

export const toneBar: Record<Tone, string> = {
  default: 'bg-ink-3',
  success: 'bg-success',
  warn: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-brand',
};

export function Card({
  children,
  className = '',
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={`w-full rounded-card bg-card p-4 text-left shadow-card ${
        onClick ? 'press' : ''
      } ${className}`}
    >
      {children}
    </Tag>
  );
}

export function SectionTitle({
  title,
  hint,
  action,
  className = '',
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mb-2.5 flex items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold leading-6 text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-small text-ink-3">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Pill({
  tone = 'default',
  children,
  className = '',
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[12px] font-semibold leading-4 ${toneSoft[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

type BtnVariant = 'primary' | 'success' | 'ghost' | 'soft' | 'danger';
type BtnSize = 'sm' | 'md' | 'lg';

const btnVariants: Record<BtnVariant, string> = {
  primary: 'bg-brand text-white shadow-float',
  success: 'bg-success text-white',
  ghost: 'bg-white text-ink border border-line',
  soft: 'bg-brand-soft text-brand-deep',
  danger: 'bg-danger text-white',
};

const btnSizes: Record<BtnSize, string> = {
  sm: 'h-10 px-3 text-[13px] rounded-[12px]',
  md: 'h-11 px-4 text-[15px] rounded-[13px]',
  lg: 'h-12 w-full text-body rounded-[14px]',
};

export function Btn({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: BtnSize;
}) {
  return (
    <button
      type="button"
      className={`press inline-flex items-center justify-center gap-1.5 font-semibold disabled:opacity-50 ${btnVariants[variant]} ${btnSizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`min-w-0 flex-1 rounded-[13px] bg-white/70 px-3 py-2.5 text-left ${
        onClick ? 'press' : ''
      }`}
    >
      <div className="truncate text-[11px] font-medium text-ink-3">{label}</div>
      <div className={`num mt-0.5 truncate text-[17px] font-bold leading-6 ${toneText[tone]}`}>
        {value}
      </div>
      {hint ? <div className="truncate text-[10px] text-ink-3">{hint}</div> : null}
    </button>
  );
}

export function IconBadge({
  children,
  tone = 'info',
  className = '',
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${toneSoft[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Sheet({
  open,
  onClose,
  children,
  title,
  subtitle,
  className = '',
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
  subtitle?: string;
  className?: string;
}) {
  if (!open) return null;
  return (
    <div className="absolute inset-0 z-50">
      <button
        type="button"
        aria-label="关闭"
        className="absolute inset-0 h-full w-full cursor-default bg-black/35 animate-fade"
        onClick={onClose}
      />
      <div
        className={`animate-sheet absolute inset-x-0 bottom-0 flex max-h-[90%] flex-col rounded-t-[24px] bg-white shadow-[0_-8px_40px_rgba(0,0,0,.18)] ${className}`}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#E3E1DC]" />
        {title ? (
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-2 pt-3">
            <div>
              <h3 className="text-h2 text-ink">{title}</h3>
              {subtitle ? <p className="mt-0.5 text-small text-ink-3">{subtitle}</p> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="press -mr-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F0EC] text-ink-3"
            >
              <X size={18} />
            </button>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
        {icon}
      </div>
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {hint ? <p className="text-small text-ink-3">{hint}</p> : null}
    </div>
  );
}

export function ProgressBar({
  value,
  tone = 'info',
  className = '',
}: {
  value: number;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-pill bg-[#EFEDE8] ${className}`}>
      <div
        className={`h-full rounded-pill transition-all duration-300 ${toneBar[tone]}`}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

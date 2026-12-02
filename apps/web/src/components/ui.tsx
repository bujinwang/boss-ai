import {
  forwardRef,
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export type Tone = 'default' | 'success' | 'warn' | 'danger' | 'info';

export const toneText: Record<Tone, string> = {
  default: 'text-ink',
  success: 'text-success',
  warn: 'text-[#B97708]',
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

export function cls(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ');
}

export function Card({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cls(
        'rounded-card bg-white p-4 text-left shadow-card',
        onClick && 'press w-full',
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function SectionTitle({
  title,
  hint,
  action,
  className,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cls('mb-3 flex items-end justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold leading-6 text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-small text-ink-3">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  action,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {eyebrow ? (
          <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-deep">
            {eyebrow}
          </div>
        ) : null}
        <h1 className="text-[26px] font-bold leading-[32px] tracking-tight text-ink">{title}</h1>
        {subtitle ? <p className="mt-1 text-small text-ink-3">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </header>
  );
}

export function Pill({
  tone = 'default',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cls(
        'inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[12px] font-semibold leading-4',
        toneSoft[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type BtnSize = 'sm' | 'md' | 'lg';

const btnVariants: Record<BtnVariant, string> = {
  primary: 'bg-brand text-white shadow-float hover:bg-brand-deep',
  secondary: 'bg-ink text-white hover:bg-[#2b3038]',
  ghost: 'bg-white text-ink border border-line hover:bg-[#FAF9F6]',
  danger: 'bg-danger text-white hover:bg-[#c93b40]',
  soft: 'bg-brand-soft text-brand-deep hover:bg-[#FFE5D8]',
};

const btnSizes: Record<BtnSize, string> = {
  sm: 'h-9 px-3 text-[12.5px] rounded-[10px]',
  md: 'h-11 px-4 text-[14px] rounded-[12px]',
  lg: 'h-12 px-5 text-[15px] rounded-[13px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  loading,
  disabled,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: BtnSize;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      className={cls(
        'press inline-flex items-center justify-center gap-1.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        btnVariants[variant],
        btnSizes[size],
        className,
      )}
      {...props}
      disabled={disabled || loading}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : null}
      {children}
    </button>
  );
}

export function IconBadge({
  children,
  tone = 'info',
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cls(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]',
        toneSoft[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = 'default',
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={cls('rounded-[13px] border border-line/70 bg-white p-3.5', className)}>
      <div className="text-[11px] font-medium text-ink-3">{label}</div>
      <div className={cls('num mt-1 text-[22px] font-bold leading-7', toneText[tone])}>
        {value}
      </div>
      {hint ? <div className="mt-0.5 text-[10.5px] text-ink-3">{hint}</div> : null}
    </div>
  );
}

export function Spinner({ label = '加载中…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-ink-3">
      <Loader2 size={18} className="animate-spin text-brand" />
      <span className="text-small">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line bg-white/60 px-6 py-10 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
        {icon}
      </div>
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {hint ? <p className="max-w-sm text-small text-ink-3">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-[#F5C6C7] bg-[#FDECEC] px-6 py-8 text-center">
      <AlertTriangle size={22} className="text-danger" />
      <div className="text-[14px] font-semibold text-ink">{message}</div>
      {onRetry ? (
        <Button variant="ghost" size="sm" onClick={onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cls('block', className)}>
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-ink">{label}</span>
        {hint ? <span className="text-[10.5px] text-ink-3">{hint}</span> : null}
      </span>
      {children}
      {error ? <span className="mt-1 block text-[11px] text-danger">{error}</span> : null}
    </label>
  );
}

const inputClass =
  'w-full rounded-[11px] border border-line bg-white px-3 py-2.5 text-[13.5px] text-ink outline-none transition-colors placeholder:text-ink-3/60 focus:border-brand disabled:bg-[#F5F4F0] disabled:text-ink-3';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cls(inputClass, className)} {...props} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cls(inputClass, 'resize-none', className)} {...props} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...props }, ref) {
    return (
      <select ref={ref} className={cls(inputClass, 'appearance-none pr-8', className)} {...props}>
        {children}
      </select>
    );
  },
);

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="press flex h-10 w-12 items-center justify-center rounded-full disabled:opacity-50"
    >
      <span
        className={cls(
          'relative flex h-[26px] w-[44px] items-center rounded-pill transition-colors',
          checked ? 'bg-brand' : 'bg-[#DDDAD3]',
        )}
      >
        <span
          className={cls(
            'absolute h-[20px] w-[20px] rounded-full bg-white shadow-sm transition-all',
            checked ? 'left-[21px]' : 'left-[3px]',
          )}
        />
      </span>
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cls('grid gap-1 rounded-[13px] bg-[#EFEDE8] p-1', className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cls(
            'press h-9 rounded-[10px] px-2 text-[12.5px] font-semibold',
            option.value === value ? 'bg-white text-ink shadow-sm' : 'text-ink-3',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="关闭"
        className="absolute inset-0 bg-black/35 animate-fade"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cls(
          'animate-slide-up relative flex max-h-[92vh] w-full flex-col rounded-t-[20px] bg-white shadow-2xl sm:rounded-[18px]',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[17px] font-bold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="press -mr-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F0EC] text-ink-3"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-line px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = '确认',
  tone = 'primary',
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="lg"
            className="flex-1"
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex items-start gap-2.5 rounded-[12px] bg-[#FBFAF8] p-3.5 text-[13px] leading-5 text-ink">
        <Info size={16} className="mt-0.5 shrink-0 text-brand-deep" />
        <div>{description}</div>
      </div>
    </Modal>
  );
}

export function Toast({
  message,
  tone,
  onClose,
}: {
  message: string;
  tone: Tone;
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 3200);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[70] flex justify-center px-4 lg:bottom-8">
      <div
        className={cls(
          'animate-fade pointer-events-auto flex max-w-md items-center gap-2 rounded-[12px] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg',
          tone === 'danger' ? 'bg-danger' : tone === 'success' ? 'bg-success' : 'bg-ink',
        )}
      >
        {tone === 'success' ? <CheckCircle2 size={15} /> : null}
        {tone === 'danger' ? <AlertTriangle size={15} /> : null}
        <span>{message}</span>
        <button type="button" onClick={onClose} aria-label="关闭提示" className="ml-1 opacity-70">
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
  align?: 'left' | 'right';
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  onRowClick,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="py-4">
        {empty ?? <div className="py-8 text-center text-small text-ink-3">暂无数据</div>}
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line">
            {columns.map((col) => (
              <th
                key={col.key}
                className={cls(
                  'whitespace-nowrap px-2 py-2 text-[11px] font-semibold text-ink-3 first:pl-0 last:pr-0',
                  col.align === 'right' && 'text-right',
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cls(
                'border-b border-line/70 last:border-0',
                onRowClick && 'cursor-pointer hover:bg-[#FBFAF8]',
              )}
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={cls(
                    'px-2 py-3 text-[13px] text-ink first:pl-0 last:pr-0',
                    col.align === 'right' && 'text-right',
                    col.className,
                  )}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProgressBar({ value, tone = 'info' }: { value: number; tone?: Tone }) {
  const colors: Record<Tone, string> = {
    default: 'bg-ink-3',
    success: 'bg-success',
    warn: 'bg-warn',
    danger: 'bg-danger',
    info: 'bg-brand',
  };
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-pill bg-[#EFEDE8]">
      <div
        className={cls('h-full rounded-pill transition-all duration-300', colors[tone])}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

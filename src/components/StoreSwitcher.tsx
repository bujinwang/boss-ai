import { ChevronDown, Store as StoreIcon } from 'lucide-react';
import { stores } from '../data/mock';
import { useAppStore } from '../store/useAppStore';

export function StoreSwitcher({ className = '' }: { className?: string }) {
  const storeId = useAppStore((s) => s.storeId);
  const role = useAppStore((s) => s.role);
  const setStore = useAppStore((s) => s.setStore);

  const visible = role === 'boss' ? stores : stores.filter((s) => s.id === 'central');
  const locked = role !== 'boss';

  return (
    <div
      className={`relative inline-flex h-11 items-center gap-1.5 rounded-pill border border-line bg-white pl-3 pr-8 text-[13px] font-semibold text-ink shadow-sm ${className}`}
    >
      <StoreIcon size={15} className="shrink-0 text-brand-deep" />
      <select
        value={locked ? 'central' : storeId}
        disabled={locked}
        onChange={(e) => setStore(e.target.value)}
        aria-label="切换门店"
        className="max-w-[150px] appearance-none bg-transparent pr-1 text-[13px] font-semibold text-ink outline-none disabled:opacity-80"
      >
        {!locked ? <option value="all">全部门店</option> : null}
        {visible.map((s) => (
          <option key={s.id} value={s.id}>
            {s.short}
          </option>
        ))}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3"
      />
    </div>
  );
}

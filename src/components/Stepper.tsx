import { Check } from 'lucide-react';

const STEPS = ['清点', '订货', '收货', '付款'];

export function Stepper({
  current,
  maxUnlocked,
  onSelect,
}: {
  current: number;
  maxUnlocked?: number;
  onSelect: (step: number) => void;
}) {
  const unlock = maxUnlocked ?? current;
  return (
    <div className="flex items-start px-1">
      {STEPS.map((label, i) => {
        const step = i + 1;
        const done = step < current;
        const active = step === current;
        const unlocked = step <= unlock;
        return (
          <div key={label} className="flex flex-1 items-start last:flex-none">
            <button
              type="button"
              onClick={() => unlocked && onSelect(step)}
              disabled={!unlocked}
              className="press flex min-w-0 flex-col items-center gap-1"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-bold transition-colors ${
                  done
                    ? 'bg-success text-white'
                    : active
                      ? 'bg-brand text-white shadow-float'
                      : unlocked
                        ? 'bg-[#EFEDE8] text-ink'
                        : 'bg-[#EFEDE8] text-ink-3/60'
                }`}
              >
                {done ? <Check size={14} strokeWidth={3} /> : step}
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  active ? 'text-brand-deep' : done ? 'text-success' : unlocked ? 'text-ink' : 'text-ink-3/60'
                }`}
              >
                {label}
              </span>
            </button>
            {step < STEPS.length ? (
              <span
                className={`mx-1 mt-[13px] h-[2px] flex-1 rounded-full ${
                  step < current ? 'bg-success' : 'bg-[#EFEDE8]'
                }`}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

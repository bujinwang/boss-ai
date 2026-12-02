import { useEffect, type ReactNode } from 'react';
import { BatteryFull, Mic, Signal, Wifi } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function StatusBar() {
  return (
    <div className="flex h-11 shrink-0 items-end justify-between px-6 pb-1.5 pt-2 text-ink">
      <span className="num text-[14px] font-semibold tracking-tight">9:41</span>
      <div className="flex items-center gap-1.5">
        <Signal size={14} strokeWidth={2.6} />
        <Wifi size={14} strokeWidth={2.6} />
        <BatteryFull size={18} strokeWidth={2.2} />
      </div>
    </div>
  );
}

export function MicFab() {
  const openMic = useAppStore((s) => s.openMic);
  const running = useAppStore((s) => s.running);
  const demoRunning = useAppStore((s) => s.demo.running);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[80px] z-30 flex justify-end px-4">
      <button
        type="button"
        onClick={openMic}
        aria-label="打开掌柜语音助手"
        className={`press pointer-events-auto flex h-[58px] w-[58px] items-center justify-center rounded-full bg-brand text-white shadow-float ${
          demoRunning || running ? 'animate-pulse-soft' : ''
        }`}
      >
        <Mic size={25} strokeWidth={2.2} />
      </button>
    </div>
  );
}

export function Toast() {
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => clearToast(), 2800);
    return () => window.clearTimeout(t);
  }, [toast, clearToast]);

  if (!toast) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[150px] z-[60] flex justify-center px-6">
      <div className="animate-fade max-w-full rounded-[14px] bg-ink px-4 py-2.5 text-center text-[13px] font-medium leading-5 text-white shadow-lg">
        {toast}
      </div>
    </div>
  );
}

export function PhoneShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="desktop-only fixed left-8 top-7 max-w-[260px]">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-[17px] text-white shadow-float">
            掌
          </span>
          <div>
            <div className="text-[15px] font-bold text-ink">掌柜 AI</div>
            <div className="text-[11px] text-ink-3">说一句话，活就干完</div>
          </div>
        </div>
        <p className="mt-5 text-[12px] leading-5 text-ink-3">
          移动优先 · 语音优先 · CAD
          <br />
          面向加拿大餐饮小老板的多店管家
        </p>
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-pill bg-white/70 px-2.5 py-1 text-[11px] text-ink-3">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          演示原型 · 数据为 mock
        </div>
      </div>

      <div className="app-shell">
        <StatusBar />
        <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
      </div>

      <div className="desktop-only fixed bottom-7 right-8 max-w-[220px] text-right text-[11px] leading-5 text-ink-3">
        iPhone 14 · 390 × 844
        <br />
        无外部 API Key，离线可跑核心流程
      </div>
    </div>
  );
}

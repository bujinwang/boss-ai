import { ShieldCheck } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Btn, Sheet } from './ui';

export function ConfirmSheet() {
  const pending = useAppStore((s) => s.pendingAction);
  const cancel = useAppStore((s) => s.cancelConfirm);
  const confirm = useAppStore((s) => s.confirmAction);

  return (
    <Sheet open={Boolean(pending)} onClose={cancel} title="执行前，先看一眼">
      {pending ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6">
          <div className="mb-3 flex items-center gap-2.5 rounded-[14px] bg-brand-soft px-3.5 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-brand-deep">
              <ShieldCheck size={19} />
            </span>
            <div>
              <div className="text-[14px] font-bold text-ink">{pending.action.confirmTitle ?? '确认执行？'}</div>
              <div className="text-[11px] text-ink-3">涉及钱、排班、群发的动作，掌柜都会先给你预览。</div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-[14px] border border-line bg-[#FBFAF8] px-4 py-3.5">
            {(pending.action.confirmLines ?? []).map((line, i) => (
              <div key={i} className="flex items-start gap-2 text-[13px] leading-5 text-ink">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                <span>{line}</span>
              </div>
            ))}
          </div>

          <p className="mt-3 text-[11px] leading-4 text-ink-3">
            由「{pending.flowTitle}」发起 · 执行后会写入操作时间线，可回看。
          </p>

          <div className="mt-auto flex gap-2.5 pt-5">
            <Btn variant="ghost" size="lg" className="flex-1" onClick={cancel}>
              再想想
            </Btn>
            <Btn variant="primary" size="lg" className="flex-1" onClick={confirm}>
              确认执行
            </Btn>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}

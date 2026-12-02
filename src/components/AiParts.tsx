import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { FlowResult } from '../types';
import { Btn } from './ui';

export function AiAvatar({ size = 30 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FF9A6C] to-brand text-white shadow-sm"
      style={{ width: size, height: size }}
    >
      <Sparkles size={size * 0.5} strokeWidth={2.2} />
    </span>
  );
}

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[82%] rounded-[16px] rounded-br-[5px] bg-brand px-3.5 py-2.5 text-[13px] font-medium leading-5 text-white shadow-sm">
        {text}
      </div>
    </div>
  );
}

export function SpeechBubble({ text, name = '掌柜' }: { text: string; name?: string }) {
  return (
    <div className="flex items-start gap-2">
      <AiAvatar />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-ink-3">
          {name}
          <span className="rounded-pill bg-brand-soft px-1.5 py-[1px] text-[9px] text-brand-deep">AI</span>
        </div>
        <div className="rounded-[16px] rounded-tl-[5px] border border-line/70 bg-white px-3.5 py-3 text-[13.5px] leading-[21px] text-ink shadow-sm">
          {text}
        </div>
      </div>
    </div>
  );
}

export function ThinkingBubble({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2">
      <AiAvatar />
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-[10px] font-semibold text-ink-3">掌柜正在处理…</div>
        <div className="flex items-center gap-2.5 rounded-[16px] rounded-tl-[5px] border border-line/70 bg-white px-3.5 py-3 shadow-sm">
          <Loader2 size={17} className="animate-spin-slow shrink-0 text-brand" />
          <div className="min-w-0">
            <div className="text-[13px] font-medium leading-[19px] text-ink">{text}</div>
            <div className="text-[10.5px] text-ink-3">先查清数据，再动手 · 全程可解释</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FlowActions({ result }: { result: FlowResult }) {
  const navigate = useNavigate();
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const confirmed = useAppStore((s) => s.confirmedActions);
  const actions = result.actions ?? [];

  if (!actions.length) return null;

  return (
    <div className="space-y-2">
      {actions.map((action) => {
        const done = confirmed.includes(action.id);
        if (done) {
          return (
            <div
              key={action.id}
              className="flex h-11 w-full items-center justify-center gap-1.5 rounded-[13px] border border-success/30 bg-[#E8F6EF] text-[14px] font-semibold text-success"
            >
              <CheckCircle2 size={16} />
              已执行 · {action.label}
            </div>
          );
        }
        return (
          <Btn
            key={action.id}
            size="lg"
            variant={action.tone === 'ghost' ? 'ghost' : action.tone === 'success' ? 'success' : 'primary'}
            onClick={() => {
              if (action.kind === 'navigate') {
                if (action.to) navigate(action.to);
              } else {
                requestConfirm(action, result.title);
              }
            }}
          >
            {action.label}
          </Btn>
        );
      })}
    </div>
  );
}

export function Transcript({
  command,
  result,
  thinking,
  running,
}: {
  command?: string;
  result: FlowResult | null;
  thinking: string;
  running: boolean;
}) {
  return (
    <div className="space-y-3">
      {command ? <UserBubble text={command} /> : null}
      {running ? <ThinkingBubble text={thinking || '掌柜正在处理…'} /> : null}
      {!running && result ? (
        <>
          <SpeechBubble text={result.speech} />
          <div className="pl-9">
            <FlowActions result={result} />
          </div>
        </>
      ) : null}
    </div>
  );
}

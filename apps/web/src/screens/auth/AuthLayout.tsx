import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-80 w-80 rounded-full bg-[#FF9A6C]/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-brand text-[22px] font-bold shadow-float">
            掌
          </span>
          <div>
            <div className="text-[17px] font-bold">掌柜 AI</div>
            <div className="text-[11px] text-white/55">餐饮经营助手</div>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-[34px] font-bold leading-[42px] tracking-tight">
            说一句话，
            <br />
            店里的活就干完。
          </h2>
          <p className="mt-4 text-[14px] leading-6 text-white/65">
            排班、进货、对账、工资税务、经营复盘——掌柜先查真实数据，再帮你做。
            涉及钱和员工的动作，都会先让你确认。
          </p>
          <ul className="mt-8 space-y-3">
            {[
              '真实 POS / 平台到账对账，不靠感觉',
              '阿省排班合规检查，换班自动找合规人选',
              'CRA 工资代扣估算与申报倒计时',
              '多店经营一眼看清，异常店点名',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2 text-[13px] text-white/75">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#7BE0B0]" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative text-[10.5px] text-white/35">
          © {new Date().getFullYear()} 掌柜 AI · Edmonton, Alberta
        </div>
      </div>

      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-brand text-xl font-bold text-white shadow-float">
              掌
            </span>
            <div>
              <div className="text-[16px] font-bold">掌柜 AI</div>
              <div className="text-[10.5px] text-ink-3">餐饮经营助手</div>
            </div>
          </div>
          <h1 className="text-[27px] font-bold leading-9 tracking-tight text-ink">{title}</h1>
          {subtitle ? <p className="mt-1.5 text-[13px] leading-5 text-ink-3">{subtitle}</p> : null}
          <div className="mt-7">{children}</div>
          {footer ? <div className="mt-6 text-center text-[12px] text-ink-3">{footer}</div> : null}
        </div>
      </div>
    </div>
  );
}

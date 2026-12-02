import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

export function FormAlert({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger"
    >
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}

export function NotConfiguredNotice({
  feature,
  env,
  hint,
}: {
  feature: string;
  env: readonly string[];
  hint?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="rounded-[12px] border border-[#F2D3A7] bg-[#FEF7EA] p-3.5 text-[12px] leading-5 text-[#8A5A00]"
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <AlertTriangle size={16} className="shrink-0" />
        {feature}尚未配置
      </div>
      <p className="mt-1">
        服务端缺少以下环境变量，配置并重启 API 后即可重试（变量名称仅为配置说明，不会显示具体值）：
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {env.map((name) => (
          <code
            key={name}
            className="rounded-[6px] bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#6B4700]"
          >
            {name}
          </code>
        ))}
      </div>
      {hint ? <div className="mt-2 text-[11.5px]">{hint}</div> : null}
    </div>
  );
}

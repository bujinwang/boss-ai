import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronRight,
  Clock3,
  PackagePlus,
  Play,
  ReceiptText,
  Sparkles,
  Store as StoreIcon,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import { DEMO_TODAY, painPoints, scopedStores, stores } from '../../data/mock';
import { cad, cnDateFull } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { Tone } from '../../types';
import { IconBadge, Pill, SectionTitle, toneSoft } from '../../components/ui';
import { StoreSwitcher } from '../../components/StoreSwitcher';

const PAIN_ICONS: Record<string, typeof CalendarDays> = {
  CalendarDays,
  PackagePlus,
  Wallet,
  ReceiptText,
  TrendingUp,
};

const QUICK_LINKS = [
  { to: '/insights', label: '经营复盘', icon: TrendingUp, tone: 'success' as Tone },
  { to: '/tax', label: '税务工资', icon: ReceiptText, tone: 'warn' as Tone },
  { to: '/stores', label: '多店看板', icon: StoreIcon, tone: 'info' as Tone },
  { to: '/profile', label: '我的', icon: UserRound, tone: 'default' as Tone },
];

function greetingName(role: string): string {
  if (role === 'manager') return '王店长';
  if (role === 'staff') return '小陈';
  return '王老板';
}

export function Today() {
  const navigate = useNavigate();
  const storeId = useAppStore((s) => s.storeId);
  const role = useAppStore((s) => s.role);
  const history = useAppStore((s) => s.history);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const startDemo = useAppStore((s) => s.startDemo);
  const demo = useAppStore((s) => s.demo);
  const setToast = useAppStore((s) => s.setToast);

  const scoped = scopedStores(storeId);
  const revenue = scoped.reduce((a, s) => a + s.todayRevenue, 0);
  const yesterday = scoped.reduce((a, s) => a + s.yesterdayRevenue, 0);
  const cash = scoped.reduce((a, s) => a + s.cash, 0);
  const fees = scoped.reduce((a, s) => a + s.platformFees, 0);
  const delta = yesterday ? ((revenue - yesterday) / yesterday) * 100 : 0;

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  return (
    <div className="pb-28">
      <header className="px-5 pb-3 pt-1">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-ink-3">
              {cnDateFull(DEMO_TODAY)} · Edmonton
            </div>
            <h1 className="mt-0.5 text-[24px] font-bold leading-[30px] tracking-tight text-ink">
              早上好，{greetingName(role)}
            </h1>
            <p className="mt-0.5 text-small text-ink-3">说一句话，活就干完。</p>
          </div>
          <button
            type="button"
            aria-label="通知"
            onClick={() => setToast('今天有 2 条主动提醒：南门店损耗、草莓临期')}
            className="press relative mt-1 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-white text-ink shadow-sm"
          >
            <Bell size={18} />
            <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-danger" />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <StoreSwitcher />
          <Pill tone="success">营业中</Pill>
          <Pill tone="info">Pro 订阅</Pill>
        </div>
      </header>

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-white/65">今日营业额</span>
              <span className={`num rounded-pill px-2 py-0.5 text-[11px] font-bold ${delta >= 0 ? 'bg-success/20 text-[#7BE0B0]' : 'bg-danger/20 text-[#FF9EA1]'}`}>
                {delta >= 0 ? '+' : '−'}
                {Math.abs(delta).toFixed(1)}% 较昨日
              </span>
            </div>
            <div className="num mt-1 text-[30px] font-bold leading-[36px] tracking-tight">
              {cad(revenue)}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">现金</div>
                <div className="num text-[14px] font-bold">{cad(cash, { decimals: false })}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">平台抽成</div>
                <div className="num text-[14px] font-bold">{cad(fees)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">待处理</div>
                <div className="text-[14px] font-bold text-[#FFB392]">4 件</div>
              </div>
            </div>

            {storeId === 'all' ? (
              <div className="mt-3 flex items-center gap-1.5 border-t border-white/10 pt-2.5">
                {stores.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => useAppStore.getState().setStore(s.id)}
                    className="press min-w-0 flex-1 rounded-[9px] bg-white/5 px-2 py-1.5 text-left"
                  >
                    <div className="truncate text-[10px] text-white/55">{s.short}</div>
                    <div className="num truncate text-[12px] font-semibold">{cad(s.todayRevenue, { decimals: false })}</div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2.5 rounded-card border border-brand/15 bg-gradient-to-br from-brand-soft to-[#FFF9F4] p-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white text-brand-deep shadow-sm">
            <Sparkles size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-bold text-ink">掌柜刚发现 2 件事</div>
            <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
              南门店损耗率 6.8%，是另外两店的 2 倍；草莓今天到期 1.5kg，先出草莓单品。要我展开说吗？
            </p>
            <button
              type="button"
              onClick={() => ask('三家店昨天怎么样')}
              className="press mt-1.5 inline-flex items-center gap-0.5 text-[11.5px] font-bold text-brand-deep"
            >
              让掌柜解释 <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="mt-3">
          <button
            type="button"
            disabled={demo.running}
            onClick={() => void startDemo()}
            className="press flex w-full items-center gap-3 rounded-card bg-gradient-to-r from-brand to-[#FF9A6C] px-4 py-3 text-left text-white shadow-float disabled:opacity-70"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
              <Play size={18} fill="currentColor" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-bold">一键演示全部 5 大痛点</span>
              <span className="block text-[11px] text-white/80">
                {demo.running ? '演示进行中…请稍候' : '按顺序自动跑 5 个流程，约 15 秒'}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-white/80" />
          </button>
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle title="5 大痛点 · 点一条立刻看结果" hint="语音说，或点卡片直接演示" />
        <div className="space-y-2">
          {painPoints.map((p) => {
            const Icon = PAIN_ICONS[p.icon] ?? Sparkles;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => ask(p.command)}
                className="press flex w-full items-center gap-3 rounded-[14px] border border-line/70 bg-white px-3 py-2.5 text-left shadow-sm"
              >
                <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] ${toneSoft[p.tone]}`}>
                  <Icon size={18} />
                  <span className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[9px] font-bold text-white">
                    {p.index}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-bold text-ink">{p.title}</span>
                  <span className="block truncate text-[11px] text-ink-3">{p.subtitle}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 rounded-pill bg-[#F5F4F0] px-2 py-1 text-[10px] font-semibold text-ink-3">
                  演示 <ChevronRight size={11} />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="常用" hint="不用语音也能直达" />
        <div className="grid grid-cols-4 gap-2">
          {QUICK_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <button
                key={link.to}
                type="button"
                onClick={() => navigate(link.to)}
                className="press flex flex-col items-center gap-1.5 rounded-[13px] border border-line/70 bg-white py-3 shadow-sm"
              >
                <IconBadge tone={link.tone}>
                  <Icon size={17} />
                </IconBadge>
                <span className="text-[10.5px] font-semibold text-ink">{link.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle
          title="掌柜最近做过"
          hint="所有操作都留在时间线里"
          action={
            <button
              type="button"
              onClick={openMic}
              className="press text-[11px] font-semibold text-brand-deep"
            >
              打开对话
            </button>
          }
        />
        <div className="rounded-card border border-line/70 bg-white p-1.5 shadow-sm">
          {history.length === 0 ? (
            <div className="flex items-center gap-2.5 px-2.5 py-3 text-ink-3">
              <Clock3 size={16} />
              <div className="text-[11.5px]">还没有操作记录。点底部麦克风说一句话，或点上面的痛点卡片。</div>
            </div>
          ) : (
            <div className="divide-y divide-line/70">
              {history.slice(0, 3).map((h) => (
                <div key={h.id} className="flex items-center gap-2.5 px-2.5 py-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
                    <Clock3 size={13} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-ink">{h.title}</div>
                    <div className="truncate text-[10px] text-ink-3">{h.command}</div>
                  </div>
                  <span className="num shrink-0 text-[10px] text-ink-3">
                    {new Date(h.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        演示数据为 mock · 金额均为 CAD · 不接真实 POS / CRA / 支付
      </p>
    </div>
  );
}

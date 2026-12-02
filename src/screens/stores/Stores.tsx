import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Building2,
  ChevronRight,
  MapPin,
  ShoppingCart,
  Sparkles,
  Users,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import {
  Btn,
  IconBadge,
  Pill,
  SectionTitle,
  toneText,
} from '../../components/ui';
import { getStore, stores } from '../../data/mock';
import { cad, pct } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { FlowAction, Tone } from '../../types';

const todayTotal = stores.reduce((sum, s) => sum + s.todayRevenue, 0);
const yesterdayTotal = stores.reduce((sum, s) => sum + s.yesterdayRevenue, 0);
const revenueDelta = yesterdayTotal ? ((todayTotal - yesterdayTotal) / yesterdayTotal) * 100 : 0;
const avgLoss = stores.reduce((sum, s) => sum + s.lossRate, 0) / stores.length;
const badReviews = stores.reduce((sum, s) => sum + s.badReviews, 0);

const REPORTS = [
  {
    manager: '王梅',
    store: '市中心店',
    text: '周六陈晓病假，Kevin 愿意顶 14:00–22:00，等你批准。',
    status: '需关注',
    tone: 'warn' as const,
  },
  {
    manager: '李强',
    store: '西茂店',
    text: '晚高峰出杯 2 分 10 秒，比上周快 15 秒；营业额 +5.9%。',
    status: '正常',
    tone: 'success' as const,
  },
  {
    manager: '张薇',
    store: '南门店',
    text: '今天损耗 6.8%，珍珠报废偏多，明天想减备 2kg。',
    status: '需关注',
    tone: 'warn' as const,
  },
];

function MiniMetric({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  return (
    <div className="min-w-0 rounded-[10px] bg-[#F7F6F2] px-2.5 py-1.5">
      <div className="truncate text-[10px] text-ink-3">{label}</div>
      <div className={`num truncate text-[13px] font-bold ${toneText[tone]}`}>{value}</div>
    </div>
  );
}

export function Stores() {
  const navigate = useNavigate();
  const storeId = useAppStore((s) => s.storeId);
  const setStore = useAppStore((s) => s.setStore);
  const setToast = useAppStore((s) => s.setToast);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const requestConfirm = useAppStore((s) => s.requestConfirm);

  const activeStore = storeId === 'all' ? undefined : getStore(storeId);

  const enterStore = (id: string, short: string) => {
    setStore(id);
    navigate('/');
    setToast('已切换到 ' + short);
  };

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  const centralPo: FlowAction = {
    id: 'central-po',
    label: '确认生成集中采购单',
    kind: 'confirm',
    effect: 'generic',
    confirmTitle: '确认生成集中采购单？',
    confirmLines: ['珍珠 24kg 合并下单', '供应商 Sysco Edmonton', '预计省 C$48'],
    toast: '集中采购单已生成，省 C$48 ✅',
  };

  const approveCover: FlowAction = {
    id: 'sat-cover-approve',
    label: '批准周六顶班',
    kind: 'confirm',
    effect: 'generic',
    confirmTitle: '批准 Kevin 顶周六班？',
    confirmLines: ['市中心店 · 周六 14:00–22:00', '陈晓病假，Kevin 顶班', '本周工时 24h，不超 40h'],
    toast: '已批准：Kevin 顶市中心店周六班 ✅',
  };

  return (
    <div className="pb-28">
      <PageHeader
        title="我的店"
        subtitle="三家店一眼看清，AI 点名异常"
        eyebrow="STORES"
        showStore={false}
        right={<Pill tone="info">3 家店</Pill>}
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-white/65">三店今日营收合计</span>
              <span
                className={`num inline-flex items-center gap-0.5 rounded-pill px-2 py-0.5 text-[11px] font-bold ${
                  revenueDelta >= 0
                    ? 'bg-success/20 text-[#7BE0B0]'
                    : 'bg-danger/20 text-[#FF9EA1]'
                }`}
              >
                {revenueDelta >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                {Math.abs(revenueDelta).toFixed(1)}% 较昨日
              </span>
            </div>
            <div className="num mt-1 text-[30px] font-bold leading-[36px] tracking-tight">
              {cad(todayTotal)}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">较昨日多收</div>
                <div className="num text-[14px] font-bold text-[#7BE0B0]">
                  +{cad(todayTotal - yesterdayTotal)}
                </div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">平均损耗率</div>
                <div className="num text-[14px] font-bold text-[#FFB392]">{pct(avgLoss)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">坏评总数</div>
                <div className="num text-[14px] font-bold">{badReviews} 条</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setToast('2 件待决策：① 市中心店周六顶班 ② 南门店明天珍珠减备 2kg')
              }
              className="press mt-3 flex min-h-[44px] w-full items-center justify-between rounded-[10px] border-t border-white/10 pt-2.5 text-left"
            >
              <span className="text-[11.5px] font-semibold text-[#FFB392]">
                2 件待你决策 · 南门店损耗、周末顶班
              </span>
              <ChevronRight size={14} className="shrink-0 text-white/55" />
            </button>
          </div>
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle title="门店一览" hint="点进去就只看这家店" />
        <div className="space-y-2.5">
          {stores.map((s) => {
            const delta = s.yesterdayRevenue
              ? ((s.todayRevenue - s.yesterdayRevenue) / s.yesterdayRevenue) * 100
              : 0;
            const active = storeId === s.id;
            const lossDanger = s.lossRate >= 6;
            return (
              <div
                key={s.id}
                className={`rounded-card border bg-white p-4 shadow-card ${
                  active ? 'border-brand ring-1 ring-brand/20' : 'border-line/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <IconBadge tone={lossDanger ? 'danger' : 'info'}>
                      <Building2 size={17} />
                    </IconBadge>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-[15px] font-bold text-ink">{s.short}</h3>
                        {active ? <Pill tone="info">当前</Pill> : null}
                        {lossDanger ? <Pill tone="danger">损耗异常</Pill> : null}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-3">
                        <MapPin size={11} className="shrink-0" />
                        <span className="truncate">
                          {s.address} · 店长 {s.manager}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num text-[17px] font-bold leading-6 text-ink">
                      {cad(s.todayRevenue)}
                    </div>
                    <div
                      className={`num flex items-center justify-end gap-0.5 text-[10.5px] font-semibold ${
                        delta >= 0 ? 'text-success' : 'text-danger'
                      }`}
                    >
                      {delta >= 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                      {Math.abs(delta).toFixed(1)}% 较昨日
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <MiniMetric
                    label="损耗率"
                    value={pct(s.lossRate)}
                    tone={lossDanger ? 'danger' : s.lossRate >= 4 ? 'warn' : 'success'}
                  />
                  <MiniMetric
                    label="人效"
                    value={`C$${s.laborEfficiency}/h`}
                    tone={s.laborEfficiency >= 70 ? 'success' : 'default'}
                  />
                  <MiniMetric
                    label="差评"
                    value={`${s.badReviews} 条`}
                    tone={s.badReviews >= 5 ? 'danger' : s.badReviews >= 2 ? 'warn' : 'success'}
                  />
                </div>

                <Btn
                  variant="ghost"
                  size="md"
                  className="mt-3 w-full"
                  onClick={() => enterStore(s.id, s.short)}
                >
                  进入该店
                  <ArrowRight size={14} />
                </Btn>
              </div>
            );
          })}
        </div>
        {activeStore ? (
          <button
            type="button"
            onClick={() => {
              setStore('all');
              setToast('已回到三店汇总');
            }}
            className="press mt-2 flex h-11 w-full items-center justify-center gap-1 text-[11px] font-semibold text-brand-deep"
          >
            当前只看 {activeStore.short} · 点这里回到三店汇总
            <ChevronRight size={12} />
          </button>
        ) : null}
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="跨店对比" hint="同口径 · 今日实时" />
        <div className="rounded-card bg-white p-4 shadow-card">
          <div className="grid grid-cols-[1.25fr_1.1fr_0.9fr_0.7fr_0.7fr] gap-1 border-b border-line px-2 pb-1.5 text-[10px] font-semibold text-ink-3">
            <span>门店</span>
            <span className="text-right">营收</span>
            <span className="text-right">损耗率</span>
            <span className="text-right">人效</span>
            <span className="text-right">差评</span>
          </div>
          {stores.map((s) => (
            <div
              key={s.id}
              className={`mt-1 grid grid-cols-[1.25fr_1.1fr_0.9fr_0.7fr_0.7fr] items-center gap-1 rounded-[9px] px-2 py-2 ${
                s.id === 'south' ? 'bg-[#FDECEC]' : ''
              }`}
            >
              <span className="truncate text-[12px] font-bold text-ink">{s.short}</span>
              <span className="num text-right text-[11.5px] font-semibold text-ink">
                {cad(s.todayRevenue, { decimals: false })}
              </span>
              <span
                className={`num text-right text-[11.5px] font-semibold ${
                  s.lossRate >= 6 ? 'text-danger' : 'text-ink'
                }`}
              >
                {pct(s.lossRate)}
              </span>
              <span className="num text-right text-[11.5px] font-semibold text-ink">
                C${s.laborEfficiency}
              </span>
              <span
                className={`num text-right text-[11.5px] font-semibold ${
                  s.badReviews >= 5 ? 'text-danger' : 'text-ink'
                }`}
              >
                {s.badReviews}
              </span>
            </div>
          ))}
          <p className="mt-2 text-[10px] leading-4 text-ink-3">
            人效 = 每工时营业额。南门店损耗与差评都飘红，是今天要先处理的店。
          </p>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="AI 点名" hint="不等你问，主动说" />
        <div className="rounded-card border border-danger/15 bg-gradient-to-br from-[#FDECEC] to-[#FFF9F4] p-4">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white text-danger shadow-sm">
              <AlertTriangle size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold text-ink">
                南门店损耗 6.8%，是另外两店的 2 倍
              </div>
              <p className="mt-1 text-[11.5px] leading-[17px] text-ink-3">
                市中心店 3.1%、西茂店 2.9%。南门店差评 5 条，占三店 8 条的大半，等太久和珍珠口感各占一半。要我拆开看吗？
              </p>
              <Btn
                variant="primary"
                size="md"
                className="mt-3 w-full"
                onClick={() => ask('三家店昨天怎么样')}
              >
                <Sparkles size={15} />
                让掌柜分析
              </Btn>
            </div>
          </div>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="能省的钱" hint="三家店一起算，才看得出浪费" />
        <div className="space-y-2.5">
          <div className="rounded-card bg-white p-4 shadow-card">
            <div className="flex items-start gap-2.5">
              <IconBadge tone="warn">
                <ShoppingCart size={17} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13.5px] font-bold text-ink">集中采购</div>
                  <Pill tone="success">省 C$48</Pill>
                </div>
                <p className="mt-1 text-[11.5px] leading-[17px] text-ink-3">
                  三家店珍珠合计 24kg，统一向 Sysco 下单可省 C$48，还能少两次配送。
                </p>
                <Btn
                  variant="primary"
                  size="md"
                  className="mt-3 w-full"
                  onClick={() => requestConfirm(centralPo, '集中采购')}
                >
                  生成集中采购单
                </Btn>
              </div>
            </div>
          </div>

          <div className="rounded-card bg-white p-4 shadow-card">
            <div className="flex items-start gap-2.5">
              <IconBadge tone="info">
                <Users size={17} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13.5px] font-bold text-ink">人员跨店调配</div>
                  <Pill tone="info">本周 38h</Pill>
                </div>
                <p className="mt-1 text-[11.5px] leading-[17px] text-ink-3">
                  西茂店 Emily 本周 38h，可支援市中心店周六晚高峰 18:00–22:00，不会超出 40h。
                </p>
                <Btn
                  variant="soft"
                  size="md"
                  className="mt-3 w-full"
                  onClick={() =>
                    setToast('已通知 Emily：周六 18:00–22:00 支援市中心店 ✅')
                  }
                >
                  通知调配
                </Btn>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="店长日报" hint="AI 已提炼 2 件待你决策" />
        <div className="rounded-card bg-white px-3 shadow-card">
          <div className="divide-y divide-line/70">
            {REPORTS.map((r) => (
              <div key={r.manager} className="flex items-start gap-2.5 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[12px] font-bold text-brand-deep">
                  {r.manager.slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-bold text-ink">
                      {r.manager} · {r.store}
                    </span>
                    <Pill tone={r.tone}>{r.status}</Pill>
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">{r.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 rounded-card border border-brand/15 bg-gradient-to-br from-brand-soft to-[#FFF9F4] p-4">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
            <Sparkles size={15} className="text-brand-deep" />
            掌柜提炼 · 2 件待决策
          </div>
          <div className="mt-2.5 space-y-2">
            <div className="flex items-center gap-2.5 rounded-[12px] bg-white/85 px-3 py-2.5">
              <span className="min-w-0 flex-1 text-[11.5px] leading-[16px] text-ink">
                ① 市中心店周六顶班：批准 Kevin 顶 14:00–22:00
              </span>
              <button
                type="button"
                onClick={() => requestConfirm(approveCover, '店长日报')}
                className="press inline-flex h-11 shrink-0 items-center rounded-[12px] bg-brand-soft px-3 text-[12px] font-semibold text-brand-deep"
              >
                批准顶班
              </button>
            </div>
            <div className="flex items-center gap-2.5 rounded-[12px] bg-white/85 px-3 py-2.5">
              <span className="min-w-0 flex-1 text-[11.5px] leading-[16px] text-ink">
                ② 南门店明天珍珠减备 2kg，先清临期
              </span>
              <button
                type="button"
                onClick={() => setToast('已回复张薇：明天珍珠备 6kg，先清临期 ✅')}
                className="press inline-flex h-11 shrink-0 items-center rounded-[12px] bg-[#F1F0EC] px-3 text-[12px] font-semibold text-ink"
              >
                同意减备
              </button>
            </div>
          </div>
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        演示数据为 mock · 金额均为 CAD · 不接真实 POS / CRA / 支付
      </p>
    </div>
  );
}

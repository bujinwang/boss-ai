import { AlertTriangle, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, ProgressBar, SectionTitle, Pill, toneText } from '../../components/ui';
import { getStore, revenueTrend, weekly, type WeeklyStoreMetric } from '../../data/mock';
import { cad, pct } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { Tone } from '../../types';

const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function storeProfit(w: WeeklyStoreMetric): number {
  return w.revenue - w.cogs - w.labor - w.rent - w.marketing - w.other;
}

export function Insights() {
  const storeId = useAppStore((s) => s.storeId);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);

  const scoped = storeId === 'all' ? weekly : weekly.filter((w) => w.storeId === storeId);

  const revenue = sum(scoped.map((w) => w.revenue));
  const cogs = sum(scoped.map((w) => w.cogs));
  const labor = sum(scoped.map((w) => w.labor));
  const rent = sum(scoped.map((w) => w.rent));
  const marketing = sum(scoped.map((w) => w.marketing));
  const other = sum(scoped.map((w) => w.other));
  const profit = revenue - cogs - labor - rent - marketing - other;
  const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
  const lastProfit = sum(scoped.map((w) => w.lastWeekProfit));
  const delta = profit - lastProfit;
  const deltaPct = lastProfit > 0 ? (delta / lastProfit) * 100 : 0;

  const teaNow =
    revenue > 0 ? scoped.reduce((acc, w) => acc + w.teaCostShare * w.revenue, 0) / revenue : 0;
  const teaPrev =
    revenue > 0 ? scoped.reduce((acc, w) => acc + w.lastTeaCostShare * w.revenue, 0) / revenue : 0;

  const scopeLabel = storeId === 'all' ? '三家店合并' : (getStore(storeId)?.short ?? '本店');

  const totalWeeklyRevenue = sum(weekly.map((w) => w.revenue));
  const trendFactor = storeId === 'all' || totalWeeklyRevenue === 0 ? 1 : revenue / totalWeeklyRevenue;
  const trend = revenueTrend.map((v) => Math.round(v * trendFactor));
  if (storeId !== 'all' && trend.length > 0) {
    trend[trend.length - 1] += revenue - sum(trend);
  }
  const trendTotal = sum(trend);
  const trendMax = Math.max(...trend);
  const maxIdx = trend.indexOf(trendMax);

  const direction = delta >= 0 ? '多' : '少';
  const conclusion = `这周净赚 ${cad(profit)}，比上周${direction} ${Math.abs(deltaPct).toFixed(0)}%${
    delta < 0 ? '，钱主要少在茶叶' : '，成本守得不错'
  }。`;

  const costs: { label: string; amount: number; tone: Tone }[] = [
    { label: '食材 / 茶叶', amount: cogs, tone: 'danger' },
    { label: '人工', amount: labor, tone: 'info' },
    { label: '租金', amount: rent, tone: 'default' },
    { label: '营销', amount: marketing, tone: 'info' },
    { label: '其他', amount: other, tone: 'default' },
  ];

  const southStore = getStore('south');
  const showSouthAlert = storeId === 'all' || storeId === 'south';

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  return (
    <div className="pb-28">
      <PageHeader title="经营" subtitle="这周赚没赚？一句话说清" eyebrow="INSIGHTS" />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-white/65">本周净利 · {scopeLabel}</span>
              <span
                className={`num inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-[11px] font-bold ${
                  delta >= 0 ? 'bg-success/20 text-[#7BE0B0]' : 'bg-danger/20 text-[#FF9EA1]'
                }`}
              >
                {delta >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                {delta >= 0 ? '+' : '−'}
                {Math.abs(deltaPct).toFixed(0)}% 较上周
              </span>
            </div>
            <div className="num mt-1 text-[32px] font-bold leading-[38px] tracking-tight">
              {cad(profit)}
            </div>
            <p className="mt-1.5 text-[12.5px] leading-[19px] text-white/75">{conclusion}</p>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">营收</div>
                <div className="num mt-0.5 truncate text-[13.5px] font-bold">{cad(revenue, { decimals: false })}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">净利率</div>
                <div className="num mt-0.5 truncate text-[13.5px] font-bold">{pct(margin, 1)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">环比</div>
                <div
                  className={`num mt-0.5 truncate text-[13.5px] font-bold ${
                    delta >= 0 ? 'text-[#7BE0B0]' : 'text-[#FF9EA1]'
                  }`}
                >
                  {delta >= 0 ? '+' : '−'}
                  {cad(Math.abs(delta), { decimals: false })}
                </div>
              </div>
            </div>
          </div>
        </div>

        <Card className="mt-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-[13px] font-bold text-ink">近 7 天营收</div>
              <p className="mt-0.5 text-[10.5px] text-ink-3">
                峰值 {DAY_LABELS[maxIdx]} · {cad(trendMax)}
              </p>
            </div>
            <Pill tone="info">{scopeLabel}</Pill>
          </div>

          <div className="mt-4 flex h-28 items-end gap-1.5">
            {trend.map((v, i) => (
              <div
                key={i}
                className="flex h-full flex-1 flex-col justify-end"
                title={`${DAY_LABELS[i]} ${cad(v)}`}
              >
                <div
                  className={`w-full rounded-t-[5px] transition-all ${
                    i === maxIdx ? 'bg-brand' : 'bg-[#DEDBD4]'
                  }`}
                  style={{ height: `${trendMax > 0 ? Math.max(6, (v / trendMax) * 100) : 0}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1.5">
            {DAY_LABELS.map((label, i) => (
              <span
                key={label}
                className={`flex-1 text-center text-[9.5px] ${
                  i === maxIdx ? 'font-bold text-brand-deep' : 'text-ink-3'
                }`}
              >
                {label}
              </span>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
            <span className="text-[11px] text-ink-3">7 天合计</span>
            <span className="num text-[15px] font-bold text-ink">{cad(trendTotal)}</span>
          </div>
        </Card>

        <section className="mt-4">
          <SectionTitle title="成本结构" hint="每项花掉多少营收" />
          <Card>
            {costs.map((cost, i) => {
              const share = revenue > 0 ? (cost.amount / revenue) * 100 : 0;
              return (
                <div key={cost.label} className={i === 0 ? '' : 'mt-3'}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-ink">{cost.label}</span>
                    <span className="num shrink-0 text-[11.5px] text-ink-3">
                      {cad(cost.amount)} ·{' '}
                      <span className={`font-semibold ${toneText[cost.tone]}`}>{pct(share, 1)}</span>
                    </span>
                  </div>
                  <ProgressBar value={share} tone={cost.tone} className="mt-1.5" />
                </div>
              );
            })}

            <div className="mt-3 flex items-start gap-2 rounded-[12px] bg-[#FEF4E4] p-2.5">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#B97708]" />
              <p className="text-[11px] leading-[16px] text-[#8A5A00]">
                茶叶成本占比 <b>{pct(teaPrev, 1)} → {pct(teaNow, 1)}</b>，涨了{' '}
                {Math.max(0, teaNow - teaPrev).toFixed(1)} 个点。先核对茶农茶业本周报价。
              </p>
            </div>
          </Card>
        </section>

        {storeId === 'all' ? (
          <section className="mt-4">
            <SectionTitle title="分店对比" hint="营收 / 净利 / 损耗率" />
            <div className="overflow-hidden rounded-card bg-white shadow-card">
              <div className="grid grid-cols-[1.25fr_1fr_1fr_0.8fr] border-b border-line px-4 py-2 text-[10px] font-semibold text-ink-3">
                <span>门店</span>
                <span className="text-right">营收</span>
                <span className="text-right">净利</span>
                <span className="text-right">损耗率</span>
              </div>
              {weekly.map((w) => {
                const store = getStore(w.storeId);
                const bad = (store?.lossRate ?? 0) > 5;
                return (
                  <div
                    key={w.storeId}
                    className={`grid grid-cols-[1.25fr_1fr_1fr_0.8fr] items-center gap-1 px-4 py-2.5 ${
                      w.storeId === 'south' ? 'bg-[#FDECEC]' : ''
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1 text-[11.5px] font-semibold text-ink">
                      {w.storeId === 'south' ? (
                        <AlertTriangle size={11} className="shrink-0 text-danger" />
                      ) : null}
                      <span className="truncate">{store?.short ?? w.storeId}</span>
                    </span>
                    <span className="num text-right text-[10.5px] text-ink-3">
                      {cad(w.revenue)}
                    </span>
                    <span className="num text-right text-[10.5px] text-ink">
                      {cad(storeProfit(w))}
                    </span>
                    <span
                      className={`num text-right text-[10.5px] font-semibold ${
                        bad ? 'text-danger' : 'text-ink-3'
                      }`}
                    >
                      {pct(store?.lossRate ?? 0, 1)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="mt-4">
          <SectionTitle title="异常预警" hint="先处理这两件，别让小问题吃掉利润" />
          <Card>
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FDECEC] text-danger">
                <AlertTriangle size={14} strokeWidth={2.4} />
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold leading-[18px] text-ink">
                  茶叶成本占比 {pct(teaPrev, 0)} → {pct(teaNow, 0)}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
                  高于近 8 周均值，优先核对供应商是否调价。
                </p>
              </div>
            </div>

            {showSouthAlert && southStore ? (
              <div className="mt-3 flex items-start gap-2.5 border-t border-line/70 pt-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FEF4E4] text-[#B97708]">
                  <AlertTriangle size={14} strokeWidth={2.4} />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold leading-[18px] text-ink">
                    南门店损耗率 {pct(southStore.lossRate, 1)}
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
                    是另外两店的 2 倍，查报废记录与鲜果周转。
                  </p>
                </div>
              </div>
            ) : null}

            <Btn size="md" className="mt-3 w-full" onClick={() => ask('这周我赚了多少')}>
              <Sparkles size={15} />
              问掌柜
            </Btn>
          </Card>
        </section>

        <p className="px-1 pt-4 text-center text-[10px] leading-4 text-ink-3/80">
          数据来自 mock POS 与外卖平台 · 周报口径 · 金额均为 CAD
        </p>
      </div>
    </div>
  );
}

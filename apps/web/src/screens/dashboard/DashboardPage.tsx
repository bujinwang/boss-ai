import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Info,
  Mic,
  ShoppingBasket,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Dashboard } from '@bossai/shared';
import { useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import { api, errorMessage } from '../../lib/api';
import {
  addDays,
  formatCad,
  formatDate,
  formatDateFull,
  monthRange,
  pct,
  todayIso,
} from '../../lib/format';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Pill,
  SectionTitle,
  Segmented,
  Spinner,
  Stat,
  cls,
  type Column,
} from '../../components/ui';

type RangeMode = 'thisMonth' | 'lastMonth' | 'last7';
type ScopeMode = 'store' | 'all';
type StoreRow = Dashboard['stores'][number];
type Alert = Dashboard['alerts'][number];

const RANGE_OPTIONS: { value: RangeMode; label: string }[] = [
  { value: 'thisMonth', label: '本月' },
  { value: 'lastMonth', label: '上月' },
  { value: 'last7', label: '近 7 天' },
];

const SCOPE_OPTIONS: { value: ScopeMode; label: string }[] = [
  { value: 'store', label: '当前门店' },
  { value: 'all', label: '全部门店' },
];

const ALERT_LINKS: Record<string, string> = {
  low_stock: '/procurement',
  reconciliation_unexplained: '/cash',
  pending_swap: '/schedule',
  tax_reminder: '/payroll',
  labor_missing: '/payroll',
};

function rangeFor(mode: RangeMode): { from: string; to: string } {
  const today = todayIso();
  if (mode === 'thisMonth') return monthRange(today);
  if (mode === 'lastMonth') {
    const current = monthRange(today);
    return monthRange(addDays(current.from, -1));
  }
  return { from: addDays(today, -6), to: today };
}

function findWeakest(stores: StoreRow[]): StoreRow | null {
  if (stores.length === 0) return null;
  if (!stores.some((store) => store.revenueCents > 0)) return null;
  return stores.reduce((weakest, store) =>
    store.marginPct < weakest.marginPct ? store : weakest,
  );
}

function AlertRow({ alert }: { alert: Alert }) {
  const link = ALERT_LINKS[alert.code];
  const isDanger = alert.severity === 'danger';
  const isWarning = alert.severity === 'warning';
  const tone = isDanger ? 'danger' : isWarning ? 'warn' : 'info';
  const toneClass = isDanger
    ? 'border-[#F5C6C7] bg-[#FDECEC]'
    : isWarning
      ? 'border-[#F8DFB6] bg-[#FEF4E4]'
      : 'border-line bg-[#FBFAF8]';
  const iconClass = isDanger ? 'text-danger' : isWarning ? 'text-[#B97708]' : 'text-brand-deep';
  const Icon = isDanger ? AlertOctagon : isWarning ? AlertTriangle : Info;
  const label = isDanger ? '紧急' : isWarning ? '提醒' : '信息';

  const body = (
    <>
      <Icon size={17} className={cls('mt-0.5 shrink-0', iconClass)} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-semibold text-ink">{alert.title}</span>
          <Pill tone={tone}>{label}</Pill>
        </div>
        <p className="mt-0.5 text-[11.5px] leading-5 text-ink-3">{alert.detail}</p>
      </div>
    </>
  );

  const base = cls('flex items-start gap-2.5 rounded-[12px] border px-3 py-2.5', toneClass);
  if (!link) return <div className={base}>{body}</div>;
  return (
    <Link to={link} className={cls(base, 'press hover:brightness-[0.98]')}>
      {body}
      <ChevronRight size={15} className="mt-0.5 shrink-0 text-ink-3" />
    </Link>
  );
}

function AlertsCard({ alerts, scopeAll }: { alerts: Alert[]; scopeAll: boolean }) {
  return (
    <Card className="flex h-full flex-col">
      <SectionTitle
        title="需要处理"
        hint={
          alerts.length === 0
            ? '本期无异常'
            : scopeAll
              ? `共 ${alerts.length} 项 · 操作前请切换到对应门店`
              : `共 ${alerts.length} 项`
        }
      />
      {alerts.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-[12px] border border-dashed border-line px-4 py-8 text-center text-[12.5px] text-ink-3">
          本期没有需要处理的提醒。
        </div>
      ) : (
        <div className="space-y-2">
          {alerts.map((alert, index) => (
            <AlertRow key={`${alert.code}-${index}`} alert={alert} />
          ))}
        </div>
      )}
    </Card>
  );
}

function RevenueChart({
  days,
  from,
  to,
}: {
  days: Dashboard['revenueByDay'];
  from: string;
  to: string;
}) {
  const navigate = useNavigate();
  const max = days.reduce((value, day) => Math.max(value, day.cents), 0);

  return (
    <Card className="flex h-full flex-col">
      <SectionTitle
        title="每日营业额"
        hint={`${formatDate(from)} – ${formatDate(to)}`}
        action={
          max > 0 ? (
            <span className="num text-[11px] font-semibold text-ink-3">峰值 {formatCad(max)}</span>
          ) : undefined
        }
      />
      {max <= 0 ? (
        <div className="flex flex-1 flex-col justify-center">
          <EmptyState
            icon={<TrendingUp size={18} />}
            title="本期暂无销售数据"
            hint="导入收银流水后，这里会显示每日营业额。"
            action={
              <Button variant="ghost" size="sm" onClick={() => navigate('/cash')}>
                去对账导入
              </Button>
            }
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-end">
          <div
            className="flex h-40 items-end gap-[2px]"
            role="img"
            aria-label="每日营业额柱状图"
          >
            {days.map((day) => {
              const height = day.cents > 0 ? Math.max(3, Math.round((day.cents / max) * 100)) : 0;
              return (
                <div
                  key={day.date}
                  className="flex h-full min-w-0 flex-1 items-end"
                  title={`${formatDateFull(day.date)} ${formatCad(day.cents)}`}
                >
                  <div
                    className="w-full rounded-t-[3px] bg-brand"
                    style={{ height: `${height}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[10.5px] text-ink-3">
            <span>{formatDate(days[0]?.date ?? from)}</span>
            <span>{formatDate(days[days.length - 1]?.date ?? to)}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const session = useSession();
  const membership = useActiveMembership(session);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const openAssistant = useAppStore((s) => s.openAssistant);

  const [rangeMode, setRangeMode] = useState<RangeMode>('thisMonth');
  const [scope, setScope] = useState<ScopeMode>('store');

  const { from, to } = rangeFor(rangeMode);
  const storeCount = membership?.stores.length ?? 0;
  const canViewAll = membership?.role === 'owner' && storeCount > 1;
  const effectiveScope: ScopeMode = canViewAll ? scope : 'store';
  const organizationId = membership?.organizationId ?? 'none';

  const dashboardQuery = useQuery({
    queryKey: ['dashboard', activeStoreId, from, to],
    queryFn: () => api<Dashboard>(`/stores/${activeStoreId}/dashboard?from=${from}&to=${to}`),
    enabled: Boolean(activeStoreId) && effectiveScope === 'store',
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', organizationId, from, to],
    queryFn: () => api<Dashboard>(`/organizations/overview?from=${from}&to=${to}`),
    enabled: canViewAll && effectiveScope === 'all',
  });

  const query = effectiveScope === 'all' ? overviewQuery : dashboardQuery;
  const data = query.data;

  const activeStore =
    membership?.stores.find((store) => store.id === activeStoreId) ??
    membership?.stores[0] ??
    null;
  const scopeLabel = effectiveScope === 'all' ? '全部门店' : (activeStore?.shortName ?? '当前门店');

  const header = (
    <PageHeader
      eyebrow="经营看板"
      title="总览"
      subtitle={`${scopeLabel} · ${formatDate(from)} – ${formatDate(to)}`}
    />
  );

  const controls = (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Segmented
        options={RANGE_OPTIONS}
        value={rangeMode}
        onChange={setRangeMode}
        className="w-full sm:w-[300px]"
      />
      {canViewAll ? (
        <Segmented
          options={SCOPE_OPTIONS}
          value={effectiveScope}
          onChange={setScope}
          className="w-full sm:w-[220px]"
        />
      ) : null}
      <span className="ml-auto hidden text-[11px] text-ink-3 sm:block">
        {formatDate(from)} – {formatDate(to)}
      </span>
    </div>
  );

  if (effectiveScope === 'store' && !activeStoreId) {
    return (
      <>
        {header}
        {controls}
        <EmptyState
          icon={<CalendarDays size={18} />}
          title="尚未选择门店"
          hint="选择一个门店后即可查看经营总览。"
          action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/stores')}>
              前往门店管理
            </Button>
          }
        />
      </>
    );
  }

  let content;
  if (query.isLoading) {
    content = <Spinner label="正在加载经营数据…" />;
  } else if (query.isError) {
    content = (
      <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
    );
  } else if (!data) {
    content = (
      <EmptyState
        icon={<TrendingUp size={18} />}
        title="暂无可展示的数据"
        hint="请稍后重试，或先录入销售与支出记录。"
        action={
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
            重新加载
          </Button>
        }
      />
    );
  } else {
    const laborMissing = data.alerts.some((alert) => alert.code === 'labor_missing');
    const marginValue = data.revenueCents > 0 ? pct(data.marginPct) : '—';
    const marginHint = data.revenueCents > 0 ? '净利 ÷ 营业额' : '本期没有营业额';
    const marginTone =
      data.revenueCents <= 0 ? 'default' : data.marginPct >= 0 ? 'success' : 'danger';
    const comparisonStores = data.stores.slice().sort((a, b) => b.revenueCents - a.revenueCents);
    const weakest = findWeakest(data.stores);

    const columns: Column<StoreRow>[] = [
      {
        key: 'name',
        header: '门店',
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{row.name}</span>
            {weakest?.storeId === row.storeId ? <Pill tone="warn">利润率最低</Pill> : null}
          </div>
        ),
      },
      {
        key: 'revenue',
        header: '营业额',
        align: 'right',
        render: (row) => <span className="num">{formatCad(row.revenueCents)}</span>,
      },
      {
        key: 'net',
        header: '净利',
        align: 'right',
        render: (row) => (
          <span className={cls('num', row.netCents < 0 && 'text-danger')}>
            {formatCad(row.netCents)}
          </span>
        ),
      },
      {
        key: 'margin',
        header: '利润率',
        align: 'right',
        render: (row) => (
          <span className="num">{row.revenueCents > 0 ? pct(row.marginPct) : '—'}</span>
        ),
      },
    ];

    const quickActions = [
      {
        key: 'assistant',
        label: '问掌柜',
        hint: '语音或文字',
        icon: Mic,
        onClick: openAssistant,
      },
      {
        key: 'schedule',
        label: '排班',
        hint: '本周班次',
        icon: CalendarDays,
        onClick: () => navigate('/schedule'),
      },
      {
        key: 'procurement',
        label: '进货',
        hint: '库存与采购',
        icon: ShoppingBasket,
        onClick: () => navigate('/procurement'),
      },
      {
        key: 'cash',
        label: '对账',
        hint: '收银与关账',
        icon: Wallet,
        onClick: () => navigate('/cash'),
      },
    ];

    content = (
      <div className="space-y-4">
        <Card className="bg-gradient-to-br from-[#FFF4ED] via-white to-white">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-ink-3">营业额 · {scopeLabel}</div>
              <div className="num mt-1 text-[32px] font-bold leading-10 tracking-tight text-ink sm:text-[36px]">
                {formatCad(data.revenueCents)}
              </div>
              <div className="mt-1 text-[11.5px] text-ink-3">
                {formatDate(from)} – {formatDate(to)} · 销售毛收入
              </div>
            </div>
            <Pill tone={data.netCents >= 0 ? 'success' : 'danger'}>
              {data.netCents >= 0 ? '盈利' : '亏损'} {formatCad(data.netCents)}
            </Pill>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="净利润"
              value={formatCad(data.netCents)}
              tone={data.netCents >= 0 ? 'success' : 'danger'}
              hint={laborMissing ? '未扣除人工成本' : '营业额 − 支出 − 人工'}
            />
            <Stat
              label="利润率"
              value={marginValue}
              tone={marginTone}
              hint={marginHint}
            />
            <Stat
              label="人工成本"
              value={laborMissing ? '未录入' : formatCad(data.laborCents)}
              tone={laborMissing ? 'warn' : 'default'}
              hint={laborMissing ? '本期工资数据缺失' : '来自工资单'}
            />
            <Stat label="经营支出" value={formatCad(data.expensesCents)} hint="房租、食材、包装等" />
          </div>
        </Card>

        {laborMissing ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[12px] border border-[#F8DFB6] bg-[#FEF4E4] px-3.5 py-2.5 text-[12px] leading-5 text-[#B97708]">
            <AlertTriangle size={15} className="shrink-0" />
            <span>本期没有工资记录，人工成本按 0 计算，净利尚未扣除人工。</span>
            <Link to="/payroll" className="font-semibold underline">
              去录入工资
            </Link>
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <RevenueChart days={data.revenueByDay} from={from} to={to} />
          <AlertsCard alerts={data.alerts} scopeAll={effectiveScope === 'all'} />
        </div>

        {effectiveScope === 'all' && comparisonStores.length > 0 ? (
          <Card>
            <SectionTitle title="门店对比" hint="按营业额从高到低排列" />
            <DataTable
              columns={columns}
              rows={comparisonStores}
              rowKey={(row) => row.storeId}
            />
            {weakest ? (
              <p className="mt-3 text-[11.5px] leading-5 text-ink-3">
                利润率最低的是{' '}
                <span className="font-semibold text-ink">{weakest.name}</span>（
                {pct(weakest.marginPct)}），建议先查看该门店的排班与采购成本。
              </p>
            ) : null}
          </Card>
        ) : null}

        <Card>
          <SectionTitle title="快捷操作" hint="常用工作入口" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {quickActions.map(({ key, label, hint, icon: Icon, onClick }) => (
              <button
                key={key}
                type="button"
                onClick={onClick}
                className="press flex min-h-[88px] flex-col items-start gap-2 rounded-[13px] border border-line bg-white p-3 text-left hover:bg-[#FBFAF8]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-brand-soft text-brand-deep">
                  <Icon size={17} />
                </span>
                <span className="text-[13px] font-semibold text-ink">{label}</span>
                <span className="-mt-1 text-[10.5px] text-ink-3">{hint}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <>
      {header}
      {controls}
      {content}
    </>
  );
}

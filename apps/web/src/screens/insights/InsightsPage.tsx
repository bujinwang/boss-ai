import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Dashboard } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import {
  addDays,
  formatCad,
  formatDate,
  monthRange,
  pct,
  todayIso,
} from '../../lib/format';
import { useAppStore, useActiveMembership } from '../../store/appStore';
import { useSession } from '../../auth/session';
import {
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Pill,
  SectionTitle,
  Segmented,
  Spinner,
  Stat,
  type Column,
  type Tone,
} from '../../components/ui';

type RangePreset = 'thisMonth' | 'lastMonth' | 'last7' | 'custom';
type Scope = 'store' | 'all';

const PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'thisMonth', label: '本月' },
  { value: 'lastMonth', label: '上月' },
  { value: 'last7', label: '近 7 天' },
  { value: 'custom', label: '自定义' },
];

function previousMonthRange(): { from: string; to: string } {
  const [year, month] = todayIso().split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 2, 1));
  const last = new Date(Date.UTC(year, month - 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

function last7DaysRange(): { from: string; to: string } {
  const today = todayIso();
  return { from: addDays(today, -6), to: today };
}

function alertHref(code: string): string | null {
  switch (code) {
    case 'low_stock':
      return '/procurement';
    case 'reconciliation_unexplained':
      return '/cash';
    case 'pending_swap':
      return '/schedule';
    case 'tax_reminder':
      return '/payroll';
    case 'labor_missing':
      return '/payroll';
    default:
      return null;
  }
}

function alertTone(severity: Dashboard['alerts'][number]['severity']): Tone {
  if (severity === 'danger') return 'danger';
  if (severity === 'warning') return 'warn';
  return 'info';
}

function alertLabel(severity: Dashboard['alerts'][number]['severity']): string {
  if (severity === 'danger') return '需处理';
  if (severity === 'warning') return '提醒';
  return '信息';
}

function DailyRevenueChart({ data }: { data: Dashboard['revenueByDay'] }) {
  const max = Math.max(1, ...data.map((day) => day.cents));
  const total = data.reduce((sum, day) => sum + day.cents, 0);
  if (data.every((day) => day.cents === 0)) {
    return (
      <EmptyState
        icon={<TrendingUp size={20} />}
        title="所选区间没有收入记录"
        hint="导入销售或连接 Square 后，这里会显示每日收入。"
        action={
          <Link
            to="/cash"
            className="press inline-flex h-9 items-center rounded-[10px] bg-brand-soft px-3 text-[12.5px] font-semibold text-brand-deep"
          >
            去录入销售
          </Link>
        }
      />
    );
  }
  return (
    <div>
      <div role="img" aria-label={`每日收入图，共 ${data.length} 天，合计 ${formatCad(total)}`}>
        <div className="flex h-40 items-end gap-1">
          {data.map((day) => {
            const active = day.cents > 0;
            return (
              <div
                key={day.date}
                className="flex h-full min-w-0 flex-1 items-end"
                title={`${formatDate(day.date)}：${formatCad(day.cents)}`}
              >
                <div
                  className={`w-full rounded-t-[3px] ${
                    active ? 'bg-brand' : 'bg-[#E5E2DA]'
                  }`}
                  style={{
                    height: active
                      ? `${Math.max(3, (day.cents / max) * 100)}%`
                      : '2px',
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-[10.5px] text-ink-3">
          <span>{formatDate(data[0]?.date ?? '')}</span>
          <span>合计 {formatCad(total)}</span>
          <span>{formatDate(data[data.length - 1]?.date ?? '')}</span>
        </div>
      </div>
    </div>
  );
}

export function InsightsPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const session = useSession();
  const membership = useActiveMembership(session);

  const [from, setFrom] = useState(() => monthRange().from);
  const [to, setTo] = useState(() => monthRange().to);
  const [preset, setPreset] = useState<RangePreset>('thisMonth');
  const [scope, setScope] = useState<Scope>('store');

  const rangeValid = from <= to;
  const isOwner = membership?.role === 'owner';
  const multiStore = isOwner && (membership?.stores.length ?? 0) > 1;
  const effectiveScope: Scope = multiStore ? scope : 'store';

  const queryKey = ['insights-dashboard', effectiveScope, storeId, from, to] as const;
  const dashboardQuery = useQuery({
    queryKey,
    queryFn: () => {
      if (effectiveScope === 'all') {
        return api<Dashboard>(`/organizations/overview?from=${from}&to=${to}`);
      }
      return api<Dashboard>(`/stores/${storeId}/dashboard?from=${from}&to=${to}`);
    },
    enabled: rangeValid && (effectiveScope === 'all' || Boolean(storeId)),
  });

  function applyPreset(next: RangePreset) {
    setPreset(next);
    if (next === 'thisMonth') {
      const range = monthRange();
      setFrom(range.from);
      setTo(range.to);
    } else if (next === 'lastMonth') {
      const range = previousMonthRange();
      setFrom(range.from);
      setTo(range.to);
    } else if (next === 'last7') {
      const range = last7DaysRange();
      setFrom(range.from);
      setTo(range.to);
    }
  }

  const dashboard = dashboardQuery.data;
  const laborMissing = dashboard?.alerts.some((alert) => alert.code === 'labor_missing') ?? false;

  const storeColumns: Column<Dashboard['stores'][number]>[] = [
    {
      key: 'name',
      header: '门店',
      render: (row) => <span className="font-semibold text-ink">{row.name}</span>,
    },
    {
      key: 'revenue',
      header: '收入',
      align: 'right',
      render: (row) => formatCad(row.revenueCents),
    },
    {
      key: 'net',
      header: '净利',
      align: 'right',
      render: (row) => (
        <span className={row.netCents < 0 ? 'font-semibold text-danger' : ''}>
          {formatCad(row.netCents)}
        </span>
      ),
    },
    {
      key: 'margin',
      header: '利润率',
      align: 'right',
      render: (row) => pct(row.marginPct),
    },
  ];

  const comparison = dashboard?.stores ?? [];
  const weakest =
    comparison.length > 1
      ? comparison.reduce((min, row) => (row.netCents < min.netCents ? row : min))
      : null;

  return (
    <div className="pb-6">
      <PageHeader
        title="经营分析"
        subtitle={
          membership
            ? `${membership.organizationName} · 收入、支出、人工与净利`
            : '收入、支出、人工与净利'
        }
      />

      <Card className="mb-4">
        <Segmented<RangePreset> options={PRESETS} value={preset} onChange={applyPreset} />
        {multiStore ? (
          <div className="mt-3">
            <Segmented<Scope>
              options={[
                { value: 'store', label: '当前门店' },
                { value: 'all', label: '全部门店' },
              ]}
              value={effectiveScope}
              onChange={setScope}
            />
          </div>
        ) : null}
        {preset === 'custom' ? (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="开始日期">
              <Input
                type="date"
                value={from}
                max={to}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>
            <Field label="结束日期">
              <Input
                type="date"
                value={to}
                min={from}
                onChange={(event) => setTo(event.target.value)}
              />
            </Field>
          </div>
        ) : null}
        <p className="mt-3 text-[11px] text-ink-3">
          统计区间 {formatDate(from)} – {formatDate(to)}
          {effectiveScope === 'all' ? ' · 全部门店' : ''}
        </p>
      </Card>

      {!rangeValid ? (
        <ErrorState message="开始日期不能晚于结束日期" />
      ) : dashboardQuery.isLoading ? (
        <Spinner />
      ) : dashboardQuery.isError ? (
        <ErrorState
          message={errorMessage(dashboardQuery.error)}
          onRetry={() => void dashboardQuery.refetch()}
        />
      ) : !dashboard ? (
        <EmptyState
          icon={<TrendingUp size={20} />}
          title="暂时拿不到经营数据"
          hint="请稍后重试，或确认已选择门店。"
        />
      ) : (
        <div className="space-y-4">
          {laborMissing ? (
            <div className="flex items-start gap-2 rounded-card border border-[#F7D9A8] bg-[#FEF4E4] px-3.5 py-3 text-[12px] leading-5 text-[#8A5A00]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold">工资数据缺失。</span>{' '}
                本期没有工资单记录，人工成本按 0 计算，净利与利润率会因此偏高。请先到工资页生成本期工资单。
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="收入" value={formatCad(dashboard.revenueCents)} />
            <Stat label="支出" value={formatCad(dashboard.expensesCents)} tone="warn" />
            <Stat
              label="人工"
              value={formatCad(dashboard.laborCents)}
              tone={laborMissing ? 'warn' : 'default'}
              hint={laborMissing ? '工资单缺失，按 0 计' : undefined}
            />
            <Stat
              label="净利"
              value={formatCad(dashboard.netCents)}
              tone={dashboard.netCents < 0 ? 'danger' : 'success'}
            />
            <Stat
              label="利润率"
              value={pct(dashboard.marginPct)}
              tone={dashboard.marginPct < 0 ? 'danger' : 'success'}
            />
          </div>

          <Card>
            <SectionTitle
              title="每日收入"
              hint="毛收入，按销售日期汇总"
              action={
                <Pill tone="info">
                  {effectiveScope === 'all' ? '全部门店' : '当前门店'}
                </Pill>
              }
            />
            <DailyRevenueChart data={dashboard.revenueByDay} />
          </Card>

          {comparison.length > 0 ? (
            <Card>
              <SectionTitle
                title="门店对比"
                hint={
                  weakest
                    ? `净利最低：${weakest.name}（${formatCad(weakest.netCents)}）`
                    : '各门店收入与净利'
                }
                action={
                  weakest ? <Pill tone="warn">净利最低</Pill> : undefined
                }
              />
              <DataTable
                columns={storeColumns}
                rows={comparison}
                rowKey={(row) => row.storeId}
              />
              {weakest && weakest.netCents < 0 ? (
                <p className="mt-2 text-[11px] leading-5 text-danger">
                  {weakest.name} 本期净利为负（{formatCad(weakest.netCents)}），建议优先检查
                  支出和人工排班。
                </p>
              ) : null}
            </Card>
          ) : null}

          <Card>
            <SectionTitle
              title="提醒"
              hint={`${dashboard.alerts.length} 条`}
              action={
                dashboard.alerts.length > 0 ? (
                  <Pill tone={dashboard.alerts.some((a) => a.severity === 'danger') ? 'danger' : 'warn'}>
                    待处理
                  </Pill>
                ) : undefined
              }
            />
            {dashboard.alerts.length === 0 ? (
              <div className="py-4 text-center text-small text-ink-3">当前没有提醒。</div>
            ) : (
              <ul className="space-y-2">
                {dashboard.alerts.map((alert, index) => {
                  const href = alertHref(alert.code);
                  const Icon = alert.severity === 'info' ? Info : AlertTriangle;
                  return (
                    <li
                      key={`${alert.code}-${index}`}
                      className="rounded-[12px] border border-line/70 bg-white p-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <Icon
                          size={16}
                          className={
                            alert.severity === 'danger'
                              ? 'mt-0.5 shrink-0 text-danger'
                              : alert.severity === 'warning'
                                ? 'mt-0.5 shrink-0 text-[#B97708]'
                                : 'mt-0.5 shrink-0 text-brand-deep'
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-ink">
                              {alert.title}
                            </span>
                            <Pill tone={alertTone(alert.severity)}>
                              {alertLabel(alert.severity)}
                            </Pill>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-5 text-ink-3">
                            {alert.detail}
                          </p>
                          {href ? (
                            <Link
                              to={href}
                              className="mt-1 inline-flex text-[11.5px] font-semibold text-brand-deep"
                            >
                              去处理 →
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {dashboard.revenueCents === 0 ? (
            <Card>
              <p className="text-[12px] leading-5 text-ink-3">
                所选区间收入为 C$0.00。如果已经营业，请先在收银对账页导入销售或连接 Square，
                指标会按真实数据重新计算。
              </p>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}

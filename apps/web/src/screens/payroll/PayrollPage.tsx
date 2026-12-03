import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Landmark, Plus, ReceiptText } from 'lucide-react';
import type { PayrollRun } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import {
  formatCad,
  formatDate,
  formatDateFull,
  formatDateTime,
  formatHours,
  todayIso,
} from '../../lib/format';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pill,
  SectionTitle,
  Segmented,
  Select,
  Spinner,
  Stat,
} from '../../components/ui';

type PayrollLine = PayrollRun['lines'][number];
type PayrollStatus = PayrollRun['status'];

interface Remittance {
  type: string;
  dueDate: string;
  amountCents: number;
  status: string;
}

interface TaxSummary {
  remittances: Remittance[];
  gst: { amountCents: number; dueDate: string } | null;
}

const STATUS_LABEL: Record<PayrollStatus, string> = {
  draft: '草稿',
  approved: '已审批',
  paid: '已支付',
};

const STATUS_TONE: Record<PayrollStatus, 'warn' | 'success' | 'info'> = {
  draft: 'warn',
  approved: 'success',
  paid: 'info',
};

const REMITTANCE_LABELS: Record<string, string> = {
  cpp: 'CPP 养老金',
  ei: 'EI 失业保险',
  federal_tax: '联邦所得税',
  provincial_tax: '阿省省税',
  gst: 'GST/HST',
};

const TAX_TYPE_OPTIONS = [
  // Payroll-derived CPP/EI/tax remittances are generated automatically; manual
  // reminders are only needed for GST/HST.
  { value: 'gst', label: 'GST/HST' },
];

const TAX_STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  approved: '工资单已审批',
  paid: '已支付',
  done: '已完成',
};

function remittanceLabel(type: string): string {
  return REMITTANCE_LABELS[type] ?? type;
}

function taxStatusPill(status: string) {
  const normalized = status.toLowerCase();
  const label = TAX_STATUS_LABEL[normalized] ?? status;
  if (normalized === 'pending') return <Pill tone="warn">{label}</Pill>;
  if (normalized === 'approved' || normalized === 'paid' || normalized === 'done') {
    return <Pill tone="success">{label}</Pill>;
  }
  return <Pill tone="default">{label}</Pill>;
}

function endOfMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

function remittanceDueFor(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-15`;
}

export function PayrollPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();
  const session = useSession();
  const membership = useActiveMembership(session);
  const isOwner = membership?.role === 'owner';

  const currentMonth = todayIso().slice(0, 7);
  const currentYear = Number(todayIso().slice(0, 4));

  const [tab, setTab] = useState<'runs' | 'tax'>('runs');
  const [createMonth, setCreateMonth] = useState(currentMonth);
  const [periodStart, setPeriodStart] = useState(`${currentMonth}-01`);
  const [periodEnd, setPeriodEnd] = useState(endOfMonth(currentMonth));
  const [year, setYear] = useState(String(currentYear));
  const [payPeriods, setPayPeriods] = useState('26');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [taxMonth, setTaxMonth] = useState(currentMonth);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderType, setReminderType] = useState('gst');
  const [reminderDueDate, setReminderDueDate] = useState(remittanceDueFor(currentMonth));
  const [reminderAmount, setReminderAmount] = useState('');
  const [confirmReminder, setConfirmReminder] = useState(false);

  const yearNumber = Number(year);
  const taxYearNumber = Number(taxMonth.slice(0, 4));
  const taxMonthNumber = Number(taxMonth.slice(5, 7));
  const taxMonthValid =
    /^\d{4}-(0[1-9]|1[0-2])$/.test(taxMonth) && taxYearNumber >= 2020 && taxYearNumber <= 2100;
  const reminderAmountNumber = Number(reminderAmount);

  useEffect(() => {
    setSelectedRunId(null);
    setConfirmApprove(false);
  }, [storeId]);

  const yearOptions = useMemo(() => {
    const options: number[] = [];
    for (let candidate = currentYear + 1; candidate >= 2020; candidate -= 1) {
      options.push(candidate);
    }
    return options;
  }, [currentYear]);

  const runsQuery = useQuery({
    queryKey: ['payroll-runs', storeId, yearNumber],
    queryFn: () =>
      api<{ payrollRuns: PayrollRun[] }>(`/stores/${storeId}/payroll/runs?year=${yearNumber}`),
    enabled: Boolean(storeId) && Number.isInteger(yearNumber),
  });

  const detailQuery = useQuery({
    queryKey: ['payroll-run', storeId, selectedRunId],
    queryFn: () => api<{ payrollRun: PayrollRun }>(`/payroll/runs/${selectedRunId}`),
    enabled: Boolean(storeId) && Boolean(selectedRunId),
  });

  const taxQuery = useQuery({
    queryKey: ['tax-summary', storeId, taxYearNumber, taxMonthNumber],
    queryFn: () =>
      api<TaxSummary>(
        `/stores/${storeId}/tax/summary?year=${taxYearNumber}&month=${taxMonthNumber}`,
      ),
    enabled: Boolean(storeId) && tab === 'tax' && taxMonthValid,
  });

  const createValidation = useMemo(() => {
    if (!periodStart || !periodEnd) return '请选择完整的工资周期';
    if (periodStart > periodEnd) return '开始日期不能晚于结束日期';
    const periods = Number(payPeriods);
    if (!Number.isInteger(periods) || periods < 1 || periods > 52) {
      return '每年发薪次数需在 1–52 之间';
    }
    if (!Number.isInteger(yearNumber) || yearNumber < 2020 || yearNumber > 2100) {
      return '税务年度需在 2020–2100 之间';
    }
    return null;
  }, [periodStart, periodEnd, payPeriods, yearNumber]);

  const reminderValidation = (() => {
    if (!reminderType) return '请选择税种';
    if (!reminderDueDate) return '请选择截止日期';
    if (!reminderAmount.trim()) return '请输入金额';
    if (!Number.isFinite(reminderAmountNumber) || reminderAmountNumber < 0) {
      return '金额需为不小于 0 的数字';
    }
    if (reminderAmountNumber > 10_000_000) return '金额超出允许范围';
    return null;
  })();

  const createMutation = useMutation({
    mutationFn: () =>
      api<{ payrollRun: PayrollRun }>(`/stores/${storeId}/payroll/runs`, {
        method: 'POST',
        body: {
          periodStart,
          periodEnd,
          taxYear: yearNumber,
          payPeriodsPerYear: Number(payPeriods),
        },
      }),
    onSuccess: (data) => {
      setConfirmCreate(false);
      setSelectedRunId(data.payrollRun.id);
      showToast('工资单已生成，请核对明细后再审批', 'success');
      void queryClient.invalidateQueries();
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const approveMutation = useMutation({
    mutationFn: (runId: string) =>
      api<{ payrollRun: PayrollRun }>(`/payroll/runs/${runId}/approve`, { method: 'POST' }),
    onSuccess: (data) => {
      setConfirmApprove(false);
      queryClient.setQueryData(['payroll-run', storeId, data.payrollRun.id], data);
      showToast('工资单已审批', 'success');
      void queryClient.invalidateQueries();
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const reminderMutation = useMutation({
    mutationFn: () =>
      api<{ reminder: { id: string } }>(`/stores/${storeId}/tax/reminders`, {
        method: 'POST',
        body: {
          type: reminderType,
          dueDate: reminderDueDate,
          amountCents: Math.round(reminderAmountNumber * 100),
        },
      }),
    onSuccess: () => {
      setConfirmReminder(false);
      setReminderOpen(false);
      setReminderAmount('');
      showToast('税务提醒已创建', 'success');
      void queryClient.invalidateQueries({ queryKey: ['tax-summary', storeId] });
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const handleMonthChange = (value: string) => {
    setCreateMonth(value);
    if (!value) return;
    setPeriodStart(`${value}-01`);
    setPeriodEnd(endOfMonth(value));
    setYear(value.slice(0, 4));
  };

  const openReminder = () => {
    setReminderType('gst');
    setReminderDueDate(remittanceDueFor(taxMonth));
    setReminderAmount('');
    setReminderOpen(true);
  };

  if (!storeId) {
    return (
      <div>
        <PageHeader title="工资与税务" subtitle="生成工资单、核对代扣估算，并跟踪申报提醒。" />
        <EmptyState
          icon={<ReceiptText size={20} />}
          title="未选择门店"
          hint="请先在顶部切换门店，再查看工资与税务。"
        />
      </div>
    );
  }

  const runs = runsQuery.data?.payrollRuns ?? [];
  const listedRun = runs.find((item) => item.id === selectedRunId) ?? null;
  const activeRun = detailQuery.data?.payrollRun ?? listedRun;
  const remittanceRows = (taxQuery.data?.remittances ?? []).map((item, index) => ({
    ...item,
    key: `${item.type}-${item.dueDate}-${index}`,
  }));

  return (
    <div>
      <PageHeader
        title="工资与税务"
        subtitle="按周期生成工资单、核对 CRA 代扣估算，并跟踪申报与 GST 提醒。"
      />

      <div className="mb-4 flex items-start gap-2.5 rounded-[13px] border border-[#F3D9A4] bg-[#FEF4E4] p-3.5 text-[12.5px] leading-5 text-[#7A4E00]">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        <div>
          <span className="font-semibold">CRA 估算，不是正式申报。</span>{' '}
          工资代扣按已配置税率估算，用于经营预算与核对；正式申报与汇款请以 CRA PDOC
          或会计师复核结果为准。
        </div>
      </div>

      <Segmented
        options={[
          { value: 'runs', label: '工资单' },
          { value: 'tax', label: '税务申报' },
        ]}
        value={tab}
        onChange={setTab}
        className="mb-4 w-full max-w-xs"
      />

      {tab === 'runs' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Card>
              <SectionTitle
                title="新建工资单"
                hint="汇总周期内工时或已发布班次，生成后可核对再审批。"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="工资月份" hint="自动填开始/结束">
                  <Input
                    type="month"
                    value={createMonth}
                    onChange={(event) => handleMonthChange(event.target.value)}
                  />
                </Field>
                <Field label="税务年度">
                  <Select
                    value={year}
                    onChange={(event) => {
                      setYear(event.target.value);
                      setSelectedRunId(null);
                    }}
                  >
                    {yearOptions.map((option) => (
                      <option key={option} value={String(option)}>
                        {option} 年
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="开始日期">
                  <Input
                    type="date"
                    value={periodStart}
                    onChange={(event) => setPeriodStart(event.target.value)}
                  />
                </Field>
                <Field label="结束日期">
                  <Input
                    type="date"
                    value={periodEnd}
                    onChange={(event) => setPeriodEnd(event.target.value)}
                  />
                </Field>
                <Field label="每年发薪次数" hint="默认双周 26 期" className="sm:col-span-2">
                  <Select
                    value={payPeriods}
                    onChange={(event) => setPayPeriods(event.target.value)}
                  >
                    <option value="52">52（每周）</option>
                    <option value="26">26（双周）</option>
                    <option value="24">24（半月）</option>
                    <option value="12">12（每月）</option>
                  </Select>
                </Field>
              </div>
              {createValidation ? (
                <p className="mt-2 text-[11.5px] text-danger">{createValidation}</p>
              ) : (
                <p className="mt-2 text-[11.5px] leading-5 text-ink-3">
                  仅统计周期内有工时或已发布班次的在职员工；没有记录的员工不会出现在工资单中。
                </p>
              )}
              <Button
                className="mt-3 w-full"
                onClick={() => setConfirmCreate(true)}
                disabled={Boolean(createValidation)}
              >
                <Plus size={16} />
                生成工资单
              </Button>
            </Card>

            <Card>
              <SectionTitle title="已生成工资单" hint={`${year} 年 · ${runs.length} 份`} />
              {runsQuery.isLoading ? (
                <Spinner label="正在读取工资单…" />
              ) : runsQuery.isError ? (
                <ErrorState
                  message={errorMessage(runsQuery.error)}
                  onRetry={() => void runsQuery.refetch()}
                />
              ) : runs.length === 0 ? (
                <EmptyState
                  icon={<ReceiptText size={20} />}
                  title="该年度还没有工资单"
                  hint="选好周期后生成第一份工资单，明细会显示在这里。"
                  action={
                    <Button
                      size="sm"
                      variant="soft"
                      disabled={Boolean(createValidation)}
                      onClick={() => setConfirmCreate(true)}
                    >
                      用当前周期生成
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-2">
                  {runs.map((run) => {
                    const selected = run.id === selectedRunId;
                    return (
                      <button
                        key={run.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedRunId(run.id)}
                        className={[
                          'press w-full rounded-[12px] border p-3 text-left transition-colors',
                          selected
                            ? 'border-brand bg-brand-soft/60'
                            : 'border-line bg-white hover:bg-[#FBFAF8]',
                        ].join(' ')}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-ink">
                            {formatDate(run.periodStart)} – {formatDate(run.periodEnd)}
                          </span>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Pill tone={STATUS_TONE[run.status]}>{STATUS_LABEL[run.status]}</Pill>
                            {run.provisionalRates ? <Pill tone="warn">临时税率</Pill> : null}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-3">
                          <span>
                            应发 {formatCad(run.totals.grossCents)} · 实发{' '}
                            {formatCad(run.totals.netCents)}
                          </span>
                          <span>{run.lines.length} 人</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <Card>
            {!selectedRunId ? (
              <EmptyState
                icon={<ReceiptText size={20} />}
                title="选择一份工资单"
                hint="点击左侧列表，查看员工工时、代扣和实发明细。"
              />
            ) : detailQuery.isLoading && !activeRun ? (
              <Spinner label="正在读取工资明细…" />
            ) : detailQuery.isError && !activeRun ? (
              <ErrorState
                message={errorMessage(detailQuery.error)}
                onRetry={() => void detailQuery.refetch()}
              />
            ) : !activeRun ? (
              <EmptyState
                icon={<ReceiptText size={20} />}
                title="找不到这份工资单"
                hint="它可能已被删除，请重新从列表中选择。"
              />
            ) : (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-ink">工资明细</h3>
                    <p className="mt-0.5 text-[11.5px] leading-5 text-ink-3">
                      {formatDateFull(activeRun.periodStart)} –{' '}
                      {formatDateFull(activeRun.periodEnd)} · {activeRun.taxYear} 税年 · 生成于{' '}
                      {formatDateTime(activeRun.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Pill tone={STATUS_TONE[activeRun.status]}>
                      {STATUS_LABEL[activeRun.status]}
                    </Pill>
                    {activeRun.provisionalRates ? <Pill tone="warn">临时税率</Pill> : null}
                    {isOwner && activeRun.status === 'draft' ? (
                      <Button size="sm" onClick={() => setConfirmApprove(true)}>
                        审批工资单
                      </Button>
                    ) : null}
                  </div>
                </div>

                {activeRun.provisionalRates ? (
                  <div className="mt-3 flex items-start gap-2 rounded-[12px] border border-[#F3D9A4] bg-[#FEF4E4] p-3 text-[12px] leading-5 text-[#7A4E00]">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <div>
                      <span className="font-semibold">
                        {activeRun.taxYear} 年税率尚未确认。
                      </span>{' '}
                      当前按最近已发布税率估算 CPP、EI 与所得税，数字只用于预算和核对；申报前请以
                      CRA PDOC 复核。
                    </div>
                  </div>
                ) : null}

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Stat label="应发合计" value={formatCad(activeRun.totals.grossCents)} />
                  <Stat
                    label="代扣合计"
                    value={formatCad(activeRun.totals.deductionsCents)}
                    tone="warn"
                  />
                  <Stat
                    label="实发合计"
                    value={formatCad(activeRun.totals.netCents)}
                    tone="success"
                  />
                </div>

                <div className="mt-4">
                  <SectionTitle title="员工明细" hint={`${activeRun.lines.length} 人`} />
                  <DataTable<PayrollLine>
                    rows={activeRun.lines}
                    rowKey={(line) => line.id}
                    columns={[
                      {
                        key: 'staff',
                        header: '员工',
                        render: (line) => (
                          <span className="font-semibold text-ink">{line.staffName}</span>
                        ),
                      },
                      {
                        key: 'hours',
                        header: '工时',
                        align: 'right',
                        render: (line) => (
                          <div className="flex flex-col items-end gap-0.5">
                            <span>{formatHours(line.hours)}</span>
                            {line.overtimeHours > 0 ? (
                              <span className="text-[11px] text-[#7A4E00]">
                                加班 {formatHours(line.overtimeHours)}
                              </span>
                            ) : null}
                          </div>
                        ),
                      },
                      {
                        key: 'gross',
                        header: '应发',
                        align: 'right',
                        render: (line) => formatCad(line.grossCents),
                      },
                      {
                        key: 'cpp',
                        header: 'CPP',
                        align: 'right',
                        render: (line) => formatCad(line.cppCents),
                      },
                      {
                        key: 'ei',
                        header: 'EI',
                        align: 'right',
                        render: (line) => formatCad(line.eiCents),
                      },
                      {
                        key: 'federal',
                        header: '联邦税',
                        align: 'right',
                        render: (line) => formatCad(line.federalTaxCents),
                      },
                      {
                        key: 'provincial',
                        header: '省税',
                        align: 'right',
                        render: (line) => formatCad(line.provincialTaxCents),
                      },
                      {
                        key: 'net',
                        header: '实发',
                        align: 'right',
                        render: (line) => (
                          <span className="font-semibold text-ink">
                            {formatCad(line.netCents)}
                          </span>
                        ),
                      },
                      {
                        key: 'warnings',
                        header: '提示',
                        align: 'right',
                        render: (line) =>
                          line.warnings.length > 0 ? (
                            <Pill tone="warn">{line.warnings.length} 条</Pill>
                          ) : (
                            <span className="text-ink-3">—</span>
                          ),
                      },
                    ]}
                    empty={
                      <div className="py-4 text-center text-small text-ink-3">
                        该工资单没有员工明细。
                      </div>
                    }
                  />
                </div>

                {activeRun.lines.some((line) => line.warnings.length > 0) ? (
                  <div className="mt-4">
                    <SectionTitle title="明细提示" hint="请逐条核对后再审批" />
                    <div className="space-y-2">
                      {activeRun.lines
                        .filter((line) => line.warnings.length > 0)
                        .map((line) => (
                          <div
                            key={line.id}
                            className="rounded-[11px] bg-[#FEF4E4] p-3 text-[12px] leading-5 text-[#7A4E00]"
                          >
                            <div className="font-semibold">{line.staffName}</div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4">
                              {line.warnings.map((warning, index) => (
                                <li key={`${line.id}-${index}`}>{warning}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                    </div>
                  </div>
                ) : null}

                <p className="mt-4 text-[11px] leading-5 text-ink-3">
                  以上金额均为 CRA 代扣估算，不代表已向 CRA 申报或汇款。工资发放日期以门店通知为准。
                </p>
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <Card>
            <SectionTitle title="税务汇总" hint="按月份汇总工资代扣与 GST 提醒。" />
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <Field label="月份" className="w-full sm:w-auto">
                <Input
                  type="month"
                  value={taxMonth}
                  onChange={(event) => setTaxMonth(event.target.value)}
                  className="sm:w-[180px]"
                />
              </Field>
              {isOwner ? (
                <Button variant="ghost" onClick={openReminder}>
                  <Plus size={16} />
                  新增税务提醒
                </Button>
              ) : null}
            </div>

            {!taxMonthValid ? (
              <EmptyState
                icon={<Landmark size={20} />}
                title="请选择月份"
                hint="选择月份后查看该月的代扣与 GST 申报汇总。"
              />
            ) : taxQuery.isLoading ? (
              <Spinner label="正在汇总税务数据…" />
            ) : taxQuery.isError ? (
              <ErrorState
                message={errorMessage(taxQuery.error)}
                onRetry={() => void taxQuery.refetch()}
              />
            ) : (
              <>
                {taxQuery.data?.gst ? (
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-[12px] bg-brand-soft/70 p-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-brand-deep">
                        <Landmark size={15} />
                        GST/HST 提醒
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-ink-3">
                        截止 {formatDate(taxQuery.data.gst.dueDate)}
                      </div>
                    </div>
                    <div className="num shrink-0 text-[20px] font-bold text-brand-deep">
                      {formatCad(taxQuery.data.gst.amountCents)}
                    </div>
                  </div>
                ) : null}

                {remittanceRows.length === 0 ? (
                  <EmptyState
                    icon={<Landmark size={20} />}
                    title="本月暂无应缴项目"
                    hint="生成工资单后会自动汇总 CPP、EI 和所得税；GST 可通过新增提醒登记。"
                    action={
                      isOwner ? (
                        <Button size="sm" variant="soft" onClick={openReminder}>
                          新增税务提醒
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <DataTable<(typeof remittanceRows)[number]>
                    rows={remittanceRows}
                    rowKey={(row) => row.key}
                    columns={[
                      {
                        key: 'type',
                        header: '项目',
                        render: (row) => (
                          <span className="font-semibold text-ink">
                            {remittanceLabel(row.type)}
                          </span>
                        ),
                      },
                      {
                        key: 'dueDate',
                        header: '截止日期',
                        render: (row) => formatDate(row.dueDate),
                      },
                      {
                        key: 'amount',
                        header: '金额',
                        align: 'right',
                        render: (row) => (
                          <span className="num font-semibold text-ink">
                            {formatCad(row.amountCents)}
                          </span>
                        ),
                      },
                      {
                        key: 'status',
                        header: '状态',
                        align: 'right',
                        render: (row) => taxStatusPill(row.status),
                      },
                    ]}
                  />
                )}
              </>
            )}

            <p className="mt-4 text-[11px] leading-5 text-ink-3">
              CPP / EI / 所得税按工资单代扣金额汇总，状态跟随工资单审批；GST
              来自手动提醒。所有数字均为估算，不代替正式申报或付款。
            </p>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirmCreate}
        onClose={() => setConfirmCreate(false)}
        onConfirm={() => createMutation.mutate()}
        title="确认生成工资单"
        description={
          <>
            将按 <span className="font-semibold">{formatDate(periodStart)}</span> 至{' '}
            <span className="font-semibold">{formatDate(periodEnd)}</span> 汇总工时，按 {year}{' '}
            税年、每年 {payPeriods} 期估算 CPP / EI / 所得税。
            <br />
            此操作会写入工资数据；生成后可核对明细再审批。
          </>
        }
        confirmLabel="生成工资单"
        loading={createMutation.isPending}
      />

      {isOwner && activeRun && activeRun.status === 'draft' ? (
        <ConfirmDialog
          open={confirmApprove}
          onClose={() => setConfirmApprove(false)}
          onConfirm={() => approveMutation.mutate(activeRun.id)}
          title="确认审批工资单"
          description={
            <>
              将审批 {formatDate(activeRun.periodStart)} 至 {formatDate(activeRun.periodEnd)}{' '}
              的工资单，实发合计 {formatCad(activeRun.totals.netCents)}。
              <br />
              审批后不能重复审批，请先核对全部明细与提示。
            </>
          }
          confirmLabel="确认审批"
          loading={approveMutation.isPending}
        />
      ) : null}

      <Modal
        open={reminderOpen}
        onClose={() => setReminderOpen(false)}
        title="新增税务提醒"
        footer={
          <div className="flex gap-2.5">
            <Button
              variant="ghost"
              size="lg"
              className="flex-1"
              onClick={() => setReminderOpen(false)}
            >
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={Boolean(reminderValidation)}
              onClick={() => setConfirmReminder(true)}
            >
              保存提醒
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="税种">
            <Select
              value={reminderType}
              onChange={(event) => setReminderType(event.target.value)}
            >
              {TAX_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="截止日期">
            <Input
              type="date"
              value={reminderDueDate}
              onChange={(event) => setReminderDueDate(event.target.value)}
            />
          </Field>
          <Field label="金额（加元）" hint="例如 1250.00">
            <Input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0.00"
              value={reminderAmount}
              onChange={(event) => setReminderAmount(event.target.value)}
            />
          </Field>
          {reminderValidation ? (
            <p className="text-[11.5px] text-danger">{reminderValidation}</p>
          ) : (
            <p className="text-[11.5px] leading-5 text-ink-3">
              提醒仅用于跟踪申报，不会自动向 CRA 付款。
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmReminder}
        onClose={() => setConfirmReminder(false)}
        onConfirm={() => reminderMutation.mutate()}
        title="确认新增税务提醒"
        description={`将新增 ${remittanceLabel(reminderType)} 提醒：${formatCad(
          Math.round(reminderAmountNumber * 100),
        )}，截止 ${formatDate(reminderDueDate)}。`}
        confirmLabel="确认新增"
        loading={reminderMutation.isPending}
      />
    </div>
  );
}

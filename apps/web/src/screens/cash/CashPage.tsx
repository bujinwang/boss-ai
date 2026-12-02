import { useRef, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CHANNEL_LABELS,
  EXPENSE_CATEGORIES,
  SALES_CHANNELS,
  parseCadInput,
  type DailySales,
  type Expense,
  type ExpenseCategory,
  type Reconciliation,
  type SalesChannel,
} from '@bossai/shared';
import { AlertTriangle, Plus, ReceiptText, Trash2, Upload, Wallet } from 'lucide-react';
import { ApiError, api, errorMessage } from '../../lib/api';
import { formatCad, formatDate, monthRange, todayIso } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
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
  Textarea,
  type Column,
} from '../../components/ui';

const API_BASE = '/api/v1';

type Tab = 'sales' | 'reconcile' | 'expenses';

const TABS: { value: Tab; label: string }[] = [
  { value: 'sales', label: '销售' },
  { value: 'reconcile', label: '对账' },
  { value: 'expenses', label: '支出' },
];

const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  food: '食材',
  packaging: '包装',
  labor: '人工',
  rent: '房租',
  marketing: '营销',
  utilities: '水电',
  other: '其他',
};

const KIND_LABELS: Record<string, string> = {
  platform_fee: '平台费',
  recording_error: '记录错误',
  missing_receipt: '缺少小票',
  rounding: '四舍五入',
  unexplained: '未归因',
};

interface SalesTotals {
  grossCents: number;
  feesCents: number;
  netCents: number;
}

interface SalesListResponse {
  sales: DailySales[];
  totals: SalesTotals;
}

interface ReconciliationListResponse {
  reconciliations: Reconciliation[];
}

interface ReconciliationEnvelope {
  reconciliation: Reconciliation;
}

interface ExpenseListResponse {
  expenses: Expense[];
}

interface CsvImportError {
  line: number;
  message: string;
}

interface CsvImportResult {
  imported: number;
  errors: CsvImportError[];
}

interface DraftSalesRow {
  channel: SalesChannel;
  grossCents: number;
  feesCents: number;
  note?: string;
  externalId?: string;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; details?: unknown };
}

function moneyInputValue(cents: number): string {
  return (cents / 100).toFixed(2);
}

function sourceLabel(source: string): string {
  if (source === 'import') return '手工导入';
  if (source === 'csv') return 'CSV 导入';
  if (source === 'square') return 'Square';
  return source;
}

function readBlockers(details: unknown): string[] {
  if (!details || typeof details !== 'object') return [];
  const blockers = (details as { blockers?: unknown }).blockers;
  if (!Array.isArray(blockers)) return [];
  return blockers.filter((item): item is string => typeof item === 'string');
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function CashPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [from, setFrom] = useState(() => monthRange().from);
  const [to, setTo] = useState(() => monthRange().to);
  const rangeValid = from <= to;
  const [tab, setTab] = useState<Tab>('sales');

  const [reconDate, setReconDate] = useState(() => todayIso());
  const [recomputeConfirm, setRecomputeConfirm] = useState(false);

  // Sales import (JSON rows + CSV)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importDate, setImportDate] = useState(() => todayIso());
  const [draftRows, setDraftRows] = useState<DraftSalesRow[]>([]);
  const [draftChannel, setDraftChannel] = useState<SalesChannel>('pos_card');
  const [draftGross, setDraftGross] = useState('');
  const [draftFees, setDraftFees] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftExternalId, setDraftExternalId] = useState('');
  const [draftError, setDraftError] = useState('');
  const [csvName, setCsvName] = useState('');
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);
  const [csvError, setCsvError] = useState('');
  const [csvUploading, setCsvUploading] = useState(false);

  // Channel correction
  const [correctChannel, setCorrectChannel] = useState<
    Reconciliation['channels'][number] | null
  >(null);
  const [correctActual, setCorrectActual] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [correctError, setCorrectError] = useState('');
  const [correctConfirm, setCorrectConfirm] = useState(false);

  // Close day
  const [closeOpen, setCloseOpen] = useState(false);
  const [countedCash, setCountedCash] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [closeError, setCloseError] = useState('');
  const [closeBlockers, setCloseBlockers] = useState<string[]>([]);
  const [closeConfirm, setCloseConfirm] = useState(false);

  // Expenses
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseDate, setExpenseDate] = useState(() => todayIso());
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('food');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseNote, setExpenseNote] = useState('');
  const [expenseError, setExpenseError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  const salesKey = ['cash-sales', storeId, from, to] as const;
  const reconKey = ['cash-reconciliation', storeId, reconDate] as const;
  const expenseKey = ['cash-expenses', storeId, from, to] as const;

  const salesQuery = useQuery({
    queryKey: salesKey,
    queryFn: () =>
      api<SalesListResponse>(`/stores/${storeId}/sales?from=${from}&to=${to}`),
    enabled: Boolean(storeId) && rangeValid,
  });

  const reconQuery = useQuery({
    queryKey: reconKey,
    queryFn: () =>
      api<ReconciliationListResponse>(
        `/stores/${storeId}/reconciliations?from=${reconDate}&to=${reconDate}`,
      ),
    enabled: Boolean(storeId),
  });

  const expenseQuery = useQuery({
    queryKey: expenseKey,
    queryFn: () =>
      api<ExpenseListResponse>(`/stores/${storeId}/expenses?from=${from}&to=${to}`),
    enabled: Boolean(storeId) && rangeValid,
  });

  const reconciliation = reconQuery.data?.reconciliations[0] ?? null;
  const sales = salesQuery.data?.sales ?? [];
  const totals = salesQuery.data?.totals ?? { grossCents: 0, feesCents: 0, netCents: 0 };
  const expenses = expenseQuery.data?.expenses ?? [];
  const expenseTotal = expenses.reduce((sum, item) => sum + item.amountCents, 0);

  const invalidateSales = () => {
    void queryClient.invalidateQueries();
  };
  const invalidateRecon = () => {
    void queryClient.invalidateQueries();
  };
  const invalidateExpenses = () => {
    void queryClient.invalidateQueries();
  };

  const createRecon = useMutation({
    mutationFn: () =>
      api<ReconciliationEnvelope>(`/stores/${storeId}/reconciliations`, {
        method: 'POST',
        body: { date: reconDate },
      }),
    onSuccess: () => {
      showToast('对账已生成', 'success');
      setRecomputeConfirm(false);
      invalidateRecon();
    },
    onError: (error) => {
      setRecomputeConfirm(false);
      showToast(errorMessage(error), 'danger');
    },
  });

  const correctMutation = useMutation({
    mutationFn: (input: {
      id: string;
      channel: SalesChannel;
      correctedActualCents: number;
      reason: string;
    }) =>
      api<ReconciliationEnvelope>(`/reconciliations/${input.id}/items/${input.channel}`, {
        method: 'PATCH',
        body: {
          channel: input.channel,
          correctedActualCents: input.correctedActualCents,
          reason: input.reason,
        },
      }),
    onSuccess: () => {
      showToast('渠道到账已修正', 'success');
      setCorrectConfirm(false);
      setCorrectChannel(null);
      invalidateRecon();
    },
    onError: (error) => {
      setCorrectConfirm(false);
      showToast(errorMessage(error), 'danger');
    },
  });

  const closeMutation = useMutation({
    mutationFn: (input: { id: string; countedCashCents?: number; note?: string }) =>
      api<ReconciliationEnvelope>(`/reconciliations/${input.id}/close`, {
        method: 'POST',
        body: {
          ...(input.countedCashCents !== undefined
            ? { countedCashCents: input.countedCashCents }
            : {}),
          ...(input.note ? { note: input.note } : {}),
        },
      }),
    onSuccess: () => {
      showToast('已关账', 'success');
      setCloseConfirm(false);
      setCloseOpen(false);
      setCloseError('');
      setCloseBlockers([]);
      setCountedCash('');
      setCloseNote('');
      invalidateRecon();
    },
    onError: (error) => {
      setCloseConfirm(false);
      if (error instanceof ApiError && error.status === 409) {
        const blockers = readBlockers(error.details);
        setCloseBlockers(blockers);
        setCloseError(error.message);
      } else {
        showToast(errorMessage(error), 'danger');
      }
    },
  });

  const importMutation = useMutation({
    mutationFn: (input: { date: string; rows: DraftSalesRow[] }) =>
      api<{ imported: number; sales: DailySales[] }>(
        `/stores/${storeId}/sales/import`,
        { method: 'POST', body: input },
      ),
    onSuccess: (data) => {
      showToast(`已导入 ${data.imported} 条销售记录`, 'success');
      closeImport();
      invalidateSales();
    },
    onError: (error) => {
      showToast(errorMessage(error), 'danger');
    },
  });

  const createExpense = useMutation({
    mutationFn: (input: {
      date: string;
      category: ExpenseCategory;
      amountCents: number;
      note?: string;
    }) =>
      api<{ expense: Expense }>(`/stores/${storeId}/expenses`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      showToast('支出已记录', 'success');
      setExpenseOpen(false);
      setExpenseAmount('');
      setExpenseNote('');
      setExpenseError('');
      invalidateExpenses();
    },
    onError: (error) => {
      showToast(errorMessage(error), 'danger');
    },
  });

  const deleteExpense = useMutation({
    mutationFn: (expenseId: string) =>
      api<{ ok: true }>(`/expenses/${expenseId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('支出已删除', 'success');
      setDeleteTarget(null);
      invalidateExpenses();
    },
    onError: (error) => {
      setDeleteTarget(null);
      showToast(errorMessage(error), 'danger');
    },
  });

  function resetDraft() {
    setDraftChannel('pos_card');
    setDraftGross('');
    setDraftFees('');
    setDraftNote('');
    setDraftExternalId('');
    setDraftError('');
  }

  function closeImport() {
    setImportOpen(false);
    setDraftRows([]);
    setCsvName('');
    setCsvResult(null);
    setCsvError('');
    setDraftError('');
    resetDraft();
  }

  function addDraftRow() {
    if (draftRows.length >= 100) {
      setDraftError('单次最多导入 100 行，请分批导入');
      return;
    }
    const grossCents = parseCadInput(draftGross);
    if (grossCents === null || grossCents < 0) {
      setDraftError('请输入有效的毛收入金额');
      return;
    }
    const feesCents = draftFees.trim() === '' ? 0 : parseCadInput(draftFees);
    if (feesCents === null || feesCents < 0) {
      setDraftError('请输入有效的平台费金额');
      return;
    }
    setDraftRows((current) => [
      ...current,
      {
        channel: draftChannel,
        grossCents,
        feesCents,
        ...(draftNote.trim() ? { note: draftNote.trim() } : {}),
        ...(draftExternalId.trim() ? { externalId: draftExternalId.trim() } : {}),
      },
    ]);
    resetDraft();
  }

  function submitDraftRows() {
    if (draftRows.length === 0) {
      setDraftError('请先添加至少一行销售记录');
      return;
    }
    importMutation.mutate({ date: importDate, rows: draftRows });
  }

  async function handleCsvFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || !storeId) return;
    setCsvName(file.name);
    setCsvError('');
    setCsvResult(null);
    setCsvUploading(true);
    try {
      const text = await file.text();
      const headers = new Headers();
      headers.set('content-type', 'text/csv');
      headers.set('x-requested-with', 'XMLHttpRequest');
      if (activeOrgId) headers.set('x-org-id', activeOrgId);
      headers.set('x-store-id', storeId);
      const response = await fetch(
        `${API_BASE}/stores/${storeId}/sales/import-csv`,
        { method: 'POST', credentials: 'include', headers, body: text },
      );
      if (response.status === 401) {
        window.dispatchEvent(new Event('bossai:unauthorized'));
      }
      if (!response.ok) {
        let envelope: ErrorEnvelope | null = null;
        try {
          envelope = (await response.json()) as ErrorEnvelope;
        } catch {
          envelope = null;
        }
        throw new ApiError(
          response.status,
          envelope?.error?.code ?? 'ERROR',
          envelope?.error?.message ?? 'CSV 导入失败',
          envelope?.error?.details,
        );
      }
      const result = (await response.json()) as CsvImportResult;
      setCsvResult(result);
      showToast(
        `CSV 已导入 ${result.imported} 条${
          result.errors.length > 0 ? `，${result.errors.length} 行有误` : ''
        }`,
        result.errors.length > 0 ? 'default' : 'success',
      );
      invalidateSales();
    } catch (error) {
      setCsvError(errorMessage(error));
    } finally {
      setCsvUploading(false);
      input.value = '';
    }
  }

  function openCorrection(channel: Reconciliation['channels'][number]) {
    setCorrectChannel(channel);
    setCorrectActual(moneyInputValue(channel.actualCents));
    setCorrectReason(channel.note || '');
    setCorrectError('');
  }

  function submitCorrection() {
    if (!reconciliation || !correctChannel) return;
    const correctedActualCents = parseCadInput(correctActual);
    if (correctedActualCents === null) {
      setCorrectError('请输入有效的实际到账金额');
      return;
    }
    if (correctReason.trim().length < 3) {
      setCorrectError('请填写至少 3 个字的修正原因');
      return;
    }
    setCorrectError('');
    setCorrectConfirm(true);
  }

  function openClose() {
    if (!reconciliation) return;
    setCountedCash('');
    setCloseNote('');
    setCloseError('');
    setCloseBlockers([]);
    setCloseOpen(true);
  }

  function submitClose() {
    if (!reconciliation) return;
    if (countedCash.trim() !== '') {
      const parsed = parseCadInput(countedCash);
      if (parsed === null || parsed < 0) {
        setCloseError('请输入有效的现金实点金额');
        return;
      }
    }
    setCloseError('');
    setCloseBlockers([]);
    setCloseConfirm(true);
  }

  function submitExpense() {
    const amountCents = parseCadInput(expenseAmount);
    if (amountCents === null || amountCents <= 0) {
      setExpenseError('请输入大于 0 的支出金额');
      return;
    }
    setExpenseError('');
    createExpense.mutate({
      date: expenseDate,
      category: expenseCategory,
      amountCents,
      ...(expenseNote.trim() ? { note: expenseNote.trim() } : {}),
    });
  }

  const salesColumns: Column<DailySales>[] = [
    { key: 'date', header: '日期', render: (row) => formatDate(row.date) },
    { key: 'channel', header: '渠道', render: (row) => CHANNEL_LABELS[row.channel] },
    {
      key: 'gross',
      header: '毛收入',
      align: 'right',
      render: (row) => formatCad(row.grossCents),
    },
    {
      key: 'fees',
      header: '平台费',
      align: 'right',
      render: (row) => formatCad(row.feesCents),
    },
    {
      key: 'net',
      header: '净收入',
      align: 'right',
      render: (row) => formatCad(row.netCents),
    },
    { key: 'source', header: '来源', render: (row) => sourceLabel(row.source) },
    { key: 'note', header: '备注', render: (row) => row.note || '—' },
  ];

  const channelColumns: Column<Reconciliation['channels'][number]>[] = [
    {
      key: 'channel',
      header: '渠道',
      render: (row) => (
        <div>
          <div className="font-semibold text-ink">{row.label}</div>
          {row.note ? <div className="text-[11px] text-ink-3">{row.note}</div> : null}
        </div>
      ),
    },
    {
      key: 'expected',
      header: '应收',
      align: 'right',
      render: (row) => formatCad(row.expectedCents),
    },
    {
      key: 'actual',
      header: '实到',
      align: 'right',
      render: (row) => formatCad(row.actualCents),
    },
    {
      key: 'fee',
      header: '平台费',
      align: 'right',
      render: (row) => formatCad(row.feeCents),
    },
    {
      key: 'variance',
      header: '差额',
      align: 'right',
      render: (row) => (
        <span className={row.varianceCents === 0 ? 'text-ink-3' : 'font-semibold text-danger'}>
          {formatCad(row.varianceCents)}
        </span>
      ),
    },
    {
      key: 'kind',
      header: '归因',
      render: (row) => (
        <div className="flex flex-col items-start gap-1">
          <Pill tone={row.attributed ? 'success' : 'danger'}>{kindLabel(row.kind)}</Pill>
          <span className="text-[10.5px] text-ink-3">
            {row.attributed ? '已归因' : '未归因'}
          </span>
        </div>
      ),
    },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (row) =>
        reconciliation && reconciliation.status === 'open' ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openCorrection(row)}
            aria-label={`修正${row.label}到账`}
          >
            修正
          </Button>
        ) : (
          <span className="text-[11px] text-ink-3">已关账</span>
        ),
    },
  ];

  return (
    <div className="pb-6">
      <PageHeader
        title="收银对账"
        subtitle="销售导入、按渠道对账、每日关账与支出记录。"
      />

      <Card className="mb-4">
        {tab !== 'reconcile' ? (
          <div className="grid grid-cols-2 gap-3">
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
        ) : (
          <p className="text-[11px] leading-5 text-ink-3">
            对账按单日生成，请在下方选择对账日期；销售和支出使用各自页面的日期区间。
          </p>
        )}
        {tab !== 'reconcile' && !rangeValid ? (
          <p className="mt-2 text-[11px] font-medium text-danger">开始日期不能晚于结束日期。</p>
        ) : null}
        <Segmented<Tab> options={TABS} value={tab} onChange={setTab} className="mt-3" />
      </Card>

      {tab === 'sales' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="毛收入" value={formatCad(totals.grossCents)} />
            <Stat label="平台费" value={formatCad(totals.feesCents)} tone="warn" />
            <Stat label="净收入" value={formatCad(totals.netCents)} tone="success" />
          </div>

          <Card>
            <SectionTitle
              title="销售记录"
              hint="区间内按日期与渠道汇总"
              action={
                <Button size="sm" onClick={() => setImportOpen(true)}>
                  <Upload size={14} /> 导入销售
                </Button>
              }
            />
            {!rangeValid ? (
              <ErrorState message="开始日期不能晚于结束日期" />
            ) : salesQuery.isLoading ? (
              <Spinner />
            ) : salesQuery.isError ? (
              <ErrorState
                message={errorMessage(salesQuery.error)}
                onRetry={() => void salesQuery.refetch()}
              />
            ) : (
              <DataTable
                columns={salesColumns}
                rows={sales}
                rowKey={(row) => row.id}
                empty={
                  <EmptyState
                    icon={<Wallet size={20} />}
                    title="当前区间还没有销售记录"
                    hint="导入手工销售或上传 CSV 后，这里会显示每日渠道明细。"
                    action={
                      <Button size="sm" variant="soft" onClick={() => setImportOpen(true)}>
                        导入销售
                      </Button>
                    }
                  />
                }
              />
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'reconcile' ? (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label="对账日期" className="min-w-[160px] flex-1">
                <Input
                  type="date"
                  value={reconDate}
                  onChange={(event) => setReconDate(event.target.value)}
                />
              </Field>
              <Button
                variant={reconciliation ? 'ghost' : 'primary'}
                loading={createRecon.isPending}
                onClick={() => {
                  if (reconciliation) setRecomputeConfirm(true);
                  else createRecon.mutate();
                }}
              >
                {reconciliation ? '重新计算' : '生成当日对账'}
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-ink-3">
              对账会根据该日期所有渠道的销售记录计算应收、平台费与未归因差额。
            </p>
          </Card>

          {reconQuery.isLoading ? (
            <Spinner />
          ) : reconQuery.isError ? (
            <ErrorState
              message={errorMessage(reconQuery.error)}
              onRetry={() => void reconQuery.refetch()}
            />
          ) : !reconciliation ? (
            <EmptyState
              icon={<ReceiptText size={20} />}
              title="该日期还没有对账记录"
              hint="先导入当天销售，再生成对账。"
              action={
                <Button size="sm" onClick={() => createRecon.mutate()}>
                  生成当日对账
                </Button>
              }
            />
          ) : (
            <>
              <Card>
                <SectionTitle
                  title={`${formatDate(reconciliation.date)} 对账`}
                  action={
                    <div className="flex items-center gap-2">
                      <Pill tone={reconciliation.status === 'closed' ? 'success' : 'warn'}>
                        {reconciliation.status === 'closed' ? '已关账' : '未关账'}
                      </Pill>
                      {reconciliation.status === 'open' ? (
                        <Button size="sm" onClick={openClose}>
                          关账
                        </Button>
                      ) : null}
                    </div>
                  }
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Stat label="应收" value={formatCad(reconciliation.expectedCents)} />
                  <Stat
                    label="平台费"
                    value={formatCad(reconciliation.feesCents)}
                    tone="warn"
                  />
                  <Stat
                    label="应到账"
                    value={formatCad(reconciliation.expectedNetCents)}
                  />
                  <Stat label="实际到账" value={formatCad(reconciliation.receivedCents)} />
                  <Stat
                    label="差额"
                    value={formatCad(reconciliation.varianceCents)}
                    tone={reconciliation.varianceCents === 0 ? 'default' : 'warn'}
                  />
                  <Stat
                    label="未归因"
                    value={formatCad(reconciliation.unexplainedCents)}
                    tone={reconciliation.unexplainedCents === 0 ? 'success' : 'danger'}
                  />
                </div>
                <p className="mt-3 text-[11px] leading-5 text-ink-3">
                  平台费 {formatCad(reconciliation.feesCents)} 已计入对账。
                  {reconciliation.unexplainedCents === 0
                    ? ' 当前没有未归因差额。'
                    : ` 仍有 ${formatCad(
                        Math.abs(reconciliation.unexplainedCents),
                      )} 未归因，无法关账。`}
                  {reconciliation.status === 'closed'
                    ? ' 已关账的记录不能修改。'
                    : ' 修正渠道到账需填写原因。'}
                </p>
              </Card>

              <Card>
                <SectionTitle title="渠道明细" hint="差额 = 应收 − 平台费 − 实际到账" />
                <DataTable
                  columns={channelColumns}
                  rows={reconciliation.channels}
                  rowKey={(row) => row.channel}
                  empty={
                    <div className="py-6 text-center text-small text-ink-3">
                      该日期没有可对账的销售渠道。
                    </div>
                  }
                />
              </Card>
            </>
          )}
        </div>
      ) : null}

      {tab === 'expenses' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="支出合计" value={formatCad(expenseTotal)} tone="warn" />
            <Stat label="记录数" value={`${expenses.length} 笔`} />
          </div>

          <Card>
            <SectionTitle
              title="支出记录"
              hint="区间内的房租、食材、营销等支出"
              action={
                <Button size="sm" onClick={() => setExpenseOpen(true)}>
                  <Plus size={14} /> 添加支出
                </Button>
              }
            />
            {!rangeValid ? (
              <ErrorState message="开始日期不能晚于结束日期" />
            ) : expenseQuery.isLoading ? (
              <Spinner />
            ) : expenseQuery.isError ? (
              <ErrorState
                message={errorMessage(expenseQuery.error)}
                onRetry={() => void expenseQuery.refetch()}
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'date', header: '日期', render: (row) => formatDate(row.date) },
                  {
                    key: 'category',
                    header: '类别',
                    render: (row) => (
                      <Pill tone="info">{EXPENSE_LABELS[row.category]}</Pill>
                    ),
                  },
                  {
                    key: 'amount',
                    header: '金额',
                    align: 'right',
                    render: (row) => (
                      <span className="font-semibold">{formatCad(row.amountCents)}</span>
                    ),
                  },
                  { key: 'note', header: '备注', render: (row) => row.note || '—' },
                  {
                    key: 'action',
                    header: '',
                    align: 'right',
                    render: (row) => (
                      <button
                        type="button"
                        aria-label={`删除 ${formatDate(row.date)} 的支出`}
                        onClick={() => setDeleteTarget(row)}
                        className="press inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-3 hover:bg-[#FDECEC] hover:text-danger"
                      >
                        <Trash2 size={15} />
                      </button>
                    ),
                  },
                ]}
                rows={expenses}
                rowKey={(row) => row.id}
                empty={
                  <EmptyState
                    icon={<ReceiptText size={20} />}
                    title="当前区间还没有支出"
                    hint="录入支出后，经营分析里的支出和净利会同步更新。"
                    action={
                      <Button size="sm" variant="soft" onClick={() => setExpenseOpen(true)}>
                        添加支出
                      </Button>
                    }
                  />
                }
              />
            )}
          </Card>
        </div>
      ) : null}

      {/* ------------------------------ import modal ----------------------------- */}
      <Modal
        open={importOpen}
        onClose={closeImport}
        title="导入销售"
        wide
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeImport}>
              关闭
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={importMutation.isPending}
              disabled={draftRows.length === 0}
              onClick={submitDraftRows}
            >
              导入 {draftRows.length > 0 ? `${draftRows.length} 行` : ''}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <SectionTitle title="手工录入" hint="一行代表一个渠道当天的销售" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="日期">
                <Input
                  type="date"
                  value={importDate}
                  onChange={(event) => setImportDate(event.target.value)}
                />
              </Field>
              <Field label="渠道">
                <Select
                  value={draftChannel}
                  onChange={(event) =>
                    setDraftChannel(event.target.value as SalesChannel)
                  }
                >
                  {SALES_CHANNELS.map((channel) => (
                    <option key={channel} value={channel}>
                      {CHANNEL_LABELS[channel]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="毛收入（CAD）">
                <Input
                  inputMode="decimal"
                  placeholder="1200.00"
                  value={draftGross}
                  onChange={(event) => setDraftGross(event.target.value)}
                />
              </Field>
              <Field label="平台费（CAD）" hint="可留空">
                <Input
                  inputMode="decimal"
                  placeholder="36.00"
                  value={draftFees}
                  onChange={(event) => setDraftFees(event.target.value)}
                />
              </Field>
              <Field label="外部单号" hint="可留空">
                <Input
                  placeholder="order-001"
                  value={draftExternalId}
                  onChange={(event) => setDraftExternalId(event.target.value)}
                />
              </Field>
              <Field label="备注" hint="可留空">
                <Input
                  placeholder="晚餐高峰"
                  value={draftNote}
                  onChange={(event) => setDraftNote(event.target.value)}
                />
              </Field>
            </div>
            {draftError ? (
              <p className="mt-2 text-[11px] font-medium text-danger">{draftError}</p>
            ) : null}
            <Button size="sm" variant="ghost" className="mt-2" onClick={addDraftRow}>
              <Plus size={14} /> 添加到本次导入
            </Button>

            {draftRows.length > 0 ? (
              <div className="mt-3 space-y-1.5 rounded-[12px] bg-[#FBFAF8] p-3">
                {draftRows.map((row, index) => (
                  <div
                    key={`${row.channel}-${index}`}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="truncate text-ink">
                      {importDate} · {CHANNEL_LABELS[row.channel]}
                    </span>
                    <span className="shrink-0 text-ink-3">
                      毛 {formatCad(row.grossCents)} / 费 {formatCad(row.feesCents)}
                    </span>
                    <button
                      type="button"
                      aria-label="移除这一行"
                      onClick={() =>
                        setDraftRows((current) =>
                          current.filter((_, rowIndex) => rowIndex !== index),
                        )
                      }
                      className="press shrink-0 text-ink-3 hover:text-danger"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="border-t border-line pt-4">
            <SectionTitle
              title="CSV 导入"
              hint="表头需包含 date,channel,gross,fees,externalId,note"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label="选择 CSV 文件"
              className="sr-only"
              onChange={(event) => void handleCsvFile(event)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                loading={csvUploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} /> 选择 CSV 文件
              </Button>
              {csvName ? <span className="text-[11px] text-ink-3">{csvName}</span> : null}
            </div>
            <p className="mt-2 text-[11px] leading-5 text-ink-3">
              金额列使用加元（如 45.50）。渠道可选：
              {SALES_CHANNELS.map((channel) => CHANNEL_LABELS[channel]).join('、')}。
            </p>
            {csvError ? (
              <div className="mt-2 flex items-start gap-2 rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                {csvError}
              </div>
            ) : null}
            {csvResult ? (
              <div className="mt-3 rounded-[12px] bg-[#FBFAF8] p-3 text-[12px]">
                <div className="font-semibold text-ink">
                  已导入 {csvResult.imported} 条
                  {csvResult.errors.length > 0
                    ? `，${csvResult.errors.length} 行有误`
                    : ''}
                </div>
                {csvResult.errors.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-danger">
                    {csvResult.errors.slice(0, 10).map((item) => (
                      <li key={`${item.line}-${item.message}`}>
                        第 {item.line} 行：{item.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      {/* ---------------------------- correction modal --------------------------- */}
      <Modal
        open={correctChannel !== null}
        onClose={() => setCorrectChannel(null)}
        title={`修正渠道到账${correctChannel ? `：${correctChannel.label}` : ''}`}
        footer={
          <div className="flex gap-2.5">
            <Button
              variant="ghost"
              size="lg"
              className="flex-1"
              onClick={() => setCorrectChannel(null)}
            >
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={correctMutation.isPending}
              onClick={submitCorrection}
            >
              保存修正
            </Button>
          </div>
        }
      >
        {correctChannel ? (
          <div className="space-y-3">
            <div className="rounded-[12px] bg-[#FBFAF8] p-3 text-[12px] leading-5 text-ink-3">
              原应收 {formatCad(correctChannel.expectedCents)}，平台费{' '}
              {formatCad(correctChannel.feeCents)}，当前实到{' '}
              <span className="font-semibold text-ink">
                {formatCad(correctChannel.actualCents)}
              </span>
              。
            </div>
            <Field label="实际到账（CAD）">
              <Input
                inputMode="decimal"
                value={correctActual}
                onChange={(event) => setCorrectActual(event.target.value)}
              />
            </Field>
            <Field label="修正原因" hint="至少 3 个字">
              <Textarea
                rows={3}
                placeholder="例如：平台抽成未在小票体现 / 现金清点少 2 加元"
                value={correctReason}
                onChange={(event) => setCorrectReason(event.target.value)}
              />
            </Field>
            {correctError ? (
              <p className="text-[11px] font-medium text-danger">{correctError}</p>
            ) : null}
            <p className="text-[11px] leading-5 text-ink-3">
              修正后会重新计算当日应收、平台费、差额与未归因金额。
            </p>
          </div>
        ) : null}
      </Modal>

      {/* ------------------------------- close modal ----------------------------- */}
      <Modal
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        title={`关账：${formatDate(reconDate)}`}
        footer={
          <div className="flex gap-2.5">
            <Button
              variant="ghost"
              size="lg"
              className="flex-1"
              onClick={() => setCloseOpen(false)}
            >
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={closeMutation.isPending}
              onClick={submitClose}
            >
              提交关账
            </Button>
          </div>
        }
      >
        {reconciliation ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Stat label="应到账" value={formatCad(reconciliation.expectedNetCents)} />
              <Stat
                label="未归因"
                value={formatCad(reconciliation.unexplainedCents)}
                tone={reconciliation.unexplainedCents === 0 ? 'success' : 'danger'}
              />
            </div>
            <Field label="现金实点金额（CAD）" hint="可选，用于核对现金渠道">
              <Input
                inputMode="decimal"
                placeholder="例如 320.50"
                value={countedCash}
                onChange={(event) => setCountedCash(event.target.value)}
              />
            </Field>
            <Field label="关账备注" hint="可选">
              <Input
                placeholder="例如：晚班店长复核"
                value={closeNote}
                onChange={(event) => setCloseNote(event.target.value)}
              />
            </Field>
            {closeError ? (
              <div className="rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>{closeError}</span>
                </div>
                {closeBlockers.length > 0 ? (
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 font-medium">
                    {closeBlockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            <p className="text-[11px] leading-5 text-ink-3">
              只有未归因差额不超过 1 分、现金差额不超过 2 分时才能关账。关账后当天记录不能修改。
            </p>
          </div>
        ) : null}
      </Modal>

      {/* ---------------------------- expense modal ----------------------------- */}
      <Modal
        open={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        title="添加支出"
        footer={
          <div className="flex gap-2.5">
            <Button
              variant="ghost"
              size="lg"
              className="flex-1"
              onClick={() => setExpenseOpen(false)}
            >
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={createExpense.isPending}
              onClick={submitExpense}
            >
              保存支出
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="日期">
            <Input
              type="date"
              value={expenseDate}
              onChange={(event) => setExpenseDate(event.target.value)}
            />
          </Field>
          <Field label="类别">
            <Select
              value={expenseCategory}
              onChange={(event) =>
                setExpenseCategory(event.target.value as ExpenseCategory)
              }
            >
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {EXPENSE_LABELS[category]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="金额（CAD）">
            <Input
              inputMode="decimal"
              placeholder="例如 128.40"
              value={expenseAmount}
              onChange={(event) => setExpenseAmount(event.target.value)}
            />
          </Field>
          <Field label="备注" hint="可选">
            <Textarea
              rows={2}
              placeholder="例如：本周食材补货"
              value={expenseNote}
              onChange={(event) => setExpenseNote(event.target.value)}
            />
          </Field>
          {expenseError ? (
            <p className="text-[11px] font-medium text-danger">{expenseError}</p>
          ) : null}
        </div>
      </Modal>

      {/* ----------------------------- confirmations ---------------------------- */}
      <ConfirmDialog
        open={recomputeConfirm}
        onClose={() => setRecomputeConfirm(false)}
        onConfirm={() => createRecon.mutate()}
        title="重新计算对账"
        confirmLabel="重新计算"
        loading={createRecon.isPending}
        description="重新计算会用当天销售数据覆盖现有对账，已做的手工修正与备注会丢失。"
      />

      <ConfirmDialog
        open={correctConfirm}
        onClose={() => setCorrectConfirm(false)}
        onConfirm={() => {
          if (!reconciliation || !correctChannel) return;
          const correctedActualCents = parseCadInput(correctActual);
          if (correctedActualCents === null) return;
          correctMutation.mutate({
            id: reconciliation.id,
            channel: correctChannel.channel,
            correctedActualCents,
            reason: correctReason.trim(),
          });
        }}
        title="确认修正渠道到账"
        confirmLabel="确认修正"
        loading={correctMutation.isPending}
        description={
          correctChannel ? (
            <>
              将 <strong>{correctChannel.label}</strong> 的实际到账从{' '}
              {formatCad(correctChannel.actualCents)} 改为{' '}
              <strong>{formatCad(parseCadInput(correctActual) ?? 0)}</strong>
              ，原因：{correctReason.trim() || '未填写'}。这会改变当日对账差额。
            </>
          ) : null
        }
      />

      <ConfirmDialog
        open={closeConfirm}
        onClose={() => setCloseConfirm(false)}
        onConfirm={() => {
          if (!reconciliation) return;
          let countedCashCents: number | undefined;
          if (countedCash.trim() !== '') {
            const parsed = parseCadInput(countedCash);
            if (parsed === null) return;
            countedCashCents = parsed;
          }
          closeMutation.mutate({
            id: reconciliation.id,
            ...(countedCashCents !== undefined ? { countedCashCents } : {}),
            ...(closeNote.trim() ? { note: closeNote.trim() } : {}),
          });
        }}
        title="确认关账"
        confirmLabel="确认关账"
        loading={closeMutation.isPending}
        description={
          <>
            将关账 <strong>{reconDate}</strong>
            {countedCash.trim() !== ''
              ? `，现金实点 ${formatCad(parseCadInput(countedCash) ?? 0)}`
              : ''}
            。关账后当天记录不能修改。
          </>
        }
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteExpense.mutate(deleteTarget.id);
        }}
        title="删除支出"
        confirmLabel="删除"
        tone="danger"
        loading={deleteExpense.isPending}
        description={
          deleteTarget ? (
            <>
              将删除 {formatDate(deleteTarget.date)} 的{' '}
              {EXPENSE_LABELS[deleteTarget.category]}支出{' '}
              <strong>{formatCad(deleteTarget.amountCents)}</strong>，删除后经营分析会重新计算。
            </>
          ) : null
        }
      />
    </div>
  );
}

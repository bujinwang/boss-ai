import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReceiptText } from 'lucide-react';
import type { Payable } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import { formatCad, formatDate, formatDateTime, todayIso } from '../../lib/format';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Pill,
  SectionTitle,
  Segmented,
  Select,
  Spinner,
  Stat,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { qk } from './types';
import type { PayablesResponse } from './types';

type PayableStatus = 'unpaid' | 'paid' | 'all';
type PaymentMethod = 'eft' | 'card' | 'cash' | 'other';

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  eft: '银行转账',
  card: '信用卡',
  cash: '现金',
  other: '其他',
};

const STATUS_OPTIONS: { value: PayableStatus; label: string }[] = [
  { value: 'unpaid', label: '未付' },
  { value: 'paid', label: '已付' },
  { value: 'all', label: '全部' },
];

export function PayablesTab({
  storeId,
  canManage,
}: {
  storeId: string;
  canManage: boolean;
}) {
  const [status, setStatus] = useState<PayableStatus>('unpaid');
  const [selected, setSelected] = useState<string[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('eft');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);

  const query = useQuery({
    queryKey: qk.payables(storeId, status),
    queryFn: () =>
      api<PayablesResponse>(`/stores/${storeId}/payables?status=${status}`),
    enabled: Boolean(storeId),
  });

  const payMutation = useMutation({
    mutationFn: (input: { payableIds: string[]; method: PaymentMethod }) =>
      api<{ paid: number }>('/payables/pay', { method: 'POST', body: input }),
    onSuccess: (data) => {
      showToast(`已支付 ${data.paid} 笔应付账款`, 'success');
      void queryClient.invalidateQueries({ queryKey: qk.payablesAll(storeId) });
      setSelected([]);
      setConfirmOpen(false);
    },
    onError: (error) => {
      showToast(errorMessage(error), 'danger');
    },
  });

  const payables = query.data?.payables ?? [];
  const unpaid = payables.filter((payable) => !payable.paidAt);
  const selectedRows = unpaid.filter((payable) => selected.includes(payable.id));
  const totalSelected = selectedRows.reduce(
    (sum, payable) => sum + payable.amountCents,
    0,
  );
  const totalUnpaid = unpaid.reduce((sum, payable) => sum + payable.amountCents, 0);
  const today = todayIso();

  const changeStatus = (next: PayableStatus) => {
    setStatus(next);
    setSelected([]);
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allUnpaidSelected =
    unpaid.length > 0 && unpaid.every((payable) => selected.includes(payable.id));

  const toggleAll = () => {
    setSelected(allUnpaidSelected ? [] : unpaid.map((payable) => payable.id));
  };

  const columns: Column<Payable>[] = [];

  if (canManage && status !== 'paid') {
    columns.push({
      key: 'select',
      header: '',
      render: (payable) =>
        payable.paidAt ? null : (
          <label className="flex h-9 w-9 items-center justify-center">
            <input
              type="checkbox"
              aria-label={`选择 ${payable.supplierName} 的应付`}
              className="h-4 w-4 accent-brand"
              checked={selected.includes(payable.id)}
              onChange={() => toggleSelected(payable.id)}
            />
          </label>
        ),
    });
  }

  columns.push(
    {
      key: 'supplier',
      header: '供应商',
      render: (payable) => (
        <div>
          <div className="font-semibold text-ink">{payable.supplierName}</div>
          <div className="text-[11px] text-ink-3">
            {payable.paidAt ? '已付款' : '未付款'}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      header: '金额',
      align: 'right',
      render: (payable) => (
        <span className="num font-semibold text-ink">
          {formatCad(payable.amountCents)}
        </span>
      ),
    },
    {
      key: 'dueDate',
      header: '到期日',
      render: (payable) => {
        const overdue = !payable.paidAt && payable.dueDate < today;
        return (
          <div>
            <div className="num text-ink">{formatDate(payable.dueDate)}</div>
            {overdue ? (
              <span className="text-[10.5px] font-semibold text-danger">已逾期</span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'discount',
      header: '早付折扣',
      align: 'right',
      render: (payable) =>
        payable.earlyDiscountCents > 0 ? (
          <Pill tone="success">省 {formatCad(payable.earlyDiscountCents)}</Pill>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      key: 'status',
      header: '状态',
      align: 'right',
      render: (payable) =>
        payable.paidAt ? (
          <div className="flex flex-col items-end gap-1">
            <Pill tone="success">已付</Pill>
            <span className="text-[10.5px] text-ink-3">
              {formatDateTime(payable.paidAt)}
            </span>
          </div>
        ) : (
          <Pill tone="warn">未付</Pill>
        ),
    },
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <Stat
          label={status === 'paid' ? '已付记录' : '当前未付合计'}
          value={
            status === 'paid'
              ? `${payables.length} 笔`
              : formatCad(totalUnpaid)
          }
          hint="仅统计当前筛选结果"
        />
        <Stat
          label="已选应付"
          value={`${selectedRows.length} 笔`}
          hint={formatCad(totalSelected)}
          tone={selectedRows.length > 0 ? 'info' : 'default'}
        />
      </div>

      <Card>
        <SectionTitle
          title="应付账款"
          hint="收货后自动生成，按供应商账期到期"
        />
        <div className="mb-3 space-y-2">
          <Segmented
            options={STATUS_OPTIONS}
            value={status}
            onChange={changeStatus}
          />
          {canManage && status !== 'paid' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleAll}
                disabled={unpaid.length === 0}
              >
                {allUnpaidSelected ? '取消全选' : `全选未付（${unpaid.length}）`}
              </Button>
              <Select
                aria-label="付款方式"
                value={method}
                onChange={(event) =>
                  setMethod(event.target.value as PaymentMethod)
                }
                className="h-9 w-32 py-1.5 text-[12.5px]"
              >
                {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
                  (value) => (
                    <option key={value} value={value}>
                      {PAYMENT_METHOD_LABELS[value]}
                    </option>
                  ),
                )}
              </Select>
              <Button
                size="sm"
                onClick={() => setConfirmOpen(true)}
                disabled={selectedRows.length === 0}
                loading={payMutation.isPending}
              >
                支付选中
              </Button>
            </div>
          ) : null}
        </div>

        {query.isLoading ? (
          <Spinner />
        ) : query.isError ? (
          <ErrorState
            message={errorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={payables}
            rowKey={(payable) => payable.id}
            empty={
              <EmptyState
                icon={<ReceiptText size={20} />}
                title={
                  status === 'unpaid'
                    ? '没有未付账款'
                    : status === 'paid'
                      ? '暂无已付记录'
                      : '暂无应付记录'
                }
                hint={
                  status === 'unpaid'
                    ? '采购单收货后会按供应商账期自动生成应付。'
                    : '切换筛选查看其他应付记录。'
                }
                action={
                  status !== 'all' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => changeStatus('all')}
                    >
                      查看全部
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          if (selectedRows.length === 0) return;
          payMutation.mutate({
            payableIds: selectedRows.map((payable) => payable.id),
            method,
          });
        }}
        title="确认支付应付账款"
        description={
          <div className="space-y-1">
            <p>
              将把选中的 {selectedRows.length} 笔应付标记为已支付，合计{' '}
              <span className="font-semibold">{formatCad(totalSelected)}</span>。
            </p>
            <p className="text-ink-3">
              支付方式：{PAYMENT_METHOD_LABELS[method]}。此操作会写入付款时间，无法撤销。
            </p>
          </div>
        }
        confirmLabel="确认支付"
        loading={payMutation.isPending}
      />
    </div>
  );
}

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, Send, ShoppingCart, Trash2, Truck } from 'lucide-react';
import type { PurchaseOrder, Sku, Supplier } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import { formatCad, formatDate } from '../../lib/format';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Pill,
  SectionTitle,
  Select,
  Spinner,
  Stat,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import {
  PO_STATUS_LABELS,
  PO_STATUS_OPTIONS,
  PO_STATUS_TONE,
  centsToInput,
  dollarsToCents,
  formatQty,
  invalidatePurchaseOrders,
  normalizePoStatus,
  parseQuantity,
  qk,
} from './types';
import type {
  PoStatus,
  PurchaseOrdersResponse,
  ReceiveResponse,
  SkusResponse,
  SuppliersResponse,
} from './types';

type StatusFilter = 'all' | PoStatus;

export function PurchaseOrdersTab({
  storeId,
  orgId,
  canManage,
}: {
  storeId: string;
  orgId: string | null;
  canManage: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState<PurchaseOrder | null>(null);
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);

  const ordersQuery = useQuery({
    queryKey: qk.purchaseOrders(storeId, statusFilter),
    queryFn: () =>
      api<PurchaseOrdersResponse>(
        `/stores/${storeId}/purchase-orders${
          statusFilter === 'all' ? '' : `?status=${statusFilter}`
        }`,
      ),
    enabled: Boolean(storeId),
  });
  const suppliersQuery = useQuery({
    queryKey: qk.suppliers(orgId),
    queryFn: () => api<SuppliersResponse>('/suppliers'),
    enabled: Boolean(orgId),
  });
  const skusQuery = useQuery({
    queryKey: qk.skus(storeId),
    queryFn: () => api<SkusResponse>(`/stores/${storeId}/skus`),
    enabled: Boolean(storeId),
  });

  const sendMutation = useMutation({
    mutationFn: (poId: string) =>
      api<{ purchaseOrder: PurchaseOrder }>(`/purchase-orders/${poId}/send`, {
        method: 'POST',
      }),
    onSuccess: () => {
      showToast('采购单已发送', 'success');
      invalidatePurchaseOrders(queryClient, storeId);
      void queryClient.invalidateQueries({ queryKey: qk.forecast(storeId) });
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const orders = ordersQuery.data?.purchaseOrders ?? [];
  const suppliers = suppliersQuery.data?.suppliers ?? [];
  const skus = skusQuery.data?.skus ?? [];
  const canCreate = suppliers.length > 0 && skus.length > 0;

  const columns: Column<PurchaseOrder>[] = [
    {
      key: 'number',
      header: '采购单',
      render: (po) => (
        <div>
          <div className="font-semibold text-ink">{po.number}</div>
          <div className="text-[11px] text-ink-3">{po.lines.length} 行商品</div>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: '供应商',
      render: (po) => <span className="text-ink">{po.supplierName}</span>,
    },
    {
      key: 'status',
      header: '状态',
      render: (po) => {
        const status = normalizePoStatus(po.status);
        return <Pill tone={PO_STATUS_TONE[status]}>{PO_STATUS_LABELS[status]}</Pill>;
      },
    },
    {
      key: 'expectedAt',
      header: '预计到货',
      render: (po) => (
        <span className="text-ink-3">{po.expectedAt ? formatDate(po.expectedAt) : '—'}</span>
      ),
    },
    {
      key: 'total',
      header: '金额',
      align: 'right',
      render: (po) => (
        <span className="num font-semibold text-ink">{formatCad(po.totalCents)}</span>
      ),
    },
    {
      key: 'received',
      header: '收货进度',
      align: 'right',
      render: (po) => {
        const complete = po.lines.filter(
          (line) => line.receivedQty + 1e-9 >= line.qty,
        ).length;
        return (
          <span className="num text-ink-3">
            {complete}/{po.lines.length} 行
          </span>
        );
      },
    },
  ];

  if (canManage) {
    columns.push({
      key: 'actions',
      header: '',
      align: 'right',
      render: (po) => {
        const status = normalizePoStatus(po.status);
        if (status === 'draft') {
          return (
            <Button
              size="sm"
              variant="ghost"
              loading={sendMutation.isPending && sendMutation.variables === po.id}
              onClick={() => sendMutation.mutate(po.id)}
            >
              <Send size={14} />
              发送
            </Button>
          );
        }
        if (status === 'sent' || status === 'partially_received') {
          return (
            <Button size="sm" variant="soft" onClick={() => setReceiveTarget(po)}>
              <Truck size={14} />
              收货
            </Button>
          );
        }
        return <span className="text-[11px] text-ink-3">—</span>;
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Stat label="采购单" value={ordersQuery.data ? String(orders.length) : '—'} hint="当前筛选" />
        <Stat
          label="待发送"
          value={
            ordersQuery.data
              ? String(orders.filter((po) => normalizePoStatus(po.status) === 'draft').length)
              : '—'
          }
          hint="草稿 · 当前筛选"
        />
        <Stat
          label="待收货"
          value={
            ordersQuery.data
              ? String(
                  orders.filter((po) => {
                    const status = normalizePoStatus(po.status);
                    return status === 'sent' || status === 'partially_received';
                  }).length,
                )
              : '—'
          }
          hint="已发送 / 部分收货 · 当前筛选"
        />
      </div>

      <Card>
        <SectionTitle
          title="采购单"
          hint="发送后可登记收货，收货会自动生成应付账款"
          action={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Select
                aria-label="采购单状态筛选"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                className="h-9 w-32 py-1.5 text-[12.5px]"
              >
                <option value="all">全部状态</option>
                {PO_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              {canManage ? (
                <Button
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                  disabled={!canCreate || suppliersQuery.isLoading || skusQuery.isLoading}
                >
                  <Plus size={15} />
                  新建采购单
                </Button>
              ) : null}
            </div>
          }
        />
        {suppliersQuery.isError || skusQuery.isError ? (
          <div className="mb-3 rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[12px] text-danger">
            无法加载供应商或商品：
            {errorMessage(suppliersQuery.error ?? skusQuery.error)}
          </div>
        ) : !canCreate && canManage && !suppliersQuery.isLoading && !skusQuery.isLoading ? (
          <div className="mb-3 rounded-[10px] bg-[#FEF4E4] px-3 py-2 text-[12px] text-[#B97708]">
            {suppliers.length === 0
              ? '请先在「供应商」页新增供应商。'
              : '请先在「库存」页新增商品。'}
          </div>
        ) : null}
        {ordersQuery.isLoading ? (
          <Spinner />
        ) : ordersQuery.isError ? (
          <ErrorState
            message={errorMessage(ordersQuery.error)}
            onRetry={() => void ordersQuery.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={orders}
            rowKey={(po) => po.id}
            empty={
              <EmptyState
                icon={<ShoppingCart size={20} />}
                title={statusFilter === 'all' ? '还没有采购单' : '该状态下没有采购单'}
                hint={
                  statusFilter === 'all'
                    ? '创建采购单并发送给供应商，收货后自动生成应付。'
                    : '切换状态筛选查看其他采购单。'
                }
                action={
                  canManage && canCreate ? (
                    <Button size="sm" onClick={() => setCreateOpen(true)}>
                      新建采购单
                    </Button>
                  ) : statusFilter !== 'all' ? (
                    <Button size="sm" variant="ghost" onClick={() => setStatusFilter('all')}>
                      查看全部
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Card>

      {createOpen && canCreate ? (
        <CreatePurchaseOrderModal
          storeId={storeId}
          suppliers={suppliers}
          skus={skus}
          onClose={() => setCreateOpen(false)}
        />
      ) : null}

      {receiveTarget ? (
        <ReceivePurchaseOrderModal
          key={receiveTarget.id}
          purchaseOrder={receiveTarget}
          onClose={() => setReceiveTarget(null)}
        />
      ) : null}
    </div>
  );
}

interface DraftLine {
  key: string;
  skuId: string;
  qty: string;
  unitCost: string;
}

function newLineKey(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function CreatePurchaseOrderModal({
  storeId,
  suppliers,
  skus,
  onClose,
}: {
  storeId: string;
  suppliers: Supplier[];
  skus: Sku[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [expectedAt, setExpectedAt] = useState('');
  const [taxRatePct, setTaxRatePct] = useState('5');
  const [lines, setLines] = useState<DraftLine[]>(() =>
    skus.length > 0
      ? [
          {
            key: newLineKey(),
            skuId: skus[0].id,
            qty: '1',
            unitCost: centsToInput(skus[0].unitCostCents),
          },
        ]
      : [],
  );
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (body: {
      supplierId: string;
      expectedAt?: string;
      taxRatePct: number;
      lines: { skuId: string; qty: number; unitCostCents: number }[];
    }) =>
      api<{ purchaseOrder: PurchaseOrder }>(`/stores/${storeId}/purchase-orders`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      showToast('采购单已创建', 'success');
      invalidatePurchaseOrders(queryClient, storeId);
      void queryClient.invalidateQueries({ queryKey: qk.forecast(storeId) });
      onClose();
    },
    onError: (error) => {
      const message = errorMessage(error);
      setFormError(message);
      showToast(message, 'danger');
    },
  });

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const addLine = () => {
    const sku = skus[0];
    if (!sku) return;
    setLines((prev) => [
      ...prev,
      {
        key: newLineKey(),
        skuId: sku.id,
        qty: '1',
        unitCost: centsToInput(sku.unitCostCents),
      },
    ]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  };

  const subtotalCents = lines.reduce((sum, line) => {
    const qty = Number(line.qty);
    const cents = dollarsToCents(line.unitCost);
    if (!Number.isFinite(qty) || qty <= 0 || cents === null) return sum;
    return sum + Math.round(qty * cents);
  }, 0);
  const taxRateValue = Number(taxRatePct);
  const safeTaxRate = Number.isFinite(taxRateValue)
    ? Math.min(Math.max(taxRateValue, 0), 30)
    : 0;
  const taxCents = Math.round(subtotalCents * (safeTaxRate / 100));

  const submit = () => {
    setFormError(null);
    if (!supplierId) {
      setFormError('请选择供应商');
      return;
    }
    if (lines.length === 0) {
      setFormError('请至少添加一行商品');
      return;
    }
    const taxRate = Number(taxRatePct);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 30) {
      setFormError('税率需在 0–30% 之间');
      return;
    }
    const payloadLines: { skuId: string; qty: number; unitCostCents: number }[] = [];
    for (const line of lines) {
      if (!line.skuId) {
        setFormError('请选择每一行的商品');
        return;
      }
      const qty = Number(line.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError('采购数量需为大于 0 的数字');
        return;
      }
      const cents = dollarsToCents(line.unitCost);
      if (cents === null) {
        setFormError('采购单价需为不小于 0 的金额');
        return;
      }
      payloadLines.push({ skuId: line.skuId, qty, unitCostCents: cents });
    }
    mutation.mutate({
      supplierId,
      ...(expectedAt ? { expectedAt } : {}),
      taxRatePct: taxRate,
      lines: payloadLines,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="新建采购单"
      wide
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            form="purchase-order-form"
            size="lg"
            className="flex-1"
            loading={mutation.isPending}
          >
            创建采购单
          </Button>
        </div>
      }
    >
      <form
        id="purchase-order-form"
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {formError ? (
          <div className="rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[12px] text-danger">
            {formError}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="供应商">
            <Select
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
            >
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}（账期 {supplier.termsDays} 天）
                </option>
              ))}
            </Select>
          </Field>
          <Field label="预计到货（可选）">
            <Input
              type="date"
              value={expectedAt}
              onChange={(event) => setExpectedAt(event.target.value)}
            />
          </Field>
        </div>
        <Field label="税率（%）" hint="0–30">
          <Input
            type="number"
            min={0}
            max={30}
            step="0.01"
            inputMode="decimal"
            value={taxRatePct}
            onChange={(event) => setTaxRatePct(event.target.value)}
          />
        </Field>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-ink">采购明细</span>
            <Button variant="ghost" size="sm" onClick={addLine}>
              <Plus size={14} />
              添加商品
            </Button>
          </div>
          {lines.map((line, index) => (
            <div
              key={line.key}
              className="space-y-2 rounded-[11px] border border-line p-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-ink-3">
                  明细 {index + 1}
                </span>
                <button
                  type="button"
                  aria-label={`删除明细 ${index + 1}`}
                  onClick={() => removeLine(line.key)}
                  disabled={lines.length <= 1}
                  className="press flex h-8 w-8 items-center justify-center rounded-[9px] text-ink-3 hover:bg-[#FDECEC] hover:text-danger disabled:opacity-40"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <Select
                aria-label={`明细 ${index + 1} 商品`}
                value={line.skuId}
                onChange={(event) => {
                  const nextSku = skus.find((sku) => sku.id === event.target.value);
                  updateLine(line.key, {
                    skuId: event.target.value,
                    unitCost: nextSku
                      ? centsToInput(nextSku.unitCostCents)
                      : line.unitCost,
                  });
                }}
              >
                {skus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.name}（{sku.unit}）
                  </option>
                ))}
              </Select>
              <div className="grid grid-cols-2 gap-2">
                <Field label="数量">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={line.qty}
                    onChange={(event) =>
                      updateLine(line.key, { qty: event.target.value })
                    }
                  />
                </Field>
                <Field label="单价（CAD）">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={line.unitCost}
                    onChange={(event) =>
                      updateLine(line.key, { unitCost: event.target.value })
                    }
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 rounded-[11px] bg-[#FBFAF8] p-3 text-[13px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-3">小计</span>
            <span className="num text-ink">{formatCad(subtotalCents)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-3">税额（{safeTaxRate}%）</span>
            <span className="num text-ink">{formatCad(taxCents)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-line pt-1 font-bold">
            <span>合计</span>
            <span className="num">{formatCad(subtotalCents + taxCents)}</span>
          </div>
          <p className="pt-1 text-[10.5px] text-ink-3">
            合计为本地预估，最终金额以服务器计算为准。
          </p>
        </div>
      </form>
    </Modal>
  );
}

function ReceivePurchaseOrderModal({
  purchaseOrder,
  onClose,
}: {
  purchaseOrder: PurchaseOrder;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      purchaseOrder.lines.map((line) => [
        line.id,
        formatQty(Math.max(0, line.qty - line.receivedQty)),
      ]),
    ),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<ReceiveResponse | null>(null);

  const mutation = useMutation({
    mutationFn: (lines: { lineId: string; receivedQty: number }[]) =>
      api<ReceiveResponse>(`/purchase-orders/${purchaseOrder.id}/receive`, {
        method: 'POST',
        body: { lines },
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries();
      setResult(data);
      showToast('收货已登记，应付已生成', 'success');
    },
    onError: (error) => {
      const message = errorMessage(error);
      setFormError(message);
      showToast(message, 'danger');
    },
  });

  const submit = () => {
    setFormError(null);
    const lines: { lineId: string; receivedQty: number }[] = [];
    for (const line of purchaseOrder.lines) {
      const raw = (values[line.id] ?? '').trim();
      const receivedQty = raw === '' ? 0 : parseQuantity(raw);
      if (receivedQty === null) {
        setFormError(`「${line.skuName}」的收货数量需为不小于 0 的数字`);
        return;
      }
      const remaining = line.qty - line.receivedQty;
      if (receivedQty > remaining + 1e-9) {
        setFormError(`「${line.skuName}」本次收货不能超过未收数量 ${formatQty(remaining)}`);
        return;
      }
      lines.push({ lineId: line.id, receivedQty });
    }
    if (lines.every((line) => line.receivedQty === 0)) {
      setFormError('请至少填写一行收货数量');
      return;
    }
    mutation.mutate(lines);
  };

  const orderedColumns: Column<PurchaseOrder['lines'][number]>[] = [
    {
      key: 'sku',
      header: '商品',
      render: (line) => (
        <div>
          <div className="font-semibold text-ink">{line.skuName}</div>
          <div className="text-[11px] text-ink-3">
            {formatCad(line.unitCostCents)} / {line.unit}
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: '订购',
      align: 'right',
      render: (line) => (
        <span className="num">
          {formatQty(line.qty)} {line.unit}
        </span>
      ),
    },
    {
      key: 'received',
      header: '已收',
      align: 'right',
      render: (line) => (
        <span className="num text-ink-3">{formatQty(line.receivedQty)}</span>
      ),
    },
    {
      key: 'remaining',
      header: '未收',
      align: 'right',
      render: (line) => (
        <span className="num text-ink-3">
          {formatQty(Math.max(0, line.qty - line.receivedQty))}
        </span>
      ),
    },
    {
      key: 'input',
      header: '本次收货',
      align: 'right',
      render: (line) => (
        <Input
          aria-label={`${line.skuName} 本次收货数量`}
          type="number"
          min={0}
          max={line.qty - line.receivedQty}
          step="0.01"
          inputMode="decimal"
          value={values[line.id] ?? ''}
          onChange={(event) =>
            setValues((prev) => ({ ...prev, [line.id]: event.target.value }))
          }
          className="ml-auto h-10 w-24 text-right"
        />
      ),
    },
  ];

  const resultColumns: Column<PurchaseOrder['lines'][number]>[] = [
    {
      key: 'sku',
      header: '商品',
      render: (line) => line.skuName,
    },
    {
      key: 'qty',
      header: '订购',
      align: 'right',
      render: (line) => <span className="num">{formatQty(line.qty)}</span>,
    },
    {
      key: 'received',
      header: '累计已收',
      align: 'right',
      render: (line) => <span className="num">{formatQty(line.receivedQty)}</span>,
    },
    {
      key: 'remaining',
      header: '未收',
      align: 'right',
      render: (line) => (
        <span className="num">
          {formatQty(Math.max(0, line.qty - line.receivedQty))}
        </span>
      ),
    },
  ];

  const status = result ? normalizePoStatus(result.purchaseOrder.status) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={result ? '收货结果' : `收货 · ${purchaseOrder.number}`}
      wide
      footer={
        result ? (
          <Button size="lg" className="w-full" onClick={onClose}>
            完成
          </Button>
        ) : (
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
              取消
            </Button>
            <Button
              type="submit"
              form="receive-form"
              size="lg"
              className="flex-1"
              loading={mutation.isPending}
            >
              确认收货
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-[11px] bg-[#E8F6EF] px-3 py-2.5 text-[12.5px] leading-5 text-success">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            收货已登记，库存已按实收数量增加，并生成了应付账款。
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[11px] border border-line p-3">
              <div className="text-[11px] text-ink-3">采购单状态</div>
              <div className="mt-1">
                {status ? (
                  <Pill tone={PO_STATUS_TONE[status]}>{PO_STATUS_LABELS[status]}</Pill>
                ) : null}
              </div>
            </div>
            <div className="rounded-[11px] border border-line p-3">
              <div className="text-[11px] text-ink-3">本次收货差异</div>
              <div className="mt-1">
                <Pill tone={result.receipt.varianceCents === 0 ? 'success' : 'warn'}>
                  {result.receipt.varianceCents === 0
                    ? '无差异'
                    : `${result.receipt.varianceCents > 0 ? '多收' : '少收'} ${formatCad(
                        Math.abs(result.receipt.varianceCents),
                      )}`}
                </Pill>
              </div>
            </div>
          </div>
          <div className="rounded-[11px] border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[12.5px] font-semibold text-ink">已生成应付</div>
              <span className="num text-[15px] font-bold text-ink">
                {formatCad(result.payable.amountCents)}
              </span>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2 text-[11.5px] text-ink-3">
              <span>到期日：{formatDate(result.payable.dueDate)}</span>
              <span>
                早付折扣：{formatCad(result.payable.earlyDiscountCents)}
              </span>
              <span className="col-span-2">供应商：{result.payable.supplierName}</span>
            </div>
          </div>
          <DataTable
            columns={resultColumns}
            rows={result.purchaseOrder.lines}
            rowKey={(line) => line.id}
          />
        </div>
      ) : (
        <form
          id="receive-form"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="rounded-[10px] bg-[#FBFAF8] px-3 py-2 text-[12px] leading-5 text-ink-3">
            默认填入每行未收数量；可调整本次实收数量，差异会记录在收货单中并计入应付金额。
          </div>
          {formError ? (
            <div className="rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[12px] text-danger">
              {formError}
            </div>
          ) : null}
          <DataTable
            columns={orderedColumns}
            rows={purchaseOrder.lines}
            rowKey={(line) => line.id}
            empty={<div className="py-4 text-small text-ink-3">该采购单没有明细。</div>}
          />
        </form>
      )}
    </Modal>
  );
}

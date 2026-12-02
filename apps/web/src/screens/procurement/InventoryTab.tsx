import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Sku } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import { formatCad, formatDate } from '../../lib/format';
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
  Pill,
  SectionTitle,
  Select,
  Spinner,
  Stat,
  cls,
} from '../../components/ui';
import type { Column, Tone } from '../../components/ui';
import {
  SKU_CATEGORY_LABELS,
  SKU_CATEGORY_OPTIONS,
  centsToInput,
  dollarsToCents,
  formatQty,
  invalidateInventory,
  parseQuantity,
  qk,
} from './types';
import type {
  AlertsResponse,
  ForecastResponse,
  ForecastRow,
  InventoryAlert,
  InventoryCountResponse,
  InventoryVariance,
  SkusResponse,
  SkuCategory,
} from './types';

const ALERT_TONE: Record<InventoryAlert['severity'], Tone> = {
  danger: 'danger',
  warning: 'warn',
  info: 'info',
};

const ALERT_LABEL: Record<InventoryAlert['severity'], string> = {
  danger: '紧急',
  warning: '注意',
  info: '提示',
};

export function InventoryTab({
  storeId,
  canManage,
}: {
  storeId: string;
  canManage: boolean;
}) {
  const [skuModal, setSkuModal] = useState<{ sku: Sku | null } | null>(null);
  const [countOpen, setCountOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Sku | null>(null);

  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);

  const skusQuery = useQuery({
    queryKey: qk.skus(storeId),
    queryFn: () => api<SkusResponse>(`/stores/${storeId}/skus`),
    enabled: Boolean(storeId),
  });
  const alertsQuery = useQuery({
    queryKey: qk.alerts(storeId),
    queryFn: () => api<AlertsResponse>(`/stores/${storeId}/inventory/alerts`),
    enabled: Boolean(storeId) && canManage,
  });
  const forecastQuery = useQuery({
    queryKey: qk.forecast(storeId),
    queryFn: () => api<ForecastResponse>(`/stores/${storeId}/procurement/forecast`),
    enabled: Boolean(storeId) && canManage,
  });

  const deactivate = useMutation({
    mutationFn: (skuId: string) =>
      api<{ ok: true }>(`/stores/${storeId}/skus/${skuId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('商品已停用', 'success');
      invalidateInventory(queryClient, storeId);
      setDeactivateTarget(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const skus = skusQuery.data?.skus ?? [];
  const alerts = alertsQuery.data?.alerts ?? [];
  const forecast = forecastQuery.data?.forecast ?? [];
  const needsReorderCount = forecast.filter((row) => row.needsReorder).length;

  const skuColumns: Column<Sku>[] = [
    {
      key: 'name',
      header: '商品',
      render: (sku) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{sku.name}</div>
          <div className="text-[11px] text-ink-3">
            {SKU_CATEGORY_LABELS[sku.category] ?? sku.category} · {sku.unit}
          </div>
        </div>
      ),
    },
    {
      key: 'onHand',
      header: '当前库存',
      align: 'right',
      render: (sku) => (
        <div className="flex flex-col items-end gap-1">
          <span className="num font-semibold">
            {formatQty(sku.onHand)} {sku.unit}
          </span>
          {sku.onHand <= 0 ? (
            <Pill tone="danger">缺货</Pill>
          ) : sku.onHand <= sku.safetyStock ? (
            <Pill tone="warn">低于安全库存</Pill>
          ) : null}
        </div>
      ),
    },
    {
      key: 'safetyStock',
      header: '安全库存',
      align: 'right',
      render: (sku) => (
        <span className="num text-ink-3">
          {formatQty(sku.safetyStock)} {sku.unit}
        </span>
      ),
    },
    {
      key: 'unitCost',
      header: '单位成本',
      align: 'right',
      render: (sku) => <span className="num">{formatCad(sku.unitCostCents)}</span>,
    },
    {
      key: 'dailyUsage',
      header: '日均用量',
      align: 'right',
      render: (sku) => <span className="num text-ink-3">{formatQty(sku.dailyUsage)}</span>,
    },
    {
      key: 'expiryDate',
      header: '有效期',
      render: (sku) => (
        <span className="text-ink-3">{sku.expiryDate ? formatDate(sku.expiryDate) : '—'}</span>
      ),
    },
  ];

  if (canManage) {
    skuColumns.push({
      key: 'actions',
      header: '',
      align: 'right',
      render: (sku) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            aria-label={`编辑 ${sku.name}`}
            onClick={() => setSkuModal({ sku })}
            className="press flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-[#F1F0EC] hover:text-ink"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            aria-label={`停用 ${sku.name}`}
            onClick={() => setDeactivateTarget(sku)}
            className="press flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-[#FDECEC] hover:text-danger"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ),
    });
  }

  const forecastColumns: Column<ForecastRow>[] = [
    {
      key: 'name',
      header: '商品',
      render: (row) => (
        <div>
          <div className="font-semibold text-ink">{row.name}</div>
          <div className="text-[11px] text-ink-3">{row.unit}</div>
        </div>
      ),
    },
    {
      key: 'onHand',
      header: '现有库存',
      align: 'right',
      render: (row) => (
        <span className="num">
          {formatQty(row.onHand)} / 安全 {formatQty(row.safetyStock)}
        </span>
      ),
    },
    {
      key: 'dailyForecast',
      header: '日均用量',
      align: 'right',
      render: (row) => <span className="num">{formatQty(row.dailyForecast)}</span>,
    },
    {
      key: 'cover',
      header: '可售天数',
      align: 'right',
      render: (row) => (
        <span className="num">
          {row.projectedDaysOfCover === null
            ? '—'
            : `${formatQty(row.projectedDaysOfCover)} 天`}
        </span>
      ),
    },
    {
      key: 'needsReorder',
      header: '补货状态',
      render: (row) =>
        row.needsReorder ? <Pill tone="warn">需补货</Pill> : <Pill tone="success">充足</Pill>,
    },
    {
      key: 'reorder',
      header: '建议补货',
      align: 'right',
      render: (row) =>
        row.needsReorder ? (
          <Pill tone="warn">
            {formatQty(row.suggestedQuantity)} {row.unit}
          </Pill>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      key: 'expiry',
      header: '临期',
      render: (row) => <ExpiryPill row={row} />,
    },
    {
      key: 'reason',
      header: '依据',
      render: (row) => (
        <span className="block max-w-[240px] text-[11.5px] leading-4 text-ink-3">
          {row.reason}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Stat
          label="在售商品"
          value={skusQuery.data ? String(skus.length) : '—'}
          hint="当前门店"
        />
        <Stat
          label="库存提醒"
          value={alertsQuery.data && canManage ? String(alerts.length) : canManage ? '—' : '仅店长可见'}
          tone={alerts.length > 0 ? 'warn' : 'default'}
          hint="缺货 / 低库存 / 临期"
        />
        <Stat
          label="需补货"
          value={
            forecastQuery.data && canManage
              ? String(needsReorderCount)
              : canManage
                ? '—'
                : '仅店长可见'
          }
          tone={needsReorderCount > 0 ? 'warn' : 'default'}
          hint="按日均用量预测"
        />
      </div>

      {canManage ? (
        <Card>
          <SectionTitle
            title="库存与临期提醒"
            hint="缺货、低于安全库存和临期商品"
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void alertsQuery.refetch()}
                disabled={alertsQuery.isFetching}
              >
                刷新
              </Button>
            }
          />
          {alertsQuery.isLoading ? (
            <Spinner />
          ) : alertsQuery.isError ? (
            <ErrorState
              message={errorMessage(alertsQuery.error)}
              onRetry={() => void alertsQuery.refetch()}
            />
          ) : alerts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-[11px] bg-[#F7F6F3] px-3 py-2.5 text-small text-ink-3">
              <CheckCircle2 size={16} className="shrink-0 text-success" />
              当前没有缺货、低库存或临期提醒。
            </div>
          ) : (
            <div className="space-y-2">
              {alerts.map((alert, index) => (
                <div
                  key={`${alert.code}-${alert.skuId ?? index}`}
                  className="flex items-start justify-between gap-3 rounded-[11px] border border-line px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <AlertTriangle
                      size={15}
                      className={cls(
                        'mt-0.5 shrink-0',
                        alert.severity === 'danger' ? 'text-danger' : 'text-[#B97708]',
                      )}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-ink">{alert.title}</div>
                      <div className="text-small text-ink-3">{alert.detail}</div>
                    </div>
                  </div>
                  <Pill tone={ALERT_TONE[alert.severity]}>{ALERT_LABEL[alert.severity]}</Pill>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {canManage ? (
        <Card>
          <SectionTitle
            title="补货预测"
            hint="按日均用量、安全库存与在途采购计算"
          />
          {forecastQuery.isLoading ? (
            <Spinner />
          ) : forecastQuery.isError ? (
            <ErrorState
              message={errorMessage(forecastQuery.error)}
              onRetry={() => void forecastQuery.refetch()}
            />
          ) : (
            <DataTable
              columns={forecastColumns}
              rows={forecast}
              rowKey={(row) => row.skuId}
              empty={
                <EmptyState
                  icon={<Boxes size={20} />}
                  title="还没有可预测的商品"
                  hint="新增商品并填写日均用量后，这里会给出补货建议。"
                />
              }
            />
          )}
        </Card>
      ) : null}

      <Card>
        <SectionTitle
          title="商品库存"
          hint="商品、库存数量与单位成本"
          action={
            canManage ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setCountOpen(true)}
                  disabled={skus.length === 0}
                >
                  <ClipboardCheck size={15} />
                  盘点
                </Button>
                <Button size="sm" onClick={() => setSkuModal({ sku: null })}>
                  <Plus size={15} />
                  新增商品
                </Button>
              </div>
            ) : undefined
          }
        />
        {skusQuery.isLoading ? (
          <Spinner />
        ) : skusQuery.isError ? (
          <ErrorState
            message={errorMessage(skusQuery.error)}
            onRetry={() => void skusQuery.refetch()}
          />
        ) : (
          <DataTable
            columns={skuColumns}
            rows={skus}
            rowKey={(sku) => sku.id}
            empty={
              <EmptyState
                icon={<Boxes size={20} />}
                title="还没有商品"
                hint="添加商品后即可盘点库存、预测补货并创建采购单。"
                action={
                  canManage ? (
                    <Button size="sm" onClick={() => setSkuModal({ sku: null })}>
                      新增商品
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Card>

      {skuModal ? (
        <SkuModal
          key={skuModal.sku?.id ?? 'new'}
          storeId={storeId}
          sku={skuModal.sku}
          onClose={() => setSkuModal(null)}
        />
      ) : null}

      {countOpen ? (
        <CountModal storeId={storeId} skus={skus} onClose={() => setCountOpen(false)} />
      ) : null}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (deactivateTarget) deactivate.mutate(deactivateTarget.id);
        }}
        title="停用商品"
        description={
          <div>
            停用 <span className="font-semibold">{deactivateTarget?.name}</span>{' '}
            后，该商品将从库存与采购选择中移除；历史采购单、盘点与应付记录会保留。
          </div>
        }
        confirmLabel="停用"
        tone="danger"
        loading={deactivate.isPending}
      />
    </div>
  );
}

function ExpiryPill({ row }: { row: ForecastRow }) {
  if (!row.expiry || row.expiry.level === 'ok') {
    return <span className="text-ink-3">—</span>;
  }
  const tone: Tone = row.expiry.level === 'critical' ? 'danger' : 'warn';
  const label =
    row.expiry.daysLeft === null
      ? '临期'
      : row.expiry.daysLeft <= 0
        ? '已到期'
        : `${row.expiry.daysLeft} 天`;
  return <Pill tone={tone}>{label}</Pill>;
}

function SkuModal({
  storeId,
  sku,
  onClose,
}: {
  storeId: string;
  sku: Sku | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);
  const [name, setName] = useState(sku?.name ?? '');
  const [category, setCategory] = useState<SkuCategory>(sku?.category ?? 'ingredient');
  const [unit, setUnit] = useState(sku?.unit ?? '');
  const [onHand, setOnHand] = useState(sku ? formatQty(sku.onHand) : '0');
  const [safetyStock, setSafetyStock] = useState(sku ? formatQty(sku.safetyStock) : '0');
  const [unitCost, setUnitCost] = useState(sku ? centsToInput(sku.unitCostCents) : '0.00');
  const [dailyUsage, setDailyUsage] = useState(sku ? formatQty(sku.dailyUsage) : '0');
  const [expiryDate, setExpiryDate] = useState(sku?.expiryDate ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      sku
        ? api<{ sku: Sku }>(`/stores/${storeId}/skus/${sku.id}`, { method: 'PATCH', body })
        : api<{ sku: Sku }>(`/stores/${storeId}/skus`, { method: 'POST', body }),
    onSuccess: () => {
      showToast(sku ? '商品已更新' : '商品已创建', 'success');
      invalidateInventory(queryClient, storeId);
      onClose();
    },
    onError: (error) => {
      const message = errorMessage(error);
      setFormError(message);
      showToast(message, 'danger');
    },
  });

  const submit = () => {
    setFormError(null);
    if (!name.trim()) {
      setFormError('请填写商品名称');
      return;
    }
    if (!unit.trim()) {
      setFormError('请填写计量单位');
      return;
    }
    const onHandValue = parseQuantity(onHand);
    const safetyValue = parseQuantity(safetyStock);
    const dailyValue = parseQuantity(dailyUsage);
    if (onHandValue === null || safetyValue === null || dailyValue === null) {
      setFormError('库存与用量需为不小于 0 的数字');
      return;
    }
    const unitCostCents = dollarsToCents(unitCost);
    if (unitCostCents === null) {
      setFormError('单位成本需为不小于 0 的金额');
      return;
    }
    mutation.mutate({
      name: name.trim(),
      category,
      unit: unit.trim(),
      onHand: onHandValue,
      safetyStock: safetyValue,
      unitCostCents,
      dailyUsage: dailyValue,
      expiryDate: expiryDate ? expiryDate : null,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={sku ? '编辑商品' : '新增商品'}
      wide
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            form="sku-form"
            size="lg"
            className="flex-1"
            loading={mutation.isPending}
          >
            保存
          </Button>
        </div>
      }
    >
      <form
        id="sku-form"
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
        <Field label="商品名称">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如 牛肉"
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="分类">
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value as SkuCategory)}
            >
              {SKU_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="计量单位">
            <Input
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
              placeholder="kg / 箱 / 个"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="当前库存">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={onHand}
              onChange={(event) => setOnHand(event.target.value)}
            />
          </Field>
          <Field label="安全库存">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={safetyStock}
              onChange={(event) => setSafetyStock(event.target.value)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="单位成本（CAD）" hint="加元">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={unitCost}
              onChange={(event) => setUnitCost(event.target.value)}
            />
          </Field>
          <Field label="日均用量">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={dailyUsage}
              onChange={(event) => setDailyUsage(event.target.value)}
            />
          </Field>
        </div>
        <Field label="有效期（可选）">
          <Input
            type="date"
            value={expiryDate}
            onChange={(event) => setExpiryDate(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function CountModal({
  storeId,
  skus,
  onClose,
}: {
  storeId: string;
  skus: Sku[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(skus.map((sku) => [sku.id, ''])),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<InventoryCountResponse | null>(null);

  const mutation = useMutation({
    mutationFn: (lines: { skuId: string; countedQty: number }[]) =>
      api<InventoryCountResponse>(`/stores/${storeId}/inventory-counts`, {
        method: 'POST',
        body: { lines },
      }),
    onSuccess: (data) => {
      invalidateInventory(queryClient, storeId);
      setResult(data);
      showToast('盘点已保存，库存已更新', 'success');
    },
    onError: (error) => {
      const message = errorMessage(error);
      setFormError(message);
      showToast(message, 'danger');
    },
  });

  const fillWithOnHand = () => {
    setValues(Object.fromEntries(skus.map((sku) => [sku.id, formatQty(sku.onHand)])));
  };

  const submit = () => {
    setFormError(null);
    const lines: { skuId: string; countedQty: number }[] = [];
    for (const sku of skus) {
      const raw = (values[sku.id] ?? '').trim();
      if (!raw) continue;
      const counted = parseQuantity(raw);
      if (counted === null) {
        setFormError(`「${sku.name}」的实盘数量需为不小于 0 的数字`);
        return;
      }
      lines.push({ skuId: sku.id, countedQty: counted });
    }
    if (lines.length === 0) {
      setFormError('请至少填写一个商品的实盘数量');
      return;
    }
    mutation.mutate(lines);
  };

  const countColumns: Column<Sku>[] = [
    {
      key: 'name',
      header: '商品',
      render: (sku) => (
        <div>
          <div className="font-semibold text-ink">{sku.name}</div>
          <div className="text-[11px] text-ink-3">{sku.unit}</div>
        </div>
      ),
    },
    {
      key: 'onHand',
      header: '账面库存',
      align: 'right',
      render: (sku) => (
        <span className="num text-ink-3">
          {formatQty(sku.onHand)} {sku.unit}
        </span>
      ),
    },
    {
      key: 'counted',
      header: '实盘数量',
      align: 'right',
      render: (sku) => (
        <Input
          aria-label={`${sku.name} 实盘数量`}
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          placeholder={formatQty(sku.onHand)}
          value={values[sku.id] ?? ''}
          onChange={(event) =>
            setValues((prev) => ({ ...prev, [sku.id]: event.target.value }))
          }
          className="ml-auto h-10 w-28 text-right"
        />
      ),
    },
  ];

  const varianceColumns: Column<InventoryVariance>[] = [
    { key: 'name', header: '商品', render: (row) => row.skuName },
    {
      key: 'previous',
      header: '账面库存',
      align: 'right',
      render: (row) => <span className="num">{formatQty(row.previousQty)}</span>,
    },
    {
      key: 'counted',
      header: '实盘数量',
      align: 'right',
      render: (row) => <span className="num">{formatQty(row.countedQty)}</span>,
    },
    {
      key: 'variance',
      header: '差异',
      align: 'right',
      render: (row) => (
        <span
          className={cls(
            'num font-semibold',
            row.varianceQty > 0
              ? 'text-success'
              : row.varianceQty < 0
                ? 'text-danger'
                : 'text-ink-3',
          )}
        >
          {row.varianceQty > 0 ? '+' : ''}
          {formatQty(row.varianceQty)}
        </span>
      ),
    },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title={result ? '盘点结果' : '库存盘点'}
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
              form="inventory-count-form"
              size="lg"
              className="flex-1"
              loading={mutation.isPending}
            >
              保存盘点
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-[11px] bg-[#E8F6EF] px-3 py-2.5 text-[12.5px] leading-5 text-success">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            盘点已保存，实盘数量已写入库存。以下为账面与实盘的差异。
          </div>
          <DataTable
            columns={varianceColumns}
            rows={result.variances}
            rowKey={(row) => row.skuId}
            empty={<div className="py-4 text-small text-ink-3">本次没有差异。</div>}
          />
        </div>
      ) : (
        <form
          id="inventory-count-form"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-small text-ink-3">
              只填写实际清点过的商品；留空的行不会计入本次盘点。
            </p>
            <Button variant="ghost" size="sm" onClick={fillWithOnHand}>
              全部按账面填入
            </Button>
          </div>
          {formError ? (
            <div className="rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[12px] text-danger">
              {formError}
            </div>
          ) : null}
          <DataTable
            columns={countColumns}
            rows={skus}
            rowKey={(sku) => sku.id}
            empty={<div className="py-4 text-small text-ink-3">还没有商品可盘点。</div>}
          />
        </form>
      )}
    </Modal>
  );
}

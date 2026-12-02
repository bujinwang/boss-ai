import type { QueryClient } from '@tanstack/react-query';
import type { Payable, PurchaseOrder, Sku, Supplier } from '@bossai/shared';
import type { Tone } from '../../components/ui';

export interface SkusResponse {
  skus: Sku[];
}

export interface SuppliersResponse {
  suppliers: Supplier[];
}

export interface PurchaseOrdersResponse {
  purchaseOrders: PurchaseOrder[];
}

export interface PayablesResponse {
  payables: Payable[];
}

export interface InventoryAlert {
  severity: 'info' | 'warning' | 'danger';
  code: string;
  title: string;
  detail: string;
  skuId?: string;
}

export interface AlertsResponse {
  alerts: InventoryAlert[];
}

export interface ForecastExpiry {
  level: 'ok' | 'watch' | 'critical';
  daysLeft: number | null;
  message: string;
}

export interface ForecastRow {
  skuId: string;
  name: string;
  unit: string;
  onHand: number;
  safetyStock: number;
  dailyForecast: number;
  projectedDaysOfCover: number | null;
  needsReorder: boolean;
  suggestedQuantity: number;
  reason: string;
  expiry: ForecastExpiry;
}

export interface ForecastResponse {
  forecast: ForecastRow[];
}

export interface InventoryCountLineResult {
  skuId: string;
  countedQty: number;
  note?: string;
  skuName: string;
  expectedQty: number;
  varianceQty: number;
}

export interface InventoryVariance {
  skuId: string;
  skuName: string;
  previousQty: number;
  countedQty: number;
  varianceQty: number;
}

export interface InventoryCountResponse {
  count: {
    id: string;
    storeId: string;
    countedAt: string;
    countedBy: string;
    lines: InventoryCountLineResult[];
  };
  variances: InventoryVariance[];
}

export interface ReceiptSummary {
  id: string;
  purchaseOrderId: string;
  receivedAt: string;
  receivedBy: string | null;
  lines: { lineId: string; receivedQty: number; note?: string }[];
  varianceCents: number;
  photoFileId: string | null;
}

export interface ReceiveResponse {
  purchaseOrder: PurchaseOrder;
  receipt: ReceiptSummary;
  payable: Payable;
}

export type SkuCategory = Sku['category'];

export const SKU_CATEGORY_OPTIONS: { value: SkuCategory; label: string }[] = [
  { value: 'ingredient', label: '原料' },
  { value: 'packaging', label: '包装' },
  { value: 'supply', label: '耗材' },
];

export const SKU_CATEGORY_LABELS: Record<SkuCategory, string> = {
  ingredient: '原料',
  packaging: '包装',
  supply: '耗材',
};

export type PoStatus =
  | 'draft'
  | 'sent'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export const PO_STATUS_OPTIONS: { value: PoStatus; label: string }[] = [
  { value: 'draft', label: '草稿' },
  { value: 'sent', label: '已发送' },
  { value: 'partially_received', label: '部分收货' },
  { value: 'received', label: '已收货' },
  { value: 'cancelled', label: '已取消' },
];

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  draft: '草稿',
  sent: '已发送',
  partially_received: '部分收货',
  received: '已收货',
  cancelled: '已取消',
};

export const PO_STATUS_TONE: Record<PoStatus, Tone> = {
  draft: 'default',
  sent: 'info',
  partially_received: 'warn',
  received: 'success',
  cancelled: 'danger',
};

export function normalizePoStatus(value: string): PoStatus {
  switch (value) {
    case 'sent':
    case 'partially_received':
    case 'received':
    case 'cancelled':
      return value;
    default:
      return 'draft';
  }
}

export const qk = {
  skus: (storeId: string) => ['skus', storeId] as const,
  alerts: (storeId: string) => ['inventory-alerts', storeId] as const,
  forecast: (storeId: string) => ['procurement-forecast', storeId] as const,
  suppliers: (orgId: string | null) => ['suppliers', orgId] as const,
  purchaseOrders: (storeId: string, status: string) =>
    ['purchase-orders', storeId, status] as const,
  purchaseOrdersAll: (storeId: string) => ['purchase-orders', storeId] as const,
  payables: (storeId: string, status: string) => ['payables', storeId, status] as const,
  payablesAll: (storeId: string) => ['payables', storeId] as const,
};

export function invalidateInventory(queryClient: QueryClient, storeId: string): void {
  void queryClient.invalidateQueries({ queryKey: qk.skus(storeId) });
  void queryClient.invalidateQueries({ queryKey: qk.alerts(storeId) });
  void queryClient.invalidateQueries({ queryKey: qk.forecast(storeId) });
}

export function invalidatePurchaseOrders(queryClient: QueryClient, storeId: string): void {
  void queryClient.invalidateQueries({ queryKey: qk.purchaseOrdersAll(storeId) });
}

export function invalidatePayables(queryClient: QueryClient, storeId: string): void {
  void queryClient.invalidateQueries({ queryKey: qk.payablesAll(storeId) });
}

/** Convert integer CAD cents into a dollars input value. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Parse a CAD dollars input into integer cents, or null when invalid. */
export function dollarsToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

/** Parse a non-negative quantity, or null when invalid. */
export function parseQuantity(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

/** Render a quantity without noisy trailing zeros. */
export function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

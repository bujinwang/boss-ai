export type Role = 'boss' | 'manager' | 'staff';
export type Tone = 'default' | 'success' | 'warn' | 'danger' | 'info';

export interface Store {
  id: string;
  name: string;
  short: string;
  city: string;
  address: string;
  manager: string;
  todayRevenue: number;
  yesterdayRevenue: number;
  cash: number;
  platformFees: number;
  staffCount: number;
  lossRate: number;
  laborEfficiency: number;
  badReviews: number;
}

export interface Staff {
  id: string;
  name: string;
  role: '店长' | '员工';
  storeId: string;
  certifications: string[];
  availability: string;
  weeklyHours: number;
  hourlyWage: number;
}

export type SkuCategory = '原料' | '包材' | '耗材';

export interface SKU {
  id: string;
  storeId: string;
  name: string;
  category: SkuCategory;
  unit: string;
  onHand: number;
  safetyStock: number;
  unitCost: number;
  dailyUsage: number;
  expiryDate?: string;
}

export interface PurchaseItem {
  skuId: string;
  name: string;
  qty: number;
  unit: string;
  unitCost: number;
}

export interface Order {
  id: string;
  supplier: string;
  storeId: string;
  items: PurchaseItem[];
  total: number;
  dueDate: string;
  paid: boolean;
  earlyPayDiscount: number;
}

export type ShiftStatus = 'confirmed' | 'swap-pending' | 'open' | 'done';

export interface Shift {
  id: string;
  storeId: string;
  staffId: string;
  date: string;
  start: string;
  end: string;
  status: ShiftStatus;
  conflict?: string;
}

export interface ChatMessage {
  id: string;
  storeId: string;
  from: string;
  text: string;
  at: string;
  todo?: string;
}

export interface StaffTask {
  id: string;
  storeId: string;
  title: string;
  assignee: string;
  due: string;
  done: boolean;
  kind: '备料' | '清洁' | '盘点' | '临期';
}

export interface SettlementRow {
  channel: string;
  receivable: number;
  received: number;
  note: string;
  fixed?: boolean;
  tone?: Tone;
}

export interface WeeklyMetric {
  label: string;
  value: string;
  delta?: string;
  tone?: Tone;
}

/* ---------- AI result cards ---------- */

export interface KpiItem {
  label: string;
  value: string;
  tone?: Tone;
  hint?: string;
}

export interface AlertItem {
  severity: 'success' | 'warn' | 'danger' | 'info';
  title: string;
  detail?: string;
}

export interface TableCellValue {
  text: string;
  tone?: Tone;
}
export type TableCell = string | TableCellValue;

export interface ScheduleShiftView {
  staff: string;
  time: string;
  role?: string;
  conflict?: boolean;
  resolved?: boolean;
}

export interface ScheduleDayView {
  date: string;
  label: string;
  shifts: ScheduleShiftView[];
}

export interface StepItem {
  title: string;
  detail: string;
  status: 'done' | 'active' | 'todo';
}

export interface PayableItem {
  supplier: string;
  amount: string;
  due: string;
  discount?: string;
  paid?: boolean;
}

export interface DiffItem {
  label: string;
  amount: string;
  explain: string;
  fixed?: boolean;
}

export type ResultCard =
  | { kind: 'kpis'; items: KpiItem[] }
  | { kind: 'alerts'; title?: string; items: AlertItem[] }
  | {
      kind: 'table';
      title?: string;
      columns: string[];
      rows: TableCell[][];
      note?: string;
    }
  | {
      kind: 'compare';
      title?: string;
      columns: string[];
      rows: { name: string; values: TableCell[]; highlight?: boolean }[];
      note?: string;
    }
  | { kind: 'schedule'; title?: string; days: ScheduleDayView[]; note?: string }
  | { kind: 'steps'; title?: string; steps: StepItem[] }
  | { kind: 'payables'; title?: string; items: PayableItem[]; total: string; note?: string }
  | {
      kind: 'diff';
      title?: string;
      receivable: string;
      received: string;
      delta: string;
      items: DiffItem[];
      note?: string;
    }
  | { kind: 'bullets'; title?: string; items: string[] }
  | { kind: 'quote'; title?: string; text: string; sub?: string };

export type ActionEffect =
  | 'schedule-apply'
  | 'notify'
  | 'swap-approve'
  | 'payment'
  | 'receive-order'
  | 'purchase-order'
  | 'tasks-assign'
  | 'generic';

export interface FlowAction {
  id: string;
  label: string;
  tone?: 'primary' | 'success' | 'ghost';
  kind: 'confirm' | 'navigate';
  to?: string;
  confirmTitle?: string;
  confirmLines?: string[];
  effect?: ActionEffect;
  effectData?: Record<string, unknown>;
  toast?: string;
}

export interface FlowResult {
  id: string;
  command: string;
  title: string;
  thinking: string[];
  speech: string;
  cards: ResultCard[];
  actions?: FlowAction[];
  route?: string;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  result?: FlowResult;
}

export interface HistoryEntry {
  id: string;
  at: number;
  command: string;
  title: string;
  effect?: string;
}

export interface PendingAction {
  action: FlowAction;
  flowTitle: string;
}

export interface QuickCommand {
  id: string;
  label: string;
  command: string;
  icon: string;
}

import type { ShiftStatus, SwapStatus, TaskKind } from '@bossai/shared';
import type { Tone } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api';

export const SHIFT_STATUS_META: Record<ShiftStatus, { label: string; tone: Tone }> = {
  draft: { label: '待发布', tone: 'default' },
  published: { label: '已发布', tone: 'success' },
  swap_pending: { label: '换班处理中', tone: 'warn' },
  completed: { label: '已完成', tone: 'info' },
  cancelled: { label: '已取消', tone: 'danger' },
};

export const SWAP_STATUS_META: Record<SwapStatus, { label: string; tone: Tone }> = {
  pending: { label: '待店长处理', tone: 'warn' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已拒绝', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'default' },
};

export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  prep: '备料',
  cleaning: '清洁',
  count: '盘点',
  expiry: '效期检查',
  other: '其他',
};

export const TASK_KIND_TONES: Record<TaskKind, Tone> = {
  prep: 'info',
  cleaning: 'default',
  count: 'warn',
  expiry: 'danger',
  other: 'default',
};

export const CONFLICT_LABELS: Record<string, string> = {
  OVERLAP: '时间重叠',
  OUTSIDE_AVAILABILITY: '超出可上班时间',
  MISSING_CERTIFICATION: '缺少资质',
  INSUFFICIENT_REST: '休息不足',
  DAILY_OVERTIME: '日加班',
  WEEKLY_OVERTIME: '周加班',
  EXCESSIVE_WEEKLY_HOURS: '周工时过长',
  EXCESSIVE_CONSECUTIVE_DAYS: '连续上班过多',
  MINOR_HOURS: '未成年工时段限制',
  INVALID_TIME_RANGE: '时间无效',
};

export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  shift_published: '排班已发布',
  shift_updated: '班次变更',
  shift_assigned: '新班次',
  swap_request: '换班申请',
  swap_decision: '换班结果',
  task_assigned: '新任务',
  task_due: '任务到期',
  payroll: '工资单',
  payroll_approved: '工资单已批准',
  low_stock: '库存预警',
  tax_reminder: '税务提醒',
  chat: '新消息',
};

export function conflictLabel(code: string): string {
  return CONFLICT_LABELS[code] ?? code;
}

export function notificationTypeLabel(type: string): string {
  return NOTIFICATION_TYPE_LABELS[type] ?? type;
}

export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export function queryErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return '你没有权限查看该门店的数据，请联系店长。';
    if (error.status === 404) return '门店或数据不存在，请切换门店后重试。';
    return error.message;
  }
  return errorMessage(error);
}

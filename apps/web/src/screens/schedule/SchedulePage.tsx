import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { WEEKDAYS, WEEKDAY_LABELS } from '@bossai/shared';
import type {
  AvailabilityWindow,
  GeneratedShift,
  ScheduleDemand,
  Shift,
  ShiftViolation,
  Staff,
  SwapRequest,
  Weekday,
} from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import {
  addDays,
  formatCad,
  formatDate,
  formatDateFull,
  formatDateTime,
  formatHours,
  weekRange,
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
  Textarea,
  Toggle,
  type Column,
  type Tone,
} from '../../components/ui';

/* ------------------------------- types -------------------------------- */

type Tab = 'shifts' | 'staff' | 'swaps' | 'time';

interface ShiftsResponse {
  shifts: Shift[];
}

interface StaffResponse {
  staff: Staff[];
}

interface SwapsResponse {
  swaps: SwapRequest[];
}

interface TimeEntry {
  id: string;
  storeId: string;
  staffId: string;
  clockInAt: string;
  clockOutAt: string | null;
  source: string;
  createdAt: string;
}

interface TimeEntriesResponse {
  entries: TimeEntry[];
}

interface PublishResponse {
  published: number;
}

interface ValidateResponse {
  violations: ShiftViolation[];
}

interface GenerateResponse {
  shifts: GeneratedShift[];
  unfilled: { demand: ScheduleDemand; remaining: number }[];
  violations: ShiftViolation[];
}

interface BatchResponse {
  shifts: Shift[];
  violations: ShiftViolation[];
}

interface ShiftPayload {
  staffId: string;
  date: string;
  start: string;
  end: string;
  notes?: string;
}

interface StaffPayload {
  name: string;
  position: string;
  certifications: string[];
  availability: AvailabilityWindow[];
  hourlyWageCents: number;
  isMinor: boolean;
}

interface ShiftFormValues {
  staffId: string;
  date: string;
  start: string;
  end: string;
  notes: string;
}

interface StaffFormValues {
  name: string;
  position: string;
  certifications: string;
  hourlyWage: string;
  isMinor: boolean;
  availability: AvailabilityRow[];
}

interface AvailabilityRow {
  key: string;
  weekday: Weekday;
  start: string;
  end: string;
}

interface DemandRow {
  key: string;
  date: string;
  start: string;
  end: string;
  count: string;
  label: string;
}

interface SwapDecisionTarget {
  swap: SwapRequest;
  decision: 'approved' | 'rejected';
}

/* ------------------------------ constants ------------------------------ */

const TAB_OPTIONS: { value: Tab; label: string }[] = [
  { value: 'shifts', label: '班表' },
  { value: 'staff', label: '员工' },
  { value: 'swaps', label: '换班' },
  { value: 'time', label: '工时' },
];

const SHIFT_STATUS_LABEL: Record<Shift['status'], string> = {
  draft: '草稿',
  published: '已发布',
  swap_pending: '换班待定',
  completed: '已完成',
  cancelled: '已取消',
};

const SHIFT_STATUS_TONE: Record<Shift['status'], Tone> = {
  draft: 'default',
  published: 'success',
  swap_pending: 'warn',
  completed: 'info',
  cancelled: 'danger',
};

const SWAP_STATUS_LABEL: Record<SwapRequest['status'], string> = {
  pending: '待处理',
  approved: '已批准',
  rejected: '已拒绝',
  cancelled: '已取消',
};

const SWAP_STATUS_TONE: Record<SwapRequest['status'], Tone> = {
  pending: 'warn',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'default',
};

const CONFLICT_LABELS: Record<string, string> = {
  OVERLAP: '班次重叠',
  OUTSIDE_AVAILABILITY: '超出可排时间',
  MISSING_CERTIFICATION: '缺少证书',
  INSUFFICIENT_REST: '休息不足',
  DAILY_OVERTIME: '每日加班',
  WEEKLY_OVERTIME: '每周加班',
  EXCESSIVE_WEEKLY_HOURS: '周工时超限',
  EXCESSIVE_CONSECUTIVE_DAYS: '连续工作超限',
  MINOR_HOURS: '未成年时段',
  INVALID_TIME_RANGE: '时间无效',
};

const DAY_ORDER = [0, 1, 2, 3, 4, 5, 6];

const TIME_SOURCE_LABEL: Record<string, string> = {
  app: '应用打卡',
  manual: '手动录入',
  import: '导入',
};

/* ------------------------------- helpers ------------------------------- */

function nextKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `row-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function defaultShiftForm(date: string, staffId: string): ShiftFormValues {
  return { staffId, date, start: '09:00', end: '17:00', notes: '' };
}

function defaultDemand(date: string): DemandRow {
  return { key: nextKey(), date, start: '09:00', end: '17:00', count: '1', label: '' };
}

function entryHours(entry: TimeEntry): number | null {
  if (!entry.clockOutAt) return null;
  const ms = new Date(entry.clockOutAt).getTime() - new Date(entry.clockInAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return ms / 3_600_000;
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

function ViolationList({
  violations,
  emptyText,
}: {
  violations: ShiftViolation[];
  emptyText: string;
}) {
  if (violations.length === 0) {
    return (
      <div className="rounded-[11px] border border-line/70 bg-[#FBFAF8] px-3 py-2.5 text-small text-ink-3">
        {emptyText}
      </div>
    );
  }
  return (
    <ul className="space-y-1.5">
      {violations.map((violation, index) => (
        <li
          key={`${violation.code}-${violation.staffId}-${violation.date ?? ''}-${index}`}
          className="flex items-start gap-2 rounded-[11px] border border-line/70 px-3 py-2"
        >
          <Pill tone={violation.severity === 'error' ? 'danger' : 'warn'}>
            {violation.severity === 'error' ? '错误' : '警告'}
          </Pill>
          <div className="min-w-0">
            <div className="text-[12.5px] leading-5 text-ink">{violation.message}</div>
            <div className="text-[10.5px] text-ink-3">
              {violation.code}
              {violation.date ? ` · ${violation.date}` : ''}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------- page --------------------------------- */

export function SchedulePage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const showToast = useAppStore((s) => s.showToast);
  const session = useSession();
  const membership = useActiveMembership(session);
  const canManage =
    membership?.role === 'owner' || membership?.role === 'manager';

  const queryClient = useQueryClient();

  const [tab, setTab] = useState<Tab>('shifts');
  const [weekStart, setWeekStart] = useState<string>(() => weekRange().from);
  const from = weekStart;
  const to = addDays(weekStart, 6);
  const currentWeekStart = weekRange().from;

  /* ------------------------------ modal state --------------------------- */
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [shiftForm, setShiftForm] = useState<ShiftFormValues>(() =>
    defaultShiftForm(weekRange().from, ''),
  );
  const [deleteTarget, setDeleteTarget] = useState<Shift | null>(null);

  const [publishOpen, setPublishOpen] = useState(false);
  const [publishResult, setPublishResult] = useState<number | null>(null);

  const [validation, setValidation] = useState<ShiftViolation[] | null>(null);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [demands, setDemands] = useState<DemandRow[]>(() => [defaultDemand(weekRange().from)]);
  const [generation, setGeneration] = useState<GenerateResponse | null>(null);

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [staffForm, setStaffForm] = useState<StaffFormValues>(() => ({
    name: '',
    position: '店员',
    certifications: '',
    hourlyWage: '0',
    isMinor: false,
    availability: [],
  }));
  const [deactivateTarget, setDeactivateTarget] = useState<Staff | null>(null);

  const [decisionTarget, setDecisionTarget] = useState<SwapDecisionTarget | null>(null);

  /* -------------------------------- queries ----------------------------- */
  const shiftsQuery = useQuery({
    queryKey: ['schedule-shifts', storeId, from, to],
    queryFn: () => api<ShiftsResponse>(`/stores/${storeId}/shifts?from=${from}&to=${to}`),
    enabled: Boolean(storeId),
  });

  const staffQuery = useQuery({
    queryKey: ['schedule-staff', storeId],
    queryFn: () => api<StaffResponse>(`/stores/${storeId}/staff`),
    enabled: Boolean(storeId),
  });

  const swapsQuery = useQuery({
    queryKey: ['schedule-swaps', storeId],
    queryFn: () => api<SwapsResponse>(`/stores/${storeId}/swaps`),
    enabled: Boolean(storeId) && tab === 'swaps',
  });

  const timeQuery = useQuery({
    queryKey: ['schedule-time-entries', storeId, from, to],
    queryFn: () =>
      api<TimeEntriesResponse>(`/stores/${storeId}/time-entries?from=${from}&to=${to}`),
    enabled: Boolean(storeId) && tab === 'time',
  });

  /* -------------------------------- derived ----------------------------- */
  const shifts = shiftsQuery.data?.shifts ?? [];
  const staff = staffQuery.data?.staff ?? [];
  const swaps = swapsQuery.data?.swaps ?? [];
  const timeEntries = timeQuery.data?.entries ?? [];

  const staffById = useMemo(() => {
    const map = new Map<string, Staff>();
    for (const member of staff) map.set(member.id, member);
    return map;
  }, [staff]);

  const staffName = (staffId: string): string =>
    staffById.get(staffId)?.name ?? '未知员工';

  const activeStaff = useMemo(() => staff.filter((member) => member.active), [staff]);

  const selectableShiftStaff = editingShift
    ? staff.filter((member) => member.active || member.id === editingShift.staffId)
    : activeStaff;

  const shiftById = useMemo(() => {
    const map = new Map<string, Shift>();
    for (const shift of shifts) map.set(shift.id, shift);
    return map;
  }, [shifts]);

  const weekDays = useMemo(() => DAY_ORDER.map((index) => addDays(from, index)), [from]);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, Shift[]>();
    for (const day of weekDays) map.set(day, []);
    for (const shift of shifts) {
      const list = map.get(shift.date);
      if (list) list.push(shift);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.start.localeCompare(b.start));
    }
    return map;
  }, [shifts, weekDays]);

  const conflictCount = shifts.filter((shift) => shift.conflictCodes.length > 0).length;
  const publishedCount = shifts.filter((shift) => shift.status === 'published').length;
  const draftCount = shifts.filter((shift) => shift.status === 'draft').length;

  const timeTotals = useMemo(() => {
    let total = 0;
    let open = 0;
    for (const entry of timeEntries) {
      const hours = entryHours(entry);
      if (hours === null) open += 1;
      else total += hours;
    }
    return { total, open };
  }, [timeEntries]);

  /* ----------------------------- invalidation --------------------------- */
  function invalidateShiftsAndStaff() {
    if (!storeId) return;
    void queryClient.invalidateQueries({ queryKey: ['schedule-shifts', storeId] });
    void queryClient.invalidateQueries({ queryKey: ['schedule-staff', storeId] });
  }

  function invalidateSwaps() {
    if (!storeId) return;
    void queryClient.invalidateQueries({ queryKey: ['schedule-swaps', storeId] });
    void queryClient.invalidateQueries({ queryKey: ['schedule-shifts', storeId] });
    void queryClient.invalidateQueries({ queryKey: ['schedule-staff', storeId] });
  }

  /* ------------------------------- mutations ---------------------------- */
  const createShiftMutation = useMutation({
    mutationFn: (body: ShiftPayload) =>
      api<{ shift: Shift }>(`/stores/${storeId ?? ''}/shifts`, { method: 'POST', body }),
    onSuccess: () => {
      showToast('已新增班次草稿', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setShiftModalOpen(false);
      setEditingShift(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const updateShiftMutation = useMutation({
    mutationFn: ({ shiftId, body }: { shiftId: string; body: ShiftPayload }) =>
      api<{ shift: Shift }>(`/shifts/${shiftId}`, { method: 'PATCH', body }),
    onSuccess: () => {
      showToast('班次已更新', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setShiftModalOpen(false);
      setEditingShift(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (shiftId: string) =>
      api<{ ok: true }>(`/shifts/${shiftId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('班次已删除', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setDeleteTarget(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      api<PublishResponse>(`/stores/${storeId ?? ''}/shifts/publish`, {
        method: 'POST',
        body: { from, to },
      }),
    onSuccess: (data) => {
      setPublishResult(data.published);
      setPublishOpen(false);
      showToast(`已发布 ${data.published} 个班次`, 'success');
      invalidateShiftsAndStaff();
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const validateMutation = useMutation({
    mutationFn: () =>
      api<ValidateResponse>(`/stores/${storeId ?? ''}/schedule/validate`, {
        method: 'POST',
        body: { from, to },
      }),
    onSuccess: (data) => {
      setValidation(data.violations);
      showToast(
        data.violations.length > 0
          ? `校验完成：${data.violations.length} 条提示`
          : '校验完成：未发现违规',
        data.violations.some((violation) => violation.severity === 'error')
          ? 'danger'
          : 'success',
      );
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const generateMutation = useMutation({
    mutationFn: (demandRows: ScheduleDemand[]) =>
      api<GenerateResponse>(`/stores/${storeId ?? ''}/schedule/generate`, {
        method: 'POST',
        body: { from, to, demands: demandRows },
      }),
    onSuccess: (data) => {
      setGeneration(data);
      if (data.shifts.length === 0 && data.unfilled.length > 0) {
        showToast('未能生成班次，请查看未填需求', 'danger');
      }
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const batchMutation = useMutation({
    mutationFn: (generated: GeneratedShift[]) =>
      api<BatchResponse>(`/stores/${storeId ?? ''}/shifts/batch`, {
        method: 'POST',
        body: {
          shifts: generated.map((shift) => ({
            staffId: shift.staffId,
            date: shift.date,
            start: shift.start,
            end: shift.end,
            notes: shift.label ? shift.label : undefined,
          })),
        },
      }),
    onSuccess: (data) => {
      const saved = data.shifts.length;
      const problems = data.violations.length;
      showToast(
        problems > 0
          ? `已保存 ${saved} 个草稿，仍有 ${problems} 条校验提示`
          : `已保存 ${saved} 个草稿班次`,
        problems > 0 ? 'default' : 'success',
      );
      invalidateShiftsAndStaff();
      setValidation(null);
      setGenerateOpen(false);
      setGeneration(null);
      setDemands([defaultDemand(from)]);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const createStaffMutation = useMutation({
    mutationFn: (body: StaffPayload) =>
      api<{ staff: Staff }>(`/stores/${storeId ?? ''}/staff`, { method: 'POST', body }),
    onSuccess: () => {
      showToast('已新增员工', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setStaffModalOpen(false);
      setEditingStaff(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const updateStaffMutation = useMutation({
    mutationFn: ({ staffId, body }: { staffId: string; body: StaffPayload }) =>
      api<{ staff: Staff }>(`/stores/${storeId ?? ''}/staff/${staffId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      showToast('员工资料已更新', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setStaffModalOpen(false);
      setEditingStaff(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const deactivateStaffMutation = useMutation({
    mutationFn: (staffId: string) =>
      api<{ ok: true }>(`/stores/${storeId ?? ''}/staff/${staffId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('员工已停用', 'success');
      invalidateShiftsAndStaff();
      setValidation(null);
      setDeactivateTarget(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const swapDecisionMutation = useMutation({
    mutationFn: ({ swapId, decision }: { swapId: string; decision: 'approved' | 'rejected' }) =>
      api<{ swap: SwapRequest; shift: Shift }>(`/swaps/${swapId}/decision`, {
        method: 'POST',
        body: { decision },
      }),
    onSuccess: () => {
      showToast('换班申请已处理', 'success');
      invalidateSwaps();
      setValidation(null);
      setDecisionTarget(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  /* ------------------------------- handlers ----------------------------- */
  function changeWeek(days: number) {
    setWeekStart((previous) => addDays(previous, days));
    setValidation(null);
    setPublishResult(null);
  }

  function goCurrentWeek() {
    setWeekStart(currentWeekStart);
    setValidation(null);
    setPublishResult(null);
  }

  function openCreateShift() {
    setEditingShift(null);
    setShiftForm(defaultShiftForm(from, activeStaff[0]?.id ?? ''));
    setShiftModalOpen(true);
  }

  function openEditShift(shift: Shift) {
    setEditingShift(shift);
    setShiftForm({
      staffId: shift.staffId,
      date: shift.date,
      start: shift.start,
      end: shift.end,
      notes: shift.notes ?? '',
    });
    setShiftModalOpen(true);
  }

  function closeShiftModal() {
    setShiftModalOpen(false);
    setEditingShift(null);
  }

  function submitShift() {
    if (!storeId) {
      showToast('请先选择门店', 'danger');
      return;
    }
    if (!shiftForm.staffId) {
      showToast('请选择员工', 'danger');
      return;
    }
    if (!shiftForm.date) {
      showToast('请选择日期', 'danger');
      return;
    }
    if (!shiftForm.start || !shiftForm.end) {
      showToast('请填写开始和结束时间', 'danger');
      return;
    }
    if (shiftForm.start === shiftForm.end) {
      showToast('结束时间不能与开始时间相同', 'danger');
      return;
    }
    const body: ShiftPayload = {
      staffId: shiftForm.staffId,
      date: shiftForm.date,
      start: shiftForm.start,
      end: shiftForm.end,
      notes: shiftForm.notes.trim() || undefined,
    };
    if (editingShift) {
      updateShiftMutation.mutate({
        shiftId: editingShift.id,
        body: { ...body, notes: shiftForm.notes.trim() },
      });
    } else {
      createShiftMutation.mutate(body);
    }
  }

  function openCreateStaff() {
    setEditingStaff(null);
    setStaffForm({
      name: '',
      position: '店员',
      certifications: '',
      hourlyWage: '0',
      isMinor: false,
      availability: [],
    });
    setStaffModalOpen(true);
  }

  function openEditStaff(member: Staff) {
    setEditingStaff(member);
    setStaffForm({
      name: member.name,
      position: member.position,
      certifications: member.certifications.join(', '),
      hourlyWage: (member.hourlyWageCents / 100).toString(),
      isMinor: member.isMinor,
      availability: member.availability.map((window) => ({
        key: nextKey(),
        weekday: window.weekday,
        start: window.start,
        end: window.end,
      })),
    });
    setStaffModalOpen(true);
  }

  function closeStaffModal() {
    setStaffModalOpen(false);
    setEditingStaff(null);
  }

  function updateAvailabilityRow(key: string, patch: Partial<AvailabilityRow>) {
    setStaffForm((previous) => ({
      ...previous,
      availability: previous.availability.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    }));
  }

  function submitStaff() {
    if (!storeId) {
      showToast('请先选择门店', 'danger');
      return;
    }
    const name = staffForm.name.trim();
    if (!name) {
      showToast('请输入员工姓名', 'danger');
      return;
    }
    const wage = Number(staffForm.hourlyWage);
    if (!Number.isFinite(wage) || wage < 0) {
      showToast('请输入有效的时薪', 'danger');
      return;
    }
    for (const window of staffForm.availability) {
      if (!window.start || !window.end) {
        showToast('请填写完整的可排班时间', 'danger');
        return;
      }
      if (window.start === window.end) {
        showToast('可排班时段的开始与结束时间不能相同', 'danger');
        return;
      }
    }
    const body: StaffPayload = {
      name,
      position: staffForm.position.trim() || '店员',
      certifications: staffForm.certifications
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      availability: staffForm.availability.map((window) => ({
        weekday: window.weekday,
        start: window.start,
        end: window.end,
      })),
      hourlyWageCents: Math.round(wage * 100),
      isMinor: staffForm.isMinor,
    };
    if (editingStaff) {
      updateStaffMutation.mutate({ staffId: editingStaff.id, body });
    } else {
      createStaffMutation.mutate(body);
    }
  }

  function openGenerate() {
    setGeneration(null);
    setDemands([defaultDemand(from)]);
    setGenerateOpen(true);
  }

  function updateDemand(key: string, patch: Partial<DemandRow>) {
    setDemands((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function submitGenerate() {
    if (!storeId) {
      showToast('请先选择门店', 'danger');
      return;
    }
    if (demands.length === 0) {
      showToast('请至少添加一条需求', 'danger');
      return;
    }
    if (demands.length > 200) {
      showToast('一次最多提交 200 条需求', 'danger');
      return;
    }
    const parsed: ScheduleDemand[] = [];
    for (const row of demands) {
      const count = Number(row.count);
      if (!row.date || !row.start || !row.end) {
        showToast('请完整填写需求日期与时间', 'danger');
        return;
      }
      if (row.start === row.end) {
        showToast('需求时段的开始与结束时间不能相同', 'danger');
        return;
      }
      if (!Number.isInteger(count) || count < 1 || count > 20) {
        showToast('每条需求人数需在 1–20 之间', 'danger');
        return;
      }
      parsed.push({
        date: row.date,
        start: row.start,
        end: row.end,
        count,
        ...(row.label.trim() ? { label: row.label.trim() } : {}),
      });
    }
    generateMutation.mutate(parsed);
  }

  function saveGeneratedDrafts() {
    if (!generation || generation.shifts.length === 0) return;
    if (generation.shifts.length > 200) {
      showToast('一次最多保存 200 个班次，请减少需求后重新生成', 'danger');
      return;
    }
    batchMutation.mutate(generation.shifts);
  }

  function confirmDecision() {
    if (!decisionTarget) return;
    swapDecisionMutation.mutate({
      swapId: decisionTarget.swap.id,
      decision: decisionTarget.decision,
    });
  }

  const activeStore = membership?.stores.find((store) => store.id === storeId);
  const subtitle = activeStore
    ? `${activeStore.name} · ${activeStore.city} · 周一至周日`
    : '按周查看与管理班次';

  /* -------------------------------- staff table ------------------------- */
  const staffColumns: Column<Staff>[] = [
    {
      key: 'name',
      header: '员工',
      render: (member) => (
        <div>
          <div className="flex items-center gap-1.5 font-semibold">
            {member.name}
            {member.isMinor ? <Pill tone="warn">未成年</Pill> : null}
          </div>
          <div className="text-[11px] text-ink-3">{member.position}</div>
        </div>
      ),
    },
    {
      key: 'certifications',
      header: '证书',
      render: (member) =>
        member.certifications.length > 0 ? (
          <span className="text-[12px]">{member.certifications.join('、')}</span>
        ) : (
          <span className="text-[12px] text-ink-3">未填写</span>
        ),
    },
    {
      key: 'availability',
      header: '可排班',
      render: (member) =>
        member.availability.length > 0 ? (
          <span className="text-[12px]">{member.availability.length} 个时段</span>
        ) : (
          <span className="text-[12px] text-ink-3">不限</span>
        ),
    },
    {
      key: 'weeklyHours',
      header: '本周工时',
      align: 'right',
      render: (member) => <span className="num">{formatHours(member.weeklyHours)}</span>,
    },
    {
      key: 'wage',
      header: '时薪',
      align: 'right',
      render: (member) => (
        <span className="num text-[12.5px]">{formatCad(member.hourlyWageCents)}</span>
      ),
    },
    {
      key: 'status',
      header: '状态',
      render: (member) =>
        member.active ? <Pill tone="success">在职</Pill> : <Pill>已停用</Pill>,
    },
    {
      key: 'actions',
      header: '操作',
      align: 'right',
      render: (member) =>
        canManage ? (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              aria-label={`编辑员工 ${member.name}`}
              onClick={() => openEditStaff(member)}
            >
              <Pencil size={14} />
            </Button>
            {member.active ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`停用员工 ${member.name}`}
                onClick={() => setDeactivateTarget(member)}
              >
                <Trash2 size={14} />
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-[11px] text-ink-3">—</span>
        ),
    },
  ];

  /* -------------------------------- swap table -------------------------- */
  const swapColumns: Column<SwapRequest>[] = [
    {
      key: 'shift',
      header: '班次',
      render: (swap) => {
        const shift = shiftById.get(swap.shiftId);
        if (!shift) {
          return <span className="text-[12px] text-ink-3">班次 {shortId(swap.shiftId)}</span>;
        }
        return (
          <div>
            <div className="text-[12.5px] font-semibold">
              {formatDate(shift.date)} {shift.start}–{shift.end}
            </div>
            <div className="text-[11px] text-ink-3">{shift.staffName}</div>
          </div>
        );
      },
    },
    {
      key: 'people',
      header: '发起 → 接替',
      render: (swap) => (
        <span className="text-[12px]">
          {staffName(swap.requestedByStaffId)} → {staffName(swap.targetStaffId)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: '理由',
      render: (swap) => (
        <span className="block max-w-[180px] text-[12px] text-ink">{swap.reason}</span>
      ),
    },
    {
      key: 'compliance',
      header: '合规检查',
      render: (swap) => (
        <div className="max-w-[220px] space-y-1">
          <Pill tone={swap.compliance.eligible ? 'success' : 'danger'}>
            {swap.compliance.eligible ? '可接替' : '有阻碍'}
          </Pill>
          {swap.compliance.blockers.map((blocker) => (
            <div key={blocker} className="text-[11px] leading-4 text-danger">
              • {blocker}
            </div>
          ))}
          {swap.compliance.reasons.map((reason) => (
            <div key={reason} className="text-[11px] leading-4 text-ink-3">
              • {reason}
            </div>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: '状态',
      render: (swap) => (
        <Pill tone={SWAP_STATUS_TONE[swap.status]}>{SWAP_STATUS_LABEL[swap.status]}</Pill>
      ),
    },
    {
      key: 'actions',
      header: '操作',
      align: 'right',
      render: (swap) =>
        canManage && swap.status === 'pending' ? (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="soft"
              size="sm"
              onClick={() => setDecisionTarget({ swap, decision: 'approved' })}
            >
              批准
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDecisionTarget({ swap, decision: 'rejected' })}
            >
              拒绝
            </Button>
          </div>
        ) : (
          <span className="text-[11px] text-ink-3">—</span>
        ),
    },
  ];

  /* -------------------------------- time table --------------------------- */
  const timeColumns: Column<TimeEntry>[] = [
    {
      key: 'staff',
      header: '员工',
      render: (entry) => <span className="text-[12.5px] font-semibold">{staffName(entry.staffId)}</span>,
    },
    {
      key: 'clockIn',
      header: '上班',
      render: (entry) => <span className="text-[12px]">{formatDateTime(entry.clockInAt)}</span>,
    },
    {
      key: 'clockOut',
      header: '下班',
      render: (entry) =>
        entry.clockOutAt ? (
          <span className="text-[12px]">{formatDateTime(entry.clockOutAt)}</span>
        ) : (
          <Pill tone="warn">未下班</Pill>
        ),
    },
    {
      key: 'hours',
      header: '时长',
      align: 'right',
      render: (entry) => {
        const hours = entryHours(entry);
        return (
          <span className="num text-[12.5px]">{hours === null ? '—' : formatHours(hours)}</span>
        );
      },
    },
    {
      key: 'source',
      header: '来源',
      render: (entry) => (
        <span className="text-[11px] text-ink-3">
          {TIME_SOURCE_LABEL[entry.source] ?? entry.source}
        </span>
      ),
    },
  ];

  /* -------------------------------- render ------------------------------- */
  return (
    <div>
      <PageHeader title="排班" subtitle={subtitle} eyebrow="班表管理" />

      {!storeId ? (
        <EmptyState
          icon={<CalendarDays size={20} />}
          title="请选择门店"
          hint="在门店页选择一家门店后即可查看与管理排班。"
        />
      ) : (
        <div className="space-y-4">
          <Segmented options={TAB_OPTIONS} value={tab} onChange={setTab} />

          {/* week picker */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-white p-3 shadow-card">
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                aria-label="上一周"
                onClick={() => changeWeek(-7)}
              >
                <ChevronLeft size={16} />
              </Button>
              <div className="min-w-[128px] text-center">
                <div className="text-[13px] font-bold text-ink">
                  {formatDate(from)} – {formatDate(to)}
                </div>
                <div className="text-[10.5px] text-ink-3">
                  周一至周日 · {from.slice(0, 4)}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label="下一周"
                onClick={() => changeWeek(7)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={goCurrentWeek}
              disabled={weekStart === currentWeekStart}
            >
              本周
            </Button>
          </div>

          {/* -------------------------------- shifts --------------------------- */}
          {tab === 'shifts' ? (
            shiftsQuery.isLoading ? (
              <Spinner label="正在加载班表…" />
            ) : shiftsQuery.isError ? (
              <ErrorState
                message={errorMessage(shiftsQuery.error)}
                onRetry={() => void shiftsQuery.refetch()}
              />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="本周班次" value={String(shifts.length)} />
                  <Stat label="已发布" value={String(publishedCount)} />
                  <Stat
                    label="草稿"
                    value={String(draftCount)}
                    tone={draftCount > 0 ? 'warn' : 'default'}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {conflictCount > 0 ? (
                      <Pill tone="danger">API 返回 {conflictCount} 个班次存在冲突</Pill>
                    ) : (
                      <span className="text-small text-ink-3">冲突代码以 API 返回为准</span>
                    )}
                    {publishResult !== null ? (
                      <Pill tone="success">已发布 {publishResult} 个班次</Pill>
                    ) : null}
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={validateMutation.isPending}
                        onClick={() => validateMutation.mutate()}
                      >
                        校验本周
                      </Button>
                      <Button variant="secondary" size="sm" onClick={openGenerate}>
                        <Wand2 size={14} /> 智能排班
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPublishOpen(true)}
                        disabled={shifts.length === 0}
                      >
                        发布本周
                      </Button>
                      <Button size="sm" onClick={openCreateShift}>
                        <Plus size={14} /> 新增班次
                      </Button>
                    </div>
                  ) : null}
                </div>

                {validation !== null ? (
                  <Card>
                    <SectionTitle
                      title="本周校验结果"
                      hint={`${validation.filter((v) => v.severity === 'error').length} 个错误 · ${
                        validation.filter((v) => v.severity === 'warning').length
                      } 个警告`}
                    />
                    <ViolationList violations={validation} emptyText="API 校验未发现违规。" />
                  </Card>
                ) : null}

                {shifts.length === 0 ? (
                  <EmptyState
                    icon={<CalendarDays size={20} />}
                    title="本周还没有班次"
                    hint="手动新增班次，或用智能排班按需求生成草稿。"
                    action={
                      canManage ? (
                        <div className="flex flex-wrap justify-center gap-2">
                          <Button size="sm" onClick={openCreateShift}>
                            新增班次
                          </Button>
                          <Button variant="ghost" size="sm" onClick={openGenerate}>
                            智能排班
                          </Button>
                        </div>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="space-y-2.5">
                    {weekDays.map((day) => {
                      const dayShifts = shiftsByDate.get(day) ?? [];
                      return (
                        <Card key={day} className="p-0">
                          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                            <div className="text-[13px] font-bold text-ink">
                              {formatDateFull(day)}
                            </div>
                            <div className="text-[11px] text-ink-3">
                              {dayShifts.length > 0 ? `${dayShifts.length} 个班次` : '无班次'}
                            </div>
                          </div>
                          <div className="divide-y divide-line/70">
                            {dayShifts.length === 0 ? (
                              <div className="px-4 py-3 text-small text-ink-3">无班次</div>
                            ) : (
                              dayShifts.map((shift) => (
                                <div
                                  key={shift.id}
                                  className="flex flex-wrap items-start justify-between gap-2 px-4 py-3"
                                >
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="num text-[14px] font-bold text-ink">
                                        {shift.start}–{shift.end}
                                      </span>
                                      <Pill tone={SHIFT_STATUS_TONE[shift.status]}>
                                        {SHIFT_STATUS_LABEL[shift.status]}
                                      </Pill>
                                      {shift.conflictCodes.map((code) => (
                                        <Pill key={code} tone="danger">
                                          {CONFLICT_LABELS[code] ?? code}
                                        </Pill>
                                      ))}
                                    </div>
                                    <div className="mt-1 text-[12.5px] text-ink">
                                      {shift.staffName}
                                    </div>
                                    {shift.notes ? (
                                      <div className="mt-0.5 text-[11px] text-ink-3">
                                        {shift.notes}
                                      </div>
                                    ) : null}
                                  </div>
                                  {canManage ? (
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={`编辑 ${shift.staffName} 的班次`}
                                        onClick={() => openEditShift(shift)}
                                      >
                                        <Pencil size={14} />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={`删除 ${shift.staffName} 的班次`}
                                        onClick={() => setDeleteTarget(shift)}
                                      >
                                        <Trash2 size={14} />
                                      </Button>
                                    </div>
                                  ) : null}
                                </div>
                              ))
                            )}
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          ) : null}

          {/* -------------------------------- staff ---------------------------- */}
          {tab === 'staff' ? (
            staffQuery.isLoading ? (
              <Spinner label="正在加载员工…" />
            ) : staffQuery.isError ? (
              <ErrorState
                message={errorMessage(staffQuery.error)}
                onRetry={() => void staffQuery.refetch()}
              />
            ) : (
              <Card>
                <SectionTitle
                  title="员工"
                  hint="员工档案、证书、可排班时段与本周工时"
                  action={
                    canManage ? (
                      <Button size="sm" onClick={openCreateStaff}>
                        <Plus size={14} /> 新增员工
                      </Button>
                    ) : undefined
                  }
                />
                {staff.length === 0 ? (
                  <EmptyState
                    icon={<Users size={20} />}
                    title="还没有员工"
                    hint="先添加员工，才能创建班次和智能排班。"
                    action={
                      canManage ? (
                        <Button size="sm" onClick={openCreateStaff}>
                          新增员工
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <DataTable
                    columns={staffColumns}
                    rows={staff}
                    rowKey={(member) => member.id}
                  />
                )}
              </Card>
            )
          ) : null}

          {/* -------------------------------- swaps ---------------------------- */}
          {tab === 'swaps' ? (
            swapsQuery.isLoading ? (
              <Spinner label="正在加载换班申请…" />
            ) : swapsQuery.isError ? (
              <ErrorState
                message={errorMessage(swapsQuery.error)}
                onRetry={() => void swapsQuery.refetch()}
              />
            ) : swaps.length === 0 ? (
              <EmptyState
                icon={<ArrowLeftRight size={20} />}
                title="暂无换班申请"
                hint="员工发起换班后，会在这里显示合规检查与处理入口。"
              />
            ) : (
              <Card>
                <SectionTitle
                  title="换班申请"
                  hint="批准后班次将改派给接替员工并标记为已发布"
                />
                <DataTable
                  columns={swapColumns}
                  rows={swaps}
                  rowKey={(swap) => swap.id}
                />
              </Card>
            )
          ) : null}

          {/* -------------------------------- time ----------------------------- */}
          {tab === 'time' ? (
            timeQuery.isLoading ? (
              <Spinner label="正在加载打卡记录…" />
            ) : timeQuery.isError ? (
              <ErrorState
                message={errorMessage(timeQuery.error)}
                onRetry={() => void timeQuery.refetch()}
              />
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="记录数" value={String(timeEntries.length)} />
                  <Stat label="已结算工时" value={formatHours(timeTotals.total)} />
                  <Stat
                    label="未下班"
                    value={String(timeTotals.open)}
                    tone={timeTotals.open > 0 ? 'warn' : 'default'}
                  />
                </div>
                <Card>
                  <SectionTitle
                    title="打卡记录"
                    hint="按本周日期范围查询，未下班的记录不计入已结算工时"
                  />
                  {timeEntries.length === 0 ? (
                    <EmptyState
                      icon={<Clock size={20} />}
                      title="本周暂无打卡记录"
                      hint="员工在打卡页打卡后，记录会出现在这里。"
                    />
                  ) : (
                    <DataTable
                      columns={timeColumns}
                      rows={timeEntries}
                      rowKey={(entry) => entry.id}
                    />
                  )}
                </Card>
              </div>
            )
          ) : null}
        </div>
      )}

      {/* ------------------------------ shift modal --------------------------- */}
      <Modal
        open={shiftModalOpen}
        onClose={closeShiftModal}
        title={editingShift ? '编辑班次' : '新增班次'}
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeShiftModal}>
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={createShiftMutation.isPending || updateShiftMutation.isPending}
              onClick={submitShift}
            >
              {editingShift ? '保存修改' : '创建草稿'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field
            label="员工"
            hint={
              activeStaff.length === 0 && !editingShift
                ? '该门店还没有在职员工'
                : undefined
            }
          >
            <Select
              value={shiftForm.staffId}
              onChange={(event) =>
                setShiftForm((previous) => ({ ...previous, staffId: event.target.value }))
              }
            >
              <option value="">选择员工</option>
              {selectableShiftStaff.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                  {member.active ? '' : '（已停用）'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="日期">
            <Input
              type="date"
              value={shiftForm.date}
              onChange={(event) =>
                setShiftForm((previous) => ({ ...previous, date: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="开始时间">
              <Input
                type="time"
                value={shiftForm.start}
                onChange={(event) =>
                  setShiftForm((previous) => ({ ...previous, start: event.target.value }))
                }
              />
            </Field>
            <Field label="结束时间" hint="支持跨夜">
              <Input
                type="time"
                value={shiftForm.end}
                onChange={(event) =>
                  setShiftForm((previous) => ({ ...previous, end: event.target.value }))
                }
              />
            </Field>
          </div>
          <Field label="备注" hint="可选">
            <Textarea
              rows={2}
              maxLength={500}
              value={shiftForm.notes}
              onChange={(event) =>
                setShiftForm((previous) => ({ ...previous, notes: event.target.value }))
              }
              placeholder="例如：负责早班备料"
            />
          </Field>
          <p className="text-[11px] leading-5 text-ink-3">
            新建的班次为草稿。发布后员工才能在自己的班次页看到。
          </p>
        </div>
      </Modal>

      {/* ------------------------------ generate modal ------------------------ */}
      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="智能排班（生成草稿）"
        wide
        footer={
          <div className="flex flex-wrap gap-2.5">
            <Button
              variant="ghost"
              size="md"
              className="flex-1"
              onClick={() => setGenerateOpen(false)}
            >
              关闭
            </Button>
            {generation ? (
              <Button
                variant="secondary"
                size="md"
                className="flex-1"
                loading={generateMutation.isPending}
                onClick={submitGenerate}
              >
                重新生成
              </Button>
            ) : null}
            {generation ? (
              <Button
                size="md"
                className="flex-1"
                loading={batchMutation.isPending}
                disabled={generation.shifts.length === 0 || generation.shifts.length > 200}
                onClick={saveGeneratedDrafts}
              >
                保存为草稿
              </Button>
            ) : (
              <Button
                size="md"
                className="flex-1"
                loading={generateMutation.isPending}
                disabled={demands.length === 0}
                onClick={submitGenerate}
              >
                生成排班
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-5">
          <div>
            <SectionTitle
              title="用工需求"
              hint="按日期与时段填写所需人数，生成结果只保存为草稿"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDemands((previous) => [...previous, defaultDemand(from)])
                  }
                >
                  <Plus size={14} /> 添加需求
                </Button>
              }
            />
            {demands.length === 0 ? (
              <p className="rounded-[11px] border border-dashed border-line px-3 py-3 text-small text-ink-3">
                还没有需求，请添加至少一条。
              </p>
            ) : (
              <div className="space-y-2">
                {demands.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-2 gap-2 rounded-[12px] border border-line/70 p-2.5 md:grid-cols-3"
                  >
                    <Field label="日期">
                      <Input
                        type="date"
                        value={row.date}
                        onChange={(event) =>
                          updateDemand(row.key, { date: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="开始">
                      <Input
                        type="time"
                        value={row.start}
                        onChange={(event) =>
                          updateDemand(row.key, { start: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="结束">
                      <Input
                        type="time"
                        value={row.end}
                        onChange={(event) =>
                          updateDemand(row.key, { end: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="人数">
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        value={row.count}
                        onChange={(event) =>
                          updateDemand(row.key, { count: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="标签" hint="可选">
                      <Input
                        type="text"
                        maxLength={80}
                        value={row.label}
                        placeholder="午市"
                        onChange={(event) =>
                          updateDemand(row.key, { label: event.target.value })
                        }
                      />
                    </Field>
                    <div className="flex items-end justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="删除需求"
                        onClick={() =>
                          setDemands((previous) =>
                            previous.filter((item) => item.key !== row.key),
                          )
                        }
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {generation ? (
            <div className="space-y-4">
              <div>
                <SectionTitle
                  title="生成预览"
                  hint={`${generation.shifts.length} 个班次 · ${generation.unfilled.length} 条未填需求`}
                />
                {generation.shifts.length === 0 ? (
                  <div className="rounded-[11px] border border-dashed border-line px-3 py-3 text-small text-ink-3">
                    没有生成任何班次。请检查员工证书、可排班时间与需求时段。
                  </div>
                ) : (
                  <ul className="divide-y divide-line/70 rounded-[12px] border border-line/70">
                    {generation.shifts.map((shift, index) => (
                      <li
                        key={`${shift.date}-${shift.staffId}-${shift.start}-${index}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="text-[12.5px] text-ink">
                          <span className="font-semibold">{formatDate(shift.date)}</span>{' '}
                          <span className="num">
                            {shift.start}–{shift.end}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-ink-3">
                          {staffName(shift.staffId)}
                          {shift.label ? ` · ${shift.label}` : ''}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <SectionTitle title="未填需求" hint="未能排满的部分" />
                {generation.unfilled.length === 0 ? (
                  <div className="rounded-[11px] border border-line/70 bg-[#FBFAF8] px-3 py-2.5 text-small text-ink-3">
                    所有需求都已排满。
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {generation.unfilled.map((item, index) => (
                      <li
                        key={`${item.demand.date}-${item.demand.start}-${index}`}
                        className="rounded-[11px] border border-line/70 px-3 py-2"
                      >
                        <div className="text-[12.5px] font-semibold text-ink">
                          {formatDate(item.demand.date)} {item.demand.start}–
                          {item.demand.end}
                          {item.demand.label ? ` · ${item.demand.label}` : ''}
                        </div>
                        <div className="text-[11px] text-danger">
                          还缺 {item.remaining} 人（需求 {item.demand.count} 人）
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <SectionTitle
                  title="合规提示"
                  hint={`${generation.violations.length} 条`}
                />
                <ViolationList
                  violations={generation.violations}
                  emptyText="生成结果未返回违规。"
                />
              </div>

              <p className="rounded-[11px] bg-[#FBFAF8] px-3 py-2 text-[11px] leading-5 text-ink-3">
                预览不会写入数据库。点击“保存为草稿”后才会创建班次，且不会自动发布。
              </p>
            </div>
          ) : (
            <p className="text-[11px] leading-5 text-ink-3">
              生成结果会先显示员工、未填需求与合规提示；确认后再保存为草稿，不会自动发布。
            </p>
          )}
        </div>
      </Modal>

      {/* ------------------------------- staff modal -------------------------- */}
      <Modal
        open={staffModalOpen}
        onClose={closeStaffModal}
        title={editingStaff ? '编辑员工' : '新增员工'}
        wide
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeStaffModal}>
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={createStaffMutation.isPending || updateStaffMutation.isPending}
              onClick={submitStaff}
            >
              {editingStaff ? '保存修改' : '新增员工'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="姓名">
              <Input
                value={staffForm.name}
                maxLength={80}
                onChange={(event) =>
                  setStaffForm((previous) => ({ ...previous, name: event.target.value }))
                }
              />
            </Field>
            <Field label="职位">
              <Input
                value={staffForm.position}
                maxLength={60}
                onChange={(event) =>
                  setStaffForm((previous) => ({ ...previous, position: event.target.value }))
                }
              />
            </Field>
          </div>
          <Field label="证书" hint="用英文逗号分隔">
            <Input
              value={staffForm.certifications}
              placeholder="food_handler, first_aid"
              onChange={(event) =>
                setStaffForm((previous) => ({
                  ...previous,
                  certifications: event.target.value,
                }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field label="时薪 (CAD)">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={staffForm.hourlyWage}
                onChange={(event) =>
                  setStaffForm((previous) => ({
                    ...previous,
                    hourlyWage: event.target.value,
                  }))
                }
              />
            </Field>
            <div className="flex items-center justify-between gap-2 rounded-[11px] border border-line px-3 py-2">
              <span className="text-[12.5px] font-semibold text-ink">未成年员工</span>
              <Toggle
                checked={staffForm.isMinor}
                label="未成年员工"
                onChange={(next) =>
                  setStaffForm((previous) => ({ ...previous, isMinor: next }))
                }
              />
            </div>
          </div>

          <div>
            <SectionTitle
              title="可排班时段"
              hint="不添加表示不限时段"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setStaffForm((previous) => ({
                      ...previous,
                      availability: [
                        ...previous.availability,
                        {
                          key: nextKey(),
                          weekday: 'mon' as Weekday,
                          start: '09:00',
                          end: '17:00',
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={14} /> 添加时段
                </Button>
              }
            />
            {staffForm.availability.length === 0 ? (
              <p className="rounded-[11px] border border-dashed border-line px-3 py-3 text-small text-ink-3">
                未设置可排班时段；排班校验不会检查时间可用性。
              </p>
            ) : (
              <div className="space-y-2">
                {staffForm.availability.map((row) => (
                  <div
                    key={row.key}
                    className="flex flex-wrap items-end gap-2 rounded-[11px] border border-line/70 p-2.5"
                  >
                    <Field label="星期" className="w-[110px]">
                      <Select
                        value={row.weekday}
                        onChange={(event) =>
                          updateAvailabilityRow(row.key, {
                            weekday: event.target.value as Weekday,
                          })
                        }
                      >
                        {WEEKDAYS.map((weekday) => (
                          <option key={weekday} value={weekday}>
                            {WEEKDAY_LABELS[weekday]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="开始" className="w-[110px]">
                      <Input
                        type="time"
                        value={row.start}
                        onChange={(event) =>
                          updateAvailabilityRow(row.key, { start: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="结束" className="w-[110px]">
                      <Input
                        type="time"
                        value={row.end}
                        onChange={(event) =>
                          updateAvailabilityRow(row.key, { end: event.target.value })
                        }
                      />
                    </Field>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="删除可排班时段"
                      onClick={() =>
                        setStaffForm((previous) => ({
                          ...previous,
                          availability: previous.availability.filter(
                            (item) => item.key !== row.key,
                          ),
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11px] leading-5 text-ink-3">
            时薪按加元输入，保存时会转换为整数分。停用员工不会删除历史班次。
          </p>
        </div>
      </Modal>

      {/* ----------------------------- confirm dialogs ------------------------ */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteShiftMutation.mutate(deleteTarget.id);
        }}
        title="删除班次"
        description={
          deleteTarget
            ? `将删除 ${deleteTarget.date} ${deleteTarget.start}–${deleteTarget.end}（${deleteTarget.staffName}）的班次。该操作不可撤销。`
            : ''
        }
        confirmLabel="删除"
        tone="danger"
        loading={deleteShiftMutation.isPending}
      />

      <ConfirmDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        onConfirm={() => publishMutation.mutate()}
        title="发布本周班表"
        description={`将把 ${from} 至 ${to} 的班次发布给员工（已完成或已取消的除外）。发布后员工可在“我的班次”中查看。`}
        confirmLabel="确认发布"
        loading={publishMutation.isPending}
      />

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (deactivateTarget) deactivateStaffMutation.mutate(deactivateTarget.id);
        }}
        title="停用员工"
        description={
          deactivateTarget
            ? `停用后 ${deactivateTarget.name} 将不再出现在可排班员工中，历史班次与工资记录保留。`
            : ''
        }
        confirmLabel="停用"
        tone="danger"
        loading={deactivateStaffMutation.isPending}
      />

      <ConfirmDialog
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        onConfirm={confirmDecision}
        title={decisionTarget?.decision === 'approved' ? '批准换班' : '拒绝换班'}
        description={
          decisionTarget ? (
            <div className="space-y-1.5">
              <div>
                {`将${decisionTarget.decision === 'approved' ? '批准' : '拒绝'}该换班申请。`}
              </div>
              {decisionTarget.decision === 'approved' ? (
                <div>批准后班次将改派给接替员工，并标记为已发布。</div>
              ) : null}
              {decisionTarget.decision === 'approved' &&
              !decisionTarget.swap.compliance.eligible ? (
                <div className="text-danger">
                  合规阻碍：
                  {decisionTarget.swap.compliance.blockers.length > 0
                    ? decisionTarget.swap.compliance.blockers.join('；')
                    : '目标员工无法接替该班次'}
                </div>
              ) : null}
            </div>
          ) : null
        }
        confirmLabel={decisionTarget?.decision === 'approved' ? '确认批准' : '确认拒绝'}
        tone={decisionTarget?.decision === 'rejected' ? 'danger' : 'primary'}
        loading={swapDecisionMutation.isPending}
      />
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Repeat } from 'lucide-react';
import type { Shift, Staff, SwapRequest } from '@bossai/shared';
import { shiftHours } from '@bossai/shared';
import { useAppStore } from '../../store/appStore';
import { api } from '../../lib/api';
import {
  addDays,
  formatDate,
  formatDateFull,
  formatDateTime,
  formatHours,
  weekRange,
} from '../../lib/format';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  Pill,
  SectionTitle,
  Select,
  Spinner,
  Textarea,
  cls,
} from '../../components/ui';
import {
  SHIFT_STATUS_META,
  SWAP_STATUS_META,
  conflictLabel,
  queryErrorMessage,
} from './staffHelpers';

interface ShiftsResponse {
  shifts: Shift[];
}

interface SwapsResponse {
  swaps: SwapRequest[];
}

interface MeStaffResponse {
  staff: Staff | null;
}

interface ReplacementCandidate {
  staffId: string;
  name: string;
  weeklyHoursAfter: number;
  eligible: boolean;
  blockers: string[];
  reasons: string[];
}

interface ReplacementsResponse {
  candidates: ReplacementCandidate[];
}

export function StaffShiftsPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [weekStart, setWeekStart] = useState(() => weekRange().from);
  const weekEnd = addDays(weekStart, 6);
  const currentWeekStart = weekRange().from;

  const [swapShift, setSwapShift] = useState<Shift | null>(null);
  const [targetStaffId, setTargetStaffId] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const shiftsQuery = useQuery({
    queryKey: ['staff-shifts', storeId, weekStart],
    queryFn: () =>
      api<ShiftsResponse>(`/stores/${storeId}/shifts?from=${weekStart}&to=${weekEnd}`),
    enabled: Boolean(storeId),
  });

  const swapsQuery = useQuery({
    queryKey: ['staff-swaps', storeId],
    queryFn: () => api<SwapsResponse>(`/stores/${storeId}/swaps`),
    enabled: Boolean(storeId),
  });

  const meQuery = useQuery({
    queryKey: ['me-staff', activeOrgId],
    queryFn: () => api<MeStaffResponse>('/me/staff'),
  });

  const swapMutation = useMutation({
    mutationFn: (input: { shiftId: string; targetStaffId: string; reason: string }) =>
      api<{ swap: SwapRequest }>('/swaps', { method: 'POST', body: input }),
    onSuccess: () => {
      showToast('换班申请已提交，等待店长处理', 'success');
      closeSwapModal();
      void queryClient.invalidateQueries({ queryKey: ['staff-swaps', storeId] });
      void queryClient.invalidateQueries({ queryKey: ['staff-shifts', storeId] });
    },
    onError: (error) => setFormError(queryErrorMessage(error)),
  });

  const replacementsQuery = useQuery({
    queryKey: ['shift-replacements', swapShift?.id],
    queryFn: () =>
      api<ReplacementsResponse>(`/shifts/${swapShift?.id}/replacements`),
    enabled: Boolean(swapShift?.id),
  });

  const shifts = shiftsQuery.data?.shifts ?? [];
  const swaps = swapsQuery.data?.swaps ?? [];
  const meStaffId = meQuery.data?.staff?.id ?? null;
  const candidates = replacementsQuery.data?.candidates ?? [];
  const selectedCandidate = candidates.find((c) => c.staffId === targetStaffId) ?? null;

  useEffect(() => {
    if (!swapShift || replacementsQuery.data === undefined) return;
    if (targetStaffId) return;
    const firstEligible = replacementsQuery.data.candidates.find((c) => c.eligible);
    if (firstEligible) setTargetStaffId(firstEligible.staffId);
  }, [swapShift, replacementsQuery.data, targetStaffId]);

  const pendingShiftIds = useMemo(
    () => new Set(swaps.filter((swap) => swap.status === 'pending').map((swap) => swap.shiftId)),
    [swaps],
  );

  const shiftById = useMemo(() => new Map(shifts.map((shift) => [shift.id, shift])), [shifts]);

  const groups = useMemo(() => {
    const byDate = new Map<string, Shift[]>();
    for (const shift of shifts) {
      const list = byDate.get(shift.date) ?? [];
      list.push(shift);
      byDate.set(shift.date, list);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({
        date,
        shifts: [...list].sort((a, b) => a.start.localeCompare(b.start)),
      }));
  }, [shifts]);

  const totalHours = shifts
    .filter((shift) => shift.status !== 'cancelled')
    .reduce((sum, shift) => sum + shiftHours(shift.start, shift.end), 0);

  const closeSwapModal = () => {
    setSwapShift(null);
    setTargetStaffId('');
    setReason('');
    setFormError(null);
  };

  const openSwapModal = (shift: Shift) => {
    setSwapShift(shift);
    setTargetStaffId('');
    setReason('');
    setFormError(null);
  };

  const submitSwap = () => {
    if (!swapShift) return;
    if (!targetStaffId) {
      setFormError('请选择接替员工。');
      return;
    }
    if (reason.trim().length < 3) {
      setFormError('请填写至少 3 个字的换班原因。');
      return;
    }
    swapMutation.mutate({
      shiftId: swapShift.id,
      targetStaffId,
      reason: reason.trim(),
    });
  };

  const canRequestSwap = (shift: Shift) =>
    !pendingShiftIds.has(shift.id) &&
    shift.status !== 'cancelled' &&
    shift.status !== 'completed' &&
    (!meStaffId || shift.staffId === meStaffId);

  const describeShift = (shiftId: string) => {
    const shift = shiftById.get(shiftId);
    if (!shift) return '班次（不在当前周视图）';
    return `${formatDateFull(shift.date)} ${shift.start}–${shift.end}`;
  };

  const header = (
    <PageHeader
      title="我的班次"
      subtitle="查看本周排班、申请换班，并到打卡页记录上下班。"
      action={
        <Link
          to="/staff/clock"
          className="press inline-flex h-11 items-center gap-1.5 rounded-[12px] border border-line bg-white px-4 text-[14px] font-semibold text-ink"
        >
          <Clock size={16} />
          打卡
        </Link>
      }
    />
  );

  if (shiftsQuery.isError && !shiftsQuery.data) {
    return (
      <div>
        {header}
        <ErrorState
          message={queryErrorMessage(shiftsQuery.error)}
          onRetry={() => void shiftsQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div>
      {header}

      <div className="mb-4 flex items-center gap-2">
        <Button
          variant="ghost"
          size="md"
          aria-label="上一周"
          className="h-11 w-11 shrink-0 px-0"
          onClick={() => setWeekStart((prev) => addDays(prev, -7))}
        >
          <ChevronLeft size={18} />
        </Button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-[14px] font-semibold text-ink">
            {formatDate(weekStart)} – {formatDate(weekEnd)}
          </div>
          <div className="text-[11px] text-ink-3">
            {weekStart === currentWeekStart ? '本周' : '周排班'}
            {shifts.length > 0 ? ` · ${shifts.length} 个班次 · ${formatHours(totalHours)}` : ''}
          </div>
        </div>
        <Button
          variant="ghost"
          size="md"
          aria-label="下一周"
          className="h-11 w-11 shrink-0 px-0"
          onClick={() => setWeekStart((prev) => addDays(prev, 7))}
        >
          <ChevronRight size={18} />
        </Button>
      </div>

      {weekStart !== currentWeekStart ? (
        <div className="mb-3 flex justify-center">
          <Button variant="soft" size="md" onClick={() => setWeekStart(currentWeekStart)}>
            回到本周
          </Button>
        </div>
      ) : null}

      {shiftsQuery.isLoading ? (
        <Spinner label="正在加载班次…" />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={20} />}
          title="本周没有你的班次"
          hint="如果需要上班，请联系店长安排排班。发布后的班次会显示在这里。"
          action={
            <Link
              to="/staff/clock"
              className="press inline-flex h-11 items-center gap-1.5 rounded-[12px] bg-brand-soft px-4 text-[14px] font-semibold text-brand-deep"
            >
              <Clock size={16} />
              去打卡
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.date}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="text-[13px] font-bold text-ink">{formatDateFull(group.date)}</h2>
                <span className="text-[11px] text-ink-3">
                  {formatHours(
                    group.shifts
                      .filter((shift) => shift.status !== 'cancelled')
                      .reduce((sum, shift) => sum + shiftHours(shift.start, shift.end), 0),
                  )}
                </span>
              </div>
              <div className="space-y-2">
                {group.shifts.map((shift) => {
                  const meta = SHIFT_STATUS_META[shift.status];
                  const pending = pendingShiftIds.has(shift.id);
                  return (
                    <Card key={shift.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="num text-[16px] font-bold text-ink">
                            {shift.start}–{shift.end}
                          </div>
                          <div className="mt-0.5 text-[12px] text-ink-3">
                            {shift.staffName} · {formatHours(shiftHours(shift.start, shift.end))}
                          </div>
                        </div>
                        <Pill tone={meta.tone}>{meta.label}</Pill>
                      </div>

                      {shift.notes ? (
                        <p className="mt-2 rounded-[10px] bg-[#FBFAF8] px-3 py-2 text-[12px] leading-5 text-ink">
                          {shift.notes}
                        </p>
                      ) : null}

                      {shift.conflictCodes.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {shift.conflictCodes.map((code) => (
                            <Pill key={code} tone="warn">
                              {conflictLabel(code)}
                            </Pill>
                          ))}
                        </div>
                      ) : null}

                      {pending ? (
                        <div className="mt-3">
                          <Pill tone="warn">换班申请待店长处理</Pill>
                        </div>
                      ) : canRequestSwap(shift) ? (
                        <Button
                          variant="ghost"
                          size="md"
                          className="mt-3 w-full sm:w-auto"
                          onClick={() => openSwapModal(shift)}
                        >
                          <Repeat size={15} />
                          申请换班
                        </Button>
                      ) : null}
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className="mt-6">
        <SectionTitle
          title="换班申请"
          hint="选择可接替的员工并说明原因，提交后由店长审批"
        />
        <Card className="mb-3 bg-[#FBFAF8]">
          <div className="text-[13px] font-semibold text-ink">提交前先做合规检查</div>
          <p className="mt-1 text-small leading-5 text-ink-3">
            掌柜会检查同事的食品证、可用时间、周工时与休息间隔；有阻塞会明确标出，最终由店长批准。
          </p>
        </Card>

        {swapsQuery.isError ? (
          <ErrorState
            message={queryErrorMessage(swapsQuery.error)}
            onRetry={() => void swapsQuery.refetch()}
          />
        ) : swapsQuery.isLoading ? (
          <Spinner label="正在加载换班申请…" />
        ) : swaps.length === 0 ? (
          <EmptyState
            icon={<Repeat size={20} />}
            title="暂无换班申请"
            hint="提交后的换班申请和审批结果会显示在这里。"
          />
        ) : (
          <div className="space-y-2">
            {swaps.map((swap) => {
              const meta = SWAP_STATUS_META[swap.status];
              const direction =
                meStaffId && swap.requestedByStaffId === meStaffId
                  ? '我发起'
                  : meStaffId && swap.targetStaffId === meStaffId
                    ? '换给我的班次'
                    : '换班申请';
              return (
                <Card key={swap.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-ink">
                        {describeShift(swap.shiftId)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-ink-3">
                        {direction} · {formatDateTime(swap.createdAt)}
                      </div>
                    </div>
                    <Pill tone={meta.tone}>{meta.label}</Pill>
                  </div>
                  <p className="mt-2 text-small leading-5 text-ink">原因：{swap.reason}</p>
                  {swap.compliance.eligible ? (
                    <div className="mt-1.5 text-[11px] font-medium text-success">
                      提交时合规检查：可接替
                    </div>
                  ) : (
                    <div className="mt-1.5 text-[11px] font-medium text-[#B97708]">
                      提交时合规检查：
                      {swap.compliance.blockers.length > 0
                        ? swap.compliance.blockers.join('；')
                        : '暂不可接替'}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(swapShift)}
        onClose={closeSwapModal}
        title="申请换班"
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeSwapModal}>
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={swapMutation.isPending}
              disabled={candidates.length === 0 || replacementsQuery.isLoading}
              onClick={submitSwap}
            >
              提交申请
            </Button>
          </div>
        }
      >
        {swapShift ? (
          <div className="space-y-4">
            <div className="rounded-[12px] bg-[#FBFAF8] p-3.5">
              <div className="text-[11px] text-ink-3">待换班次</div>
              <div className="num mt-0.5 text-[15px] font-bold text-ink">
                {formatDateFull(swapShift.date)} {swapShift.start}–{swapShift.end}
              </div>
              <div className="mt-0.5 text-[11px] text-ink-3">
                {swapShift.staffName} · {formatHours(shiftHours(swapShift.start, swapShift.end))}
              </div>
            </div>

            <Field label="接替员工" hint="含合规检查结果">
              <Select
                value={targetStaffId}
                onChange={(event) => {
                  setTargetStaffId(event.target.value);
                  setFormError(null);
                }}
                disabled={replacementsQuery.isLoading || candidates.length === 0}
              >
                <option value="">请选择</option>
                {candidates.map((candidate) => (
                  <option key={candidate.staffId} value={candidate.staffId}>
                    {candidate.name} · {candidate.eligible ? '可接班' : '有阻塞'} ·{' '}
                    {candidate.weeklyHoursAfter.toFixed(1)}h
                  </option>
                ))}
              </Select>
            </Field>
            {replacementsQuery.isLoading ? (
              <p className="text-[11px] text-ink-3">正在检查同事的可用时间与工时…</p>
            ) : replacementsQuery.isError ? (
              <div className="rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[11px] leading-4 text-danger">
                无法检查接班同事，请稍后重试。
                <button
                  type="button"
                  onClick={() => void replacementsQuery.refetch()}
                  className="ml-2 font-semibold underline"
                >
                  重试
                </button>
              </div>
            ) : candidates.length === 0 ? (
              <p className="rounded-[10px] bg-[#FEF4E4] px-3 py-2 text-[11px] leading-4 text-[#B97708]">
                本店暂时没有可接班的同事。请联系店长安排顶班。
              </p>
            ) : selectedCandidate ? (
              <div
                className={cls(
                  'rounded-[10px] px-3 py-2 text-[11px] leading-4',
                  selectedCandidate.eligible ? 'bg-[#E8F6EF] text-[#17603f]' : 'bg-[#FDECEC] text-danger',
                )}
              >
                {selectedCandidate.eligible
                  ? `合规检查通过：${selectedCandidate.reasons.join('；')}`
                  : `店长仍需处理：${selectedCandidate.blockers.join('；')}`}
              </div>
            ) : null}

            <Field label="换班原因" hint="至少 3 个字">
              <Textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setFormError(null);
                }}
                placeholder="例如：家里临时有事，需要和同岗位同事换班。"
              />
            </Field>

            <p className={cls('text-[11px] leading-4', formError ? 'text-danger' : 'text-ink-3')}>
              {formError ?? '提交后班次不会立即变更，店长批准后才会把班次转给接替员工。'}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

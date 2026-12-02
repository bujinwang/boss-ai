import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Info, ShieldCheck } from 'lucide-react';
import type { Shift } from '@bossai/shared';
import { useSession } from '../../auth/session';
import { activeMembership, useAppStore } from '../../store/appStore';
import { api } from '../../lib/api';
import {
  addDays,
  formatDate,
  formatDateFull,
  formatTime,
  todayIso,
} from '../../lib/format';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconBadge,
  PageHeader,
  Pill,
  SectionTitle,
  Spinner,
  cls,
} from '../../components/ui';
import { SHIFT_STATUS_META, isConflict, queryErrorMessage } from './staffHelpers';

interface ShiftsResponse {
  shifts: Shift[];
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

interface EntriesResponse {
  entries: TimeEntry[];
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours} 小时 ${String(minutes).padStart(2, '0')} 分 ${String(seconds).padStart(2, '0')} 秒`;
}

function durationText(startIso: string, endIso: string | null, nowMs: number): string {
  const endMs = endIso ? new Date(endIso).getTime() : nowMs;
  const minutes = Math.max(0, Math.floor((endMs - new Date(startIso).getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours} 小时 ${rest} 分` : `${rest} 分`;
}

export function StaffClockPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();
  const session = useSession();
  const membership = activeMembership(session, activeOrgId);
  const store = membership?.stores.find((item) => item.id === storeId) ?? null;
  const timeZone = store?.timezone ?? 'America/Edmonton';

  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const today = todayIso();
  const entriesFrom = addDays(today, -60);

  const shiftsQuery = useQuery({
    queryKey: ['staff-today-shifts', storeId, today],
    queryFn: () =>
      api<ShiftsResponse>(`/stores/${storeId}/shifts?from=${today}&to=${today}`),
    enabled: Boolean(storeId),
  });

  const entriesQuery = useQuery({
    queryKey: ['staff-time-entries', storeId, entriesFrom, today],
    queryFn: () =>
      api<EntriesResponse>(
        `/stores/${storeId}/time-entries?from=${entriesFrom}&to=${today}`,
      ),
    enabled: Boolean(storeId),
  });

  const clockMutation = useMutation({
    mutationFn: (action: 'in' | 'out') =>
      api<{ entry: TimeEntry }>(`/timeclock/clock-${action}`, {
        method: 'POST',
        body: { storeId },
      }),
    onMutate: () => setNotice(null),
    onSuccess: (_data, action) => {
      showToast(action === 'in' ? '已记录上班打卡' : '已记录下班打卡', 'success');
      void queryClient.invalidateQueries({ queryKey: ['staff-time-entries', storeId] });
    },
    onError: (error) => {
      if (isConflict(error)) {
        setNotice(queryErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: ['staff-time-entries', storeId] });
        return;
      }
      showToast(queryErrorMessage(error), 'danger');
    },
  });

  const entries = entriesQuery.data?.entries ?? [];
  const openEntry = entries.find((entry) => !entry.clockOutAt) ?? null;
  const elapsedMs = openEntry
    ? now.getTime() - new Date(openEntry.clockInAt).getTime()
    : 0;

  const timeText = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const dateText = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now);

  const shifts = shiftsQuery.data?.shifts ?? [];

  return (
    <div>
      <PageHeader
        title="打卡"
        subtitle="记录上下班时间，查看今天的班次和近期打卡记录。"
        action={
          <Link
            to="/staff/shifts"
            className="press inline-flex h-11 items-center gap-1.5 rounded-[12px] border border-line bg-white px-4 text-[14px] font-semibold text-ink"
          >
            <Clock size={16} />
            我的班次
          </Link>
        }
      />

      <Card className="overflow-hidden bg-gradient-to-br from-brand to-brand-deep text-white">
        <div className="text-[12px] font-medium text-white/80">
          门店时间 · {store?.shortName ?? '当前门店'}
        </div>
        <div className="num mt-1 text-[38px] font-bold leading-none tracking-tight">
          {timeText}
        </div>
        <div className="mt-1 text-[12px] text-white/80">{dateText}</div>
      </Card>

      <div className="mt-3">
        {entriesQuery.isError ? (
          <ErrorState
            message={queryErrorMessage(entriesQuery.error)}
            onRetry={() => void entriesQuery.refetch()}
          />
        ) : entriesQuery.isLoading ? (
          <Card>
            <Spinner label="正在加载打卡状态…" />
          </Card>
        ) : (
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={cls(
                    'h-2.5 w-2.5 rounded-full',
                    openEntry ? 'bg-success' : 'bg-[#C9C5BD]',
                  )}
                />
                <span className="text-[14px] font-semibold text-ink">
                  {openEntry ? '已上班' : '未打卡'}
                </span>
              </div>
              {openEntry ? <Pill tone="success">计时中</Pill> : null}
            </div>

            {openEntry ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-[12px] bg-[#FBFAF8] p-3">
                  <div className="text-[11px] text-ink-3">上班时间</div>
                  <div className="num mt-0.5 text-[16px] font-bold text-ink">
                    {formatTime(openEntry.clockInAt)}
                  </div>
                </div>
                <div className="rounded-[12px] bg-[#FBFAF8] p-3">
                  <div className="text-[11px] text-ink-3">已工作</div>
                  <div className="num mt-0.5 text-[15px] font-bold text-brand-deep">
                    {formatElapsed(elapsedMs)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-small leading-5 text-ink-3">
                到达门店后点击下方按钮开始计时；下班时请记得点击下班打卡。
              </p>
            )}

            {notice ? (
              <div className="mt-3 flex items-start gap-2 rounded-[11px] bg-[#FEF4E4] px-3 py-2.5 text-[12px] leading-5 text-[#B97708]">
                <Info size={15} className="mt-0.5 shrink-0" />
                {notice}
              </div>
            ) : null}

            <Button
              size="lg"
              className="mt-4 w-full"
              variant={openEntry ? 'secondary' : 'primary'}
              loading={clockMutation.isPending}
              disabled={!storeId || clockMutation.isPending}
              onClick={() => clockMutation.mutate(openEntry ? 'out' : 'in')}
            >
              {openEntry ? '下班打卡' : '上班打卡'}
            </Button>
            <p className="mt-2 text-center text-[11px] text-ink-3">
              打卡会以当前登录账号和当前门店提交。
            </p>
          </Card>
        )}
      </div>

      <div className="mt-6">
        <SectionTitle title="今日班次" hint={formatDateFull(today)} />
        {shiftsQuery.isError ? (
          <ErrorState
            message={queryErrorMessage(shiftsQuery.error)}
            onRetry={() => void shiftsQuery.refetch()}
          />
        ) : shiftsQuery.isLoading ? (
          <Spinner label="正在加载今日班次…" />
        ) : shifts.length === 0 ? (
          <Card>
            <div className="text-[13px] font-semibold text-ink">今天没有排班</div>
            <p className="mt-1 text-small leading-5 text-ink-3">
              如需临时上班，请先联系店长确认。班次发布后会显示在这里。
            </p>
          </Card>
        ) : (
          <div className="space-y-2">
            {shifts.map((shift) => {
              const meta = SHIFT_STATUS_META[shift.status];
              return (
                <Card key={shift.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="num text-[16px] font-bold text-ink">
                        {shift.start}–{shift.end}
                      </div>
                      <div className="mt-0.5 text-[12px] text-ink-3">
                        {shift.staffName}
                        {shift.notes ? ` · ${shift.notes}` : ''}
                      </div>
                    </div>
                    <Pill tone={meta.tone}>{meta.label}</Pill>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-6">
        <SectionTitle
          title="近期打卡记录"
          hint={`${formatDate(entriesFrom)} – ${formatDate(today)}`}
        />
        {entriesQuery.isError ? (
          <ErrorState
            message={queryErrorMessage(entriesQuery.error)}
            onRetry={() => void entriesQuery.refetch()}
          />
        ) : entriesQuery.isLoading ? (
          <Spinner label="正在加载打卡记录…" />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title="暂无打卡记录"
            hint="上班打卡后，记录会显示在这里。"
          />
        ) : (
          <div className="space-y-2">
            {entries.map((entry) => (
              <Card key={entry.id}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13px] font-semibold text-ink">
                    {formatDateFull(entry.clockInAt)}
                  </div>
                  {entry.clockOutAt ? (
                    <Pill tone="default">已完成</Pill>
                  ) : (
                    <Pill tone="success">进行中</Pill>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-ink-3">
                  <span>上班 {formatTime(entry.clockInAt)}</span>
                  <span>·</span>
                  <span>
                    {entry.clockOutAt ? `下班 ${formatTime(entry.clockOutAt)}` : '尚未下班'}
                  </span>
                </div>
                <div className="mt-1 text-[12px] font-medium text-ink">
                  时长 {durationText(entry.clockInAt, entry.clockOutAt, now.getTime())}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Card className="mt-6 flex items-start gap-3 bg-[#FBFAF8]">
        <IconBadge tone="info">
          <ShieldCheck size={18} />
        </IconBadge>
        <div>
          <div className="text-[13px] font-semibold text-ink">考勤制度</div>
          <p className="mt-1 text-small leading-5 text-ink-3">
            按公司考勤制度，请本人打卡，不得代打卡。系统会记录打卡时间、门店和登录账号（含网络地址），供店长核对；本系统不读取、也不核验 GPS 定位。如遇无法打卡，请及时联系店长处理。
          </p>
        </div>
      </Card>
    </div>
  );
}

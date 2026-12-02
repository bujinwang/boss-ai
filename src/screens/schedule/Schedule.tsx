import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  PackagePlus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, EmptyState, IconBadge, Pill, SectionTitle, toneText } from '../../components/ui';
import {
  WEEK_DATES,
  getStore,
  shiftsFor,
  staffById,
  stores,
} from '../../data/mock';
import { cnDate, weekday } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { Shift, Tone } from '../../types';

const CENTRAL_SWAP_DATE = '2026-12-05';

/** 演示周固定按「周一 11/30 – 周日 12/6」讲；未知日期才回退到真实日历。 */
const WEEK_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function weekLabel(date: string): string {
  const index = WEEK_DATES.indexOf(date);
  return index >= 0 ? WEEK_LABELS[index] : weekday(date);
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function durationHours(shift: Shift): number {
  return (toMinutes(shift.end) - toMinutes(shift.start)) / 60;
}

function hoursText(hours: number): string {
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
}

function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}/${d}`;
}

function MiniStat({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <div className="min-w-0 rounded-[11px] bg-[#F8F7F4] px-2 py-2">
      <div className="truncate text-[10px] font-medium text-ink-3">{label}</div>
      <div className={`num mt-0.5 truncate text-[16px] font-bold leading-5 ${toneText[tone]}`}>
        {value}
      </div>
      {hint ? <div className="truncate text-[9px] text-ink-3">{hint}</div> : null}
    </div>
  );
}

function ShiftRow({
  shift,
  showStore,
  swapped,
}: {
  shift: Shift;
  showStore: boolean;
  swapped: boolean;
}) {
  const staff = staffById(shift.staffId);
  const store = getStore(shift.storeId);
  const unresolved = shift.status === 'swap-pending' && !swapped;

  return (
    <div
      className={`flex items-center gap-2.5 rounded-[12px] px-3 py-2.5 ${
        unresolved
          ? 'border border-danger/25 bg-[#FDECEC]'
          : swapped
            ? 'border border-success/25 bg-[#E8F6EF]'
            : 'bg-[#F8F7F4]'
      }`}
    >
      <div className="w-[82px] shrink-0">
        <div className={`num whitespace-nowrap text-[12px] font-bold ${unresolved ? 'text-danger' : 'text-ink'}`}>
          {shift.start}–{shift.end}
        </div>
        <div className="text-[9.5px] text-ink-3">{hoursText(durationHours(shift))}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className={`truncate text-[13.5px] font-bold ${unresolved ? 'text-danger' : 'text-ink'}`}>
            {swapped ? 'Amy' : (staff?.name ?? '待定员工')}
          </span>
          {staff?.role === '店长' ? (
            <span className="shrink-0 rounded-pill bg-white px-1.5 py-[1px] text-[9px] font-semibold text-ink-3">
              店长
            </span>
          ) : null}
        </div>
        {showStore ? <div className="truncate text-[10px] text-ink-3">{store?.short}</div> : null}
        {unresolved && shift.conflict ? (
          <div className="truncate text-[10px] font-medium text-danger/80">{shift.conflict}</div>
        ) : null}
      </div>
      {unresolved ? (
        <Pill tone="danger" className="shrink-0">
          <AlertTriangle size={11} /> 待顶班
        </Pill>
      ) : swapped ? (
        <Pill tone="success" className="shrink-0">
          <BadgeCheck size={11} /> 已顶班 · 已通知
        </Pill>
      ) : shift.status === 'open' ? (
        <Pill tone="warn" className="shrink-0">
          待排班
        </Pill>
      ) : shift.status === 'done' ? (
        <Pill tone="default" className="shrink-0">
          已完成
        </Pill>
      ) : (
        <span className="flex shrink-0 items-center gap-0.5 text-[10.5px] font-semibold text-success">
          <CheckCircle2 size={13} /> 已确认
        </span>
      )}
    </div>
  );
}

function ActionRow({
  icon,
  tone,
  title,
  desc,
  onClick,
}: {
  icon: ReactNode;
  tone: Tone;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="press flex w-full items-center gap-3 rounded-[14px] border border-line/70 bg-white px-3 py-2.5 text-left shadow-sm"
    >
      <IconBadge tone={tone}>{icon}</IconBadge>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold text-ink">{title}</span>
        <span className="block truncate text-[10.5px] text-ink-3">{desc}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" />
    </button>
  );
}

export function Schedule() {
  const navigate = useNavigate();
  const storeId = useAppStore((s) => s.storeId);
  const swapApproved = useAppStore((s) => s.swapApproved);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const setToast = useAppStore((s) => s.setToast);

  const [selectedDate, setSelectedDate] = useState(CENTRAL_SWAP_DATE);

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  const currentStore = getStore(storeId);
  const weekShifts = shiftsFor(storeId);
  const isApprovedShift = (s: Shift) =>
    swapApproved && s.staffId === 'c1' && s.date === CENTRAL_SWAP_DATE;
  const unresolvedShifts = weekShifts.filter(
    (s) => s.status === 'swap-pending' && !isApprovedShift(s),
  );
  const conflictCount = unresolvedShifts.length;
  const pendingCount = conflictCount;
  const conflictDates = new Set(unresolvedShifts.map((s) => s.date));
  const totalHours = weekShifts.reduce((sum, s) => sum + durationHours(s), 0);

  const dayShifts = weekShifts.filter((s) => s.date === selectedDate);
  const dayHours = dayShifts.reduce((sum, s) => sum + durationHours(s), 0);
  const dayUnresolved = dayShifts.filter(
    (s) => s.status === 'swap-pending' && !isApprovedShift(s),
  );
  const sortedDayShifts = [...dayShifts].sort((a, b) => a.start.localeCompare(b.start));
  const groups = stores
    .map((st) => ({
      store: st,
      list: sortedDayShifts.filter((s) => s.storeId === st.id),
    }))
    .filter((g) => g.list.length > 0);

  const centralSwapVisible =
    (storeId === 'all' || storeId === 'central') && selectedDate === CENTRAL_SWAP_DATE;
  const centralSwapShift = dayShifts.find((s) => s.staffId === 'c1');

  return (
    <div className="pb-28">
      <PageHeader
        title="排班"
        subtitle="冲突高亮 · 换班审批 · 阿省《就业标准法》"
        eyebrow="SCHEDULE"
      />

      <div className="px-5">
        <div className="rounded-card bg-white p-4 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-ink">本周概览</div>
              <div className="mt-0.5 truncate text-[10.5px] text-ink-3">
                11月30日–12月6日 · {storeId === 'all' ? '三家店合计' : (currentStore?.short ?? '本店')}
              </div>
            </div>
            <Pill tone={conflictCount ? 'danger' : 'success'}>
              {conflictCount ? `${conflictCount} 个待处理` : '0 冲突'}
            </Pill>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            <MiniStat label="班次" value={`${weekShifts.length}`} hint="个" />
            <MiniStat label="总工时" value={hoursText(totalHours)} hint="周累计" />
            <MiniStat
              label="冲突"
              value={`${conflictCount}`}
              hint={conflictCount ? '需顶班' : '全部合规'}
              tone={conflictCount ? 'danger' : 'success'}
            />
            <MiniStat
              label="待审批"
              value={`${pendingCount}`}
              hint={pendingCount ? '换班申请' : '无待办'}
              tone={pendingCount ? 'warn' : 'default'}
            />
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 border-t border-line/70 pt-2 text-[10px] text-ink-3">
            <ShieldCheck size={12} className="shrink-0 text-success" />
            已验证：周工时 ≤44h · 班次间隔 ≥11h · 食品岗位持证
          </div>
        </div>

        <div className="mt-3 flex gap-1.5">
          {WEEK_DATES.map((date) => {
            const active = date === selectedDate;
            const hasConflict = conflictDates.has(date);
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelectedDate(date)}
                className={`press relative flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center rounded-[12px] py-2 ${
                  active
                    ? 'bg-brand text-white shadow-float'
                    : 'border border-line bg-white text-ink'
                }`}
              >
                <span className={`text-[10px] font-medium ${active ? 'text-white/80' : 'text-ink-3'}`}>
                  {weekLabel(date)}
                </span>
                <span className="num mt-0.5 text-[12px] font-bold">{shortDate(date)}</span>
                {hasConflict ? (
                  <span
                    className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-white' : 'bg-danger'
                    }`}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {centralSwapVisible && centralSwapShift ? (
          swapApproved ? (
            <div className="mt-3 flex items-start gap-2.5 rounded-card border border-success/25 bg-[#E8F6EF] p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white text-success shadow-sm">
                <BadgeCheck size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-bold text-success">周六班次已顶班，已通知</div>
                <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
                  Amy 顶替小陈 10:00–18:00，本周 36h，间隔 ≥11h，符合阿省规则。小陈和 Amy
                  都收到短信 + App 通知了。
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-card border border-danger/25 bg-[#FDECEC] p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white text-danger shadow-sm">
                  <AlertTriangle size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-bold text-danger">
                    周六 10:00–18:00 小陈请假，待顶班
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
                    市中心店收银岗空出 8 小时。Amy 有食品处理证、本周 28h，顶班后 36h，不超
                    44h 上限；周杰无证，已排除。
                  </p>
                  <Btn
                    size="md"
                    className="mt-2"
                    onClick={() => ask('小陈请假了谁来顶')}
                  >
                    让掌柜找人
                    <ArrowRight size={15} />
                  </Btn>
                </div>
              </div>
            </div>
          )
        ) : null}

        <div className="mt-3 rounded-card bg-white p-3.5 shadow-card">
          <div className="mb-2.5 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-ink">
                {cnDate(selectedDate)} {weekLabel(selectedDate)}
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-3">
                {dayShifts.length} 个班次 · {hoursText(dayHours)} 人力
              </div>
            </div>
            {dayUnresolved.length ? (
              <Pill tone="danger" className="shrink-0">
                {dayUnresolved.length} 个待顶班
              </Pill>
            ) : (
              <Pill tone="success" className="shrink-0">
                <CheckCircle2 size={11} /> 0 冲突
              </Pill>
            )}
          </div>

          {dayShifts.length === 0 ? (
            <EmptyState
              icon={<CalendarDays size={20} />}
              title="这天还没有班次"
              hint="让掌柜排一下，或点上方的日期看看"
            />
          ) : storeId === 'all' ? (
            <div className="space-y-2.5">
              {groups.map((group) => (
                <div key={group.store.id}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-[11px] font-bold text-ink">{group.store.short}</span>
                    <span className="h-px flex-1 bg-line" />
                    <span className="text-[10px] text-ink-3">{group.list.length} 人</span>
                  </div>
                  <div className="space-y-1.5">
                    {group.list.map((shift) => (
                      <ShiftRow
                        key={shift.id}
                        shift={shift}
                        showStore
                        swapped={isApprovedShift(shift)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5">
              {sortedDayShifts.map((shift) => (
                <ShiftRow
                  key={shift.id}
                  shift={shift}
                  showStore={false}
                  swapped={isApprovedShift(shift)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle title="排班助手" hint="点一下，不用切页" />
        <div className="space-y-2">
          <ActionRow
            icon={<Sparkles size={17} />}
            tone="info"
            title="排这周末的班"
            desc="周六小陈请假，Amy 可顶班，一次排完"
            onClick={() => ask('帮我排下这周末的班')}
          />
          <ActionRow
            icon={<PackagePlus size={17} />}
            tone="warn"
            title="去进货页看备货"
            desc="珍珠、杯盖低于安全线，顺路补上"
            onClick={() => navigate('/procurement')}
          />
          <ActionRow
            icon={<ClipboardList size={17} />}
            tone="success"
            title="查看员工任务"
            desc="备料、盘点、临期处理分别谁在盯"
            onClick={() => navigate('/staff/tasks')}
          />
          <ActionRow
            icon={<ShieldCheck size={17} />}
            tone="default"
            title="查看合规规则"
            desc="周工时、休息间隔、食品证要求"
            onClick={() =>
              setToast('阿省规则：周工时 ≤44h、班次间隔 ≥11h、食品岗位须持食品处理证')
            }
          />
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        班表数据为 mock · 合规规则按阿省《就业标准法》演示 · 不接真实考勤
      </p>
    </div>
  );
}

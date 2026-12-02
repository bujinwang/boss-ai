import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Clock3,
  ListChecks,
  LogIn,
  MapPin,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, EmptyState, Pill, SectionTitle } from '../../components/ui';
import { DEMO_TODAY, WEEK_DATES, shiftsFor } from '../../data/mock';
import { cnDate, weekday } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { Shift } from '../../types';

const STORE_ID = 'central';
const STAFF_ID = 'c1';
const STORE_LABEL = '市中心店';

export function StaffShifts() {
  const navigate = useNavigate();
  const swapApproved = useAppStore((s) => s.swapApproved);
  const [selectedDate, setSelectedDate] = useState(DEMO_TODAY);

  const myShifts = shiftsFor(STORE_ID).filter((s) => s.staffId === STAFF_ID);
  const dayShifts = myShifts.filter((s) => s.date === selectedDate);
  const shiftDates = new Set(myShifts.map((s) => s.date));

  return (
    <div className="pb-28">
      <PageHeader
        title="我的班次"
        subtitle="陈晓 · 市中心店 · 本周 32 小时"
        eyebrow="MY SHIFTS"
        showStore={false}
        right={<Pill tone="success">在职</Pill>}
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-white/65">本周排班</span>
              <span className="rounded-pill bg-success/20 px-2 py-0.5 text-[11px] font-bold text-[#7BE0B0]">
                正常
              </span>
            </div>
            <div className="num mt-1 text-[26px] font-bold leading-[32px] tracking-tight">
              32 小时
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">本周班次</div>
                <div className="num text-[15px] font-bold">4 个</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">本周工时</div>
                <div className="num text-[15px] font-bold">32 小时</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">下次上班</div>
                <div className="num text-[15px] font-bold text-[#FFB392]">今天 10:00</div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2">
          <Btn size="lg" onClick={() => navigate('/staff/clock')}>
            <LogIn size={18} />
            上班打卡
          </Btn>
          <Btn variant="ghost" size="lg" onClick={() => navigate('/staff/tasks')}>
            <ListChecks size={18} />
            查看今日任务
          </Btn>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-[12px] bg-[#F5F4F0] px-3 py-2.5 text-[11px] leading-4 text-ink-3">
          <Bell size={14} className="mt-0.5 shrink-0" />
          <span>上班提醒会在班次前 1 小时推送（演示 mock）。</span>
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle
          title="本周班次"
          hint="点日期看当天安排"
          action={
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-3">
              <CalendarDays size={13} />
              11/30 – 12/6
            </span>
          }
        />

        <div className="flex gap-1.5">
          {WEEK_DATES.map((date) => {
            const active = date === selectedDate;
            const hasShift = shiftDates.has(date);
            const [, month, day] = date.split('-').map(Number);
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelectedDate(date)}
                className={`press flex min-h-[62px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[13px] border ${
                  active
                    ? 'border-brand bg-brand text-white shadow-float'
                    : 'border-line/70 bg-white text-ink'
                }`}
              >
                <span className={`text-[10px] font-medium ${active ? 'text-white/80' : 'text-ink-3'}`}>
                  {weekday(date).replace('周', '')}
                </span>
                <span className="num text-[13px] font-bold leading-4">
                  {month}/{day}
                </span>
                <span
                  className={`h-1 w-1 rounded-full ${
                    hasShift ? (active ? 'bg-white' : 'bg-brand') : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="mt-2.5">
          {dayShifts.length === 0 ? (
            <Card>
              <EmptyState
                icon={<CalendarDays size={20} />}
                title="这天没有班次"
                hint="在家好好休息，或看看别的日期。"
              />
            </Card>
          ) : (
            <div className="space-y-2.5">
              {dayShifts.map((shift) => (
                <ShiftCard
                  key={shift.id}
                  shift={shift}
                  swapApproved={swapApproved}
                  onOpenSwap={() => navigate('/staff/clock')}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        班表由店长排定 · 换班需王梅审批 · 演示数据为 mock
      </p>
    </div>
  );
}

function ShiftCard({
  shift,
  swapApproved,
  onOpenSwap,
}: {
  shift: Shift;
  swapApproved: boolean;
  onOpenSwap: () => void;
}) {
  const pending = shift.status === 'swap-pending';

  return (
    <Card className="border border-line/60">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-ink">{cnDate(shift.date)} {weekday(shift.date)}</div>
          <div className="num mt-0.5 text-[24px] font-bold leading-8 tracking-tight text-ink">
            {shift.start}–{shift.end}
          </div>
        </div>
        {pending ? (
          swapApproved ? (
            <Pill tone="success">已顶班</Pill>
          ) : (
            <Pill tone="danger">待换班</Pill>
          )
        ) : (
          <Pill tone="success">已确认</Pill>
        )}
      </div>

      <div className="mt-2 flex items-center gap-3 text-[12px] text-ink-3">
        <span className="inline-flex items-center gap-1">
          <MapPin size={13} />
          {STORE_LABEL}
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock3 size={13} />
          8 小时
        </span>
        <span className="inline-flex items-center gap-1">
          <CalendarDays size={13} />
          陈晓
        </span>
      </div>

      {pending ? (
        swapApproved ? (
          <div className="mt-3 rounded-[12px] bg-[#E8F6EF] px-3 py-2.5">
            <div className="text-[12.5px] font-bold text-success">已由 Amy 顶班 · 已通知</div>
            <div className="mt-0.5 text-[10.5px] leading-4 text-success/80">
              王梅已批准换班，Amy 已确认周六 10:00–18:00 顶班。
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-[12px] bg-[#FDECEC] px-3 py-2.5">
            <div className="text-[12.5px] font-bold text-danger">
              已发起换班 · 等待王梅审批
            </div>
            <div className="mt-0.5 text-[10.5px] leading-4 text-danger/80">
              原因：发烧，需就医休息。审批通过后会通知顶班同事。
            </div>
            <button
              type="button"
              onClick={onOpenSwap}
              className="press mt-2 inline-flex h-9 items-center gap-0.5 text-[11.5px] font-bold text-danger"
            >
              查看换班
              <ArrowRight size={12} />
            </button>
          </div>
        )
      ) : null}
    </Card>
  );
}

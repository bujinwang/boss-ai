import {
  Check,
  ClipboardList,
  Clock3,
  Package,
  RefreshCw,
  Sparkles,
  SprayCan,
  Timer,
  UserRound,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, ProgressBar, SectionTitle, toneSoft } from '../../components/ui';
import { tasksFor } from '../../data/mock';
import { useAppStore } from '../../store/useAppStore';
import type { StaffTask, Tone } from '../../types';

const KIND_META: Record<StaffTask['kind'], { icon: typeof Package; tone: Tone }> = {
  备料: { icon: Package, tone: 'info' },
  清洁: { icon: SprayCan, tone: 'success' },
  盘点: { icon: ClipboardList, tone: 'warn' },
  临期: { icon: Timer, tone: 'danger' },
};

export function StaffTasks() {
  const tasks = tasksFor('central');
  const tasksDone = useAppStore((s) => s.tasksDone);
  const toggleTask = useAppStore((s) => s.toggleTask);
  const setToast = useAppStore((s) => s.setToast);

  const isDone = (t: StaffTask) => (tasksDone.includes(t.id) ? !t.done : t.done);
  const doneCount = tasks.filter(isDone).length;
  const remaining = tasks.length - doneCount;
  const progress = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  const onToggle = (t: StaffTask) => {
    const wasDone = isDone(t);
    toggleTask(t.id);
    setToast(wasDone ? `已取消完成 · ${t.title}` : `已完成 · ${t.title}`);
  };

  const onRedispatch = () => {
    setToast('已按最新营业预测重新派发 4 个任务');
  };

  return (
    <div className="pb-28">
      <PageHeader
        title="今日任务"
        subtitle="AI 按明日营业预测派发 · 完成后打勾"
        eyebrow="TASKS"
        showStore={false}
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-[11.5px] font-medium text-white/65">今日进度</div>
                <div className="num mt-0.5 text-[28px] font-bold leading-[34px] tracking-tight">
                  已完成 {doneCount} / {tasks.length}
                </div>
              </div>
              <span className="num rounded-pill bg-white/10 px-2.5 py-1 text-[12px] font-bold text-[#FFB392]">
                {progress}%
              </span>
            </div>
            <ProgressBar value={progress} tone="success" className="mt-3" />
            <p className="mt-2 text-[11.5px] leading-[17px] text-white/70">
              {remaining > 0
                ? `还有 ${remaining} 个没完成，最晚 17:00 前。`
                : '全部完成了，收店前再检查一遍设备。'}
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-3 rounded-card border border-brand/15 bg-gradient-to-br from-brand-soft to-[#FFF9F4] p-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white text-brand-deep shadow-sm">
            <Sparkles size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-bold text-ink">AI 按预测派发</div>
            <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
              按周六 + 低温备料预测生成，优先安排临期和高峰期备料。
            </p>
            <Btn variant="ghost" size="sm" className="mt-2" onClick={onRedispatch}>
              <RefreshCw size={13} />
              重新派发
            </Btn>
          </div>
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle title="任务清单" hint="点一下打勾，再点取消" />
        <div className="space-y-2">
          {tasks.map((t) => {
            const done = isDone(t);
            const meta = KIND_META[t.kind];
            const Icon = meta.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onToggle(t)}
                className={`press flex min-h-[60px] w-full items-center gap-3 rounded-[14px] border bg-white px-3 py-2.5 text-left shadow-sm ${
                  done ? 'border-line/60 opacity-70' : 'border-line/70'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                    done
                      ? 'border-success bg-success text-white'
                      : 'border-[#D9D6CF] bg-white text-transparent'
                  }`}
                >
                  <Check size={13} strokeWidth={3} />
                </span>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${toneSoft[meta.tone]} ${
                    done ? 'grayscale' : ''
                  }`}
                >
                  <Icon size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-[13px] font-semibold leading-[18px] ${
                      done ? 'text-ink-3 line-through' : 'text-ink'
                    }`}
                  >
                    {t.title}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-ink-3">
                    <span className="inline-flex items-center gap-0.5">
                      <UserRound size={11} />
                      {t.assignee}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock3 size={11} />
                      {t.due}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        任务完成会同步给店长 · 演示数据为 mock
      </p>
    </div>
  );
}

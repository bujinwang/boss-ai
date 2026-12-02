import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Clock3,
  LogIn,
  LogOut,
  MapPin,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, Pill, SectionTitle } from '../../components/ui';
import { DEMO_TODAY, staffFor } from '../../data/mock';
import { cnDateFull } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { FlowAction } from '../../types';

const STORE_LABEL = '市中心店';
const STAFF_ID = 'c1';
const SWAP_SHIFT_LABEL = '周六 12月5日 10:00–18:00';

type PunchState = 'idle' | 'in' | 'out';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function StaffClock() {
  const setToast = useAppStore((s) => s.setToast);
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const swapApproved = useAppStore((s) => s.swapApproved);

  const [now, setNow] = useState(() => new Date());
  const [punch, setPunch] = useState<PunchState>('idle');
  const [reason, setReason] = useState('发烧，需就医休息');

  const teammates = staffFor('central')
    .filter((s) => s.id !== STAFF_ID && s.role === '员工')
    .slice(0, 3);
  const [targetId, setTargetId] = useState(teammates[0]?.id ?? 'c2');
  const target = teammates.find((s) => s.id === targetId) ?? teammates[0];

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const onPunch = () => {
    if (punch === 'idle') {
      setPunch('in');
      setToast('打卡成功 · 09:58 · 市中心店');
      return;
    }
    if (punch === 'in') {
      setPunch('out');
      setToast('下班打卡成功 · 18:02 · 市中心店');
    }
  };

  const onSubmitSwap = () => {
    if (!target || !reason.trim()) return;
    const action: FlowAction = {
      id: 'staff-swap-request',
      label: '提交换班申请',
      tone: 'primary',
      kind: 'confirm',
      effect: 'generic',
      confirmTitle: '确认提交换班申请？',
      confirmLines: [
        '12月5日 10:00–18:00',
        `换给 ${target.name}`,
        '提交后先做合规检查，再由王梅审批',
      ],
      toast: '换班申请已提交，等待王梅审批',
    };
    requestConfirm(action, '员工换班');
  };

  const punchLabel = punch === 'idle' ? '上班打卡' : punch === 'in' ? '下班打卡' : '今日已完成';
  const statusPill =
    punch === 'idle' ? (
      <Pill tone="warn">未打卡</Pill>
    ) : punch === 'in' ? (
      <Pill tone="success">已打卡</Pill>
    ) : (
      <Pill tone="info">已下班</Pill>
    );

  const timeline = [
    {
      title: '已提交',
      detail: '12月2日 10:31 · 陈晓发起',
      done: true,
    },
    {
      title: '合规检查通过',
      detail: '食品处理证有效 · 换班后周工时 40 小时内',
      done: true,
    },
    swapApproved
      ? {
          title: '已批准 · 已通知 Amy',
          detail: '王梅已批准，Amy 已确认顶班',
          done: true,
        }
      : {
          title: '待店长审批',
          detail: '王梅今天 18:00 前处理',
          done: false,
        },
  ];

  return (
    <div className="pb-28">
      <PageHeader
        title="打卡 / 换班"
        subtitle="到店打卡 · 发起换班申请"
        eyebrow="CLOCK IN"
        showStore={false}
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative text-center">
            <div className="text-[11px] font-medium text-white/55">当前时间</div>
            <div className="num mt-0.5 text-[40px] font-bold leading-[48px] tracking-tight">
              {clock}
            </div>
            <div className="text-[12px] text-white/70">
              {cnDateFull(DEMO_TODAY)} · {STORE_LABEL}
            </div>
          </div>
        </div>

        <section className="pt-4">
          <SectionTitle title="今日班次" hint="陈晓 · 10:00–18:00" />
          <Card className="border border-line/60">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="num text-[24px] font-bold leading-8 tracking-tight text-ink">
                  10:00–18:00
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px] text-ink-3">
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} />
                    {STORE_LABEL}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <UserRound size={13} />
                    陈晓
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock3 size={13} />
                    8 小时
                  </span>
                </div>
              </div>
              {statusPill}
            </div>

            <Btn
              size="lg"
              variant={punch === 'out' ? 'ghost' : 'primary'}
              className="mt-3"
              disabled={punch === 'out'}
              onClick={onPunch}
            >
              {punch === 'out' ? <Check size={18} /> : punch === 'in' ? <LogOut size={18} /> : <LogIn size={18} />}
              {punchLabel}
            </Btn>

            {punch !== 'idle' ? (
              <p className="mt-2 text-center text-[11px] text-success">
                上班打卡 09:58 · 定位已记录
              </p>
            ) : (
              <p className="mt-2 text-center text-[11px] text-ink-3">
                到店后点上方按钮打卡，系统会校验门店定位。
              </p>
            )}
          </Card>
        </section>

        <div className="mt-3 flex items-start gap-2.5 rounded-card border border-line/70 bg-white px-3.5 py-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#F5F4F0] text-ink-3">
            <MapPin size={15} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[12px] font-semibold text-ink">
              <ShieldCheck size={13} />
              防代打校验
            </div>
            <p className="mt-0.5 text-[11px] leading-4 text-ink-3">
              需在门店 200m 内打卡，记录设备与定位，代打会被标记。
            </p>
          </div>
        </div>
      </div>

      <section className="px-5 pt-5">
        <SectionTitle title="发起换班申请" hint="周六发烧，换给同事顶班" />

        <Card className="border border-line/60">
          <div className="flex items-center gap-2 text-[13px] font-bold text-ink">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand-soft text-brand-deep">
              <ArrowRightLeft size={15} />
            </span>
            换班信息
          </div>

          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="swap-shift" className="mb-1 block text-[11px] font-semibold text-ink-3">
                选择班次
              </label>
              <div className="relative">
                <select
                  id="swap-shift"
                  value="sat-1206"
                  onChange={() => undefined}
                  className="h-11 w-full appearance-none rounded-[12px] border border-line bg-[#FBFAF8] px-3 pr-9 text-[13px] font-medium text-ink outline-none focus:border-brand"
                >
                  <option value="sat-1206">{SWAP_SHIFT_LABEL}</option>
                </select>
                <ChevronDown
                  size={16}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3"
                />
              </div>
            </div>

            <div>
              <label htmlFor="swap-target" className="mb-1 block text-[11px] font-semibold text-ink-3">
                换给谁
              </label>
              <div className="relative">
                <select
                  id="swap-target"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="h-11 w-full appearance-none rounded-[12px] border border-line bg-[#FBFAF8] px-3 pr-9 text-[13px] font-medium text-ink outline-none focus:border-brand"
                >
                  {teammates.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.id === 'c2' ? '（Amy）' : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={16}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3"
                />
              </div>
            </div>

            <div>
              <label htmlFor="swap-reason" className="mb-1 block text-[11px] font-semibold text-ink-3">
                原因
              </label>
              <textarea
                id="swap-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder="简单说明原因，店长审批会看到"
                className="w-full resize-none rounded-[12px] border border-line bg-[#FBFAF8] px-3 py-2.5 text-[13px] leading-5 text-ink outline-none placeholder:text-ink-3/70 focus:border-brand"
              />
            </div>
          </div>

          <Btn size="lg" className="mt-1" disabled={!reason.trim()} onClick={onSubmitSwap}>
            <ArrowRightLeft size={17} />
            提交换班申请
          </Btn>
          <p className="mt-2 text-center text-[10.5px] leading-4 text-ink-3">
            提交后先做合规检查，再由王梅审批 · 演示 mock
          </p>
        </Card>

        <div className="mt-3 rounded-[14px] border border-line/70 bg-white px-4 py-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="text-[12.5px] font-bold text-ink">申请状态</div>
            <span className="text-[10.5px] text-ink-3">12月5日 班次</span>
          </div>
          <div className="mt-2.5">
            {timeline.map((step, i) => (
              <div key={step.title} className="flex gap-2.5">
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      step.done ? 'bg-success text-white' : 'bg-brand text-white'
                    }`}
                  >
                    {step.done ? <Check size={11} strokeWidth={3} /> : <Clock3 size={11} />}
                  </span>
                  {i < timeline.length - 1 ? (
                    <span
                      className={`w-px flex-1 ${step.done ? 'bg-success/40' : 'bg-line'}`}
                    />
                  ) : null}
                </div>
                <div className="min-w-0 pb-3">
                  <div
                    className={`text-[12px] font-semibold ${
                      step.done ? 'text-success' : 'text-ink'
                    }`}
                  >
                    {step.title}
                  </div>
                  <div className="text-[10.5px] leading-4 text-ink-3">{step.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        打卡与换班记录会同步给店长王梅 · 演示数据为 mock
      </p>
    </div>
  );
}

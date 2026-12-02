import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  Crown,
  Eye,
  LayoutGrid,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, IconBadge, Pill, SectionTitle } from '../../components/ui';
import { useAppStore } from '../../store/useAppStore';
import type { Role } from '../../types';

type NotifyKey = 'conflict' | 'daily' | 'cra';

const ROLES: { value: Role; label: string }[] = [
  { value: 'boss', label: '老板' },
  { value: 'manager', label: '店长' },
  { value: 'staff', label: '员工' },
];

const PERMISSIONS: Record<Role, { scope: string; approve: string; pages: string }> = {
  boss: {
    scope: '全部 3 家店 · 市中心 / 西茂 / 南门',
    approve: '排班、集中采购、付款、税务',
    pages: '老板版 6 大模块 · 全部 AI 流程',
  },
  manager: {
    scope: '仅市中心店 · 本店营收 / 班表 / 库存',
    approve: '换班审批、店内任务指派',
    pages: '首页 / 排班 / 进货 / 收银 / 我的店',
  },
  staff: {
    scope: '仅市中心店 · 只看自己的班次与工资',
    approve: '无审批权，可发起换班申请',
    pages: '员工版 5 页 · 班次 / 任务 / 沟通 / 工资 / 我的',
  },
};

const NOTIFY_ROWS: { key: NotifyKey; label: string; hint: string }[] = [
  { key: 'conflict', label: '排班冲突', hint: '有人请假、顶班或超工时，第一时间提醒' },
  { key: 'daily', label: '每日对账', hint: '现金差额、平台到账异常，当晚推送' },
  { key: 'cra', label: 'CRA 提前提醒', hint: 'GST 与工资税到期前 7 天提醒' },
];

export function Profile() {
  const navigate = useNavigate();
  const role = useAppStore((s) => s.role);
  const subscription = useAppStore((s) => s.subscription);
  const setRole = useAppStore((s) => s.setRole);
  const setStore = useAppStore((s) => s.setStore);
  const setSubscription = useAppStore((s) => s.setSubscription);
  const setToast = useAppStore((s) => s.setToast);
  const startDemo = useAppStore((s) => s.startDemo);
  const resetDemoData = useAppStore((s) => s.resetDemoData);

  const [notify, setNotify] = useState<Record<NotifyKey, boolean>>({
    conflict: true,
    daily: true,
    cra: false,
  });

  const identity =
    role === 'boss'
      ? {
          name: '王老板',
          sub: `3 家店 · ${subscription === 'pro' ? 'Pro 订阅' : '试用中'}`,
          avatar: '王',
          tag: '老板',
        }
      : role === 'manager'
        ? {
            name: '王梅',
            sub: '市中心店店长 · 8 人团队',
            avatar: '王',
            tag: '店长',
          }
        : {
            name: '陈晓',
            sub: '市中心店员工 · 本周 32h',
            avatar: '陈',
            tag: '员工',
          };

  const permission = PERMISSIONS[role];
  const permissionRows = [
    { label: '可见范围', value: permission.scope, icon: Eye, tone: 'info' as const },
    { label: '审批权', value: permission.approve, icon: ShieldCheck, tone: 'warn' as const },
    { label: '可操作页面', value: permission.pages, icon: LayoutGrid, tone: 'success' as const },
  ];

  const switchRole = (next: Role) => {
    setRole(next);
    if (next === 'boss') {
      setStore('all');
      navigate('/');
      setToast('已切换到老板视角：可查看全部 3 家店');
      return;
    }
    setStore('central');
    if (next === 'manager') {
      navigate('/');
      setToast('已切换到店长视角：只看市中心店 + 换班审批');
    } else {
      navigate('/staff/shifts');
      setToast('已切换到员工视角：员工版 5 页');
    }
  };

  const toggleNotify = (key: NotifyKey, label: string) => {
    const next = !notify[key];
    setNotify({ ...notify, [key]: next });
    setToast(`已${next ? '开启' : '关闭'} ${label}提醒`);
  };

  const toggleSubscription = () => {
    const next = subscription === 'pro' ? 'trial' : 'pro';
    setSubscription(next);
    setToast(
      next === 'pro'
        ? '已切回 Pro：C$79/店/月 · 3 家店合计 C$237/月'
        : '已切换到试用中：功能不变，14 天后续费',
    );
  };

  const runDemo = () => {
    setRole('boss');
    setStore('all');
    navigate('/');
    void startDemo();
  };

  const enterStaff = () => {
    setRole('staff');
    setStore('central');
    navigate('/staff/shifts');
    setToast('已进入员工版：陈晓的 5 个页面');
  };

  const tools = [
    {
      label: '一键演示 5 大痛点',
      hint: '自动跑完排班、进货、对账、税务、经营 5 个流程',
      icon: Play,
      tone: 'info' as const,
      onClick: runDemo,
    },
    {
      label: '重置演示数据',
      hint: '清空操作时间线、已确认动作和任务状态',
      icon: RotateCcw,
      tone: 'warn' as const,
      onClick: resetDemoData,
    },
    {
      label: '进入员工版',
      hint: '切换到陈晓视角，直达员工班次页',
      icon: Smartphone,
      tone: 'success' as const,
      onClick: enterStaff,
    },
  ];

  return (
    <div className="pb-28">
      <PageHeader
        title="我的"
        subtitle="身份、通知与订阅"
        eyebrow="PROFILE"
        showStore={false}
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-brand to-[#FF9A6C] p-5 text-white shadow-float">
          <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15 blur-xl" />
          <div className="relative flex items-center gap-3.5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/20 text-[22px] font-bold backdrop-blur">
              {identity.avatar}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[22px] font-bold leading-7">{identity.name}</div>
              <div className="mt-0.5 truncate text-[12px] text-white/80">{identity.sub}</div>
            </div>
            <span className="shrink-0 rounded-pill bg-white/20 px-3 py-1.5 text-[12px] font-semibold backdrop-blur">
              {identity.tag}
            </span>
          </div>
        </div>
      </div>

      <section className="px-5 pt-3">
        <div className="grid grid-cols-3 gap-1 rounded-card bg-white p-1.5 shadow-card">
          {ROLES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={role === r.value}
              onClick={() => switchRole(r.value)}
              className={`press flex h-11 items-center justify-center rounded-[10px] text-[13px] font-semibold ${
                role === r.value
                  ? 'bg-brand text-white shadow-sm'
                  : 'text-ink-3'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="mt-2 px-1 text-[10.5px] leading-4 text-ink-3">
          切换后权限即时生效，三家店仍共用同一套演示数据。
        </p>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="当前权限" hint={`${identity.tag}视角能做什么`} />
        <div className="rounded-card bg-white px-4 shadow-card">
          <div className="divide-y divide-line/70">
            {permissionRows.map((row) => {
              const Icon = row.icon;
              return (
                <div key={row.label} className="flex items-start gap-3 py-3">
                  <IconBadge tone={row.tone}>
                    <Icon size={16} />
                  </IconBadge>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-semibold text-ink-3">{row.label}</div>
                    <div className="mt-0.5 text-[13px] font-medium leading-5 text-ink">
                      {row.value}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="订阅" hint="演示版不接真实支付" />
        <div className="rounded-card bg-white p-4 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[15px] font-bold text-ink">掌柜 Pro</span>
                <Pill tone={subscription === 'pro' ? 'success' : 'warn'}>
                  {subscription === 'pro' ? '已订阅' : '试用中'}
                </Pill>
              </div>
              <p className="mt-1 text-[12px] leading-5 text-ink-3">
                <span className="num font-semibold text-ink">C$79</span> / 店 / 月 · 3 家店合计{' '}
                <span className="num font-semibold text-ink">C$237</span> / 月
              </p>
              <p
                className={`mt-0.5 text-[11px] font-medium ${
                  subscription === 'pro' ? 'text-success' : 'text-[#B97708]'
                }`}
              >
                {subscription === 'pro'
                  ? '已订阅 · 下次续费 2027-01-02'
                  : '试用中 · 2026-12-16 到期'}
              </p>
            </div>
            <IconBadge tone="info">
              <Crown size={17} />
            </IconBadge>
          </div>
          <div className="mt-3 flex gap-2">
            <Btn
              variant="ghost"
              className="flex-1"
              onClick={() =>
                setToast('演示版不接支付：Pro C$79/店/月，含全部核心闭环')
              }
            >
              管理订阅
            </Btn>
            <Btn variant="soft" className="flex-1" onClick={toggleSubscription}>
              {subscription === 'pro' ? '切换试用中' : '升级 Pro'}
            </Btn>
          </div>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="通知设置" hint="只推真正需要你动手的事" />
        <div className="rounded-card bg-white px-4 shadow-card">
          <div className="divide-y divide-line/70">
            {NOTIFY_ROWS.map((row) => {
              const on = notify[row.key];
              return (
                <div key={row.key} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-ink">{row.label}</div>
                    <div className="mt-0.5 text-[11px] leading-4 text-ink-3">{row.hint}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={row.label}
                    onClick={() => toggleNotify(row.key, row.label)}
                    className="press flex h-11 w-11 shrink-0 items-center justify-center"
                  >
                    <span
                      className={`relative flex h-[26px] w-[44px] items-center rounded-pill transition-colors ${
                        on ? 'bg-brand' : 'bg-[#DDDAD3]'
                      }`}
                    >
                      <span
                        className={`absolute h-[20px] w-[20px] rounded-full bg-white shadow-sm transition-all ${
                          on ? 'left-[21px]' : 'left-[3px]'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="演示工具" hint="给演示现场用的快捷入口" />
        <div className="overflow-hidden rounded-card bg-white shadow-card">
          {tools.map((tool, i) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.label}
                type="button"
                onClick={tool.onClick}
                className={`press flex w-full items-center gap-3 px-4 py-3 text-left ${
                  i > 0 ? 'border-t border-line/70' : ''
                }`}
              >
                <IconBadge tone={tool.tone}>
                  <Icon size={17} />
                </IconBadge>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-ink">
                    {tool.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-ink-3">
                    {tool.hint}
                  </span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-ink-3" />
              </button>
            );
          })}
        </div>
      </section>

      <section className="px-5 pt-5">
        <div className="rounded-card border border-line/70 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#FF9A6C] to-brand text-white shadow-sm">
              <Sparkles size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-ink">
                掌柜 AI <span className="num text-[11px] font-semibold text-ink-3">v1.0</span>
              </div>
              <div className="mt-0.5 text-[10.5px] leading-4 text-ink-3">
                演示原型 · 数据 mock · 无 API Key · CAD
              </div>
            </div>
          </div>
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        所有金额均为 CAD · 不接真实 POS / CRA / 支付
      </p>
    </div>
  );
}

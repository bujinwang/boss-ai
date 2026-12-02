import { useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, IconBadge, Pill, SectionTitle, toneText } from '../../components/ui';
import {
  DEMO_TODAY,
  getStore,
  payroll,
  primaryStoreId,
  staffFor,
  taxSummary,
} from '../../data/mock';
import { cad } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { FlowAction, Tone } from '../../types';

function daysBetween(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((end - start) / 86400000));
}

export function Tax() {
  const storeId = useAppStore((s) => s.storeId);
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const setToast = useAppStore((s) => s.setToast);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);

  const [showAll, setShowAll] = useState(false);
  const [reminderOn, setReminderOn] = useState(true);
  const [t4Done, setT4Done] = useState(false);

  const storeKey = primaryStoreId(storeId);
  const scopeLabel = getStore(storeKey)?.short ?? '市中心店';
  const staffList = staffFor(storeKey);
  const visibleStaff = showAll ? staffList : staffList.slice(0, 5);
  const daysLeft = daysBetween(DEMO_TODAY, taxSummary.dueDate);

  const kpis: { label: string; value: string; tone: Tone }[] = [
    { label: '本月代扣合计', value: cad(taxSummary.total), tone: 'danger' },
    { label: 'CPP', value: cad(taxSummary.cpp), tone: 'info' },
    { label: 'EI', value: cad(taxSummary.ei), tone: 'info' },
    { label: '所得税', value: cad(taxSummary.tax), tone: 'warn' },
  ];

  const detailRows: { label: string; base: string; amount: string; tone?: Tone }[] = [
    { label: 'CPP', base: cad(taxSummary.gross), amount: cad(taxSummary.cpp) },
    { label: 'EI', base: cad(taxSummary.gross), amount: cad(taxSummary.ei) },
    { label: '联邦所得税', base: cad(taxSummary.gross), amount: cad(taxSummary.tax) },
    { label: '合计', base: cad(taxSummary.gross), amount: cad(taxSummary.total), tone: 'danger' },
  ];

  const toggleReminder = () => {
    const next = !reminderOn;
    setReminderOn(next);
    setToast(next ? '已开启 12月13日 CRA 提前提醒 🔔' : '已关闭 CRA 提前提醒');
  };

  const generateT4 = () => {
    setT4Done(true);
    setToast('T4 草稿已生成（mock），2027年2月底前可下载');
  };

  const remindAction: FlowAction = {
    id: 'set-cra-reminder',
    label: '让掌柜设提醒',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认设置 CRA 申报提醒？',
    confirmLines: [
      '12月13日（提前 2 天）提醒交 CPP / EI / 所得税',
      '2027年1月29日提醒 GST/HST 季度申报',
      `本月代扣合计 ${cad(taxSummary.total)}，截止 12月15日`,
    ],
    effect: 'generic',
    effectData: { reminder: 'CRA' },
    toast: 'CRA 提醒已设好，到期前我会催你 🔔',
  };

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  return (
    <div className="pb-28">
      <PageHeader title="税务" subtitle="工资代扣 · CRA 申报日历" eyebrow="TAX & PAYROLL" />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/60">
                <CalendarClock size={13} />
                距 CRA 汇缴截止 · 12月15日
              </div>
              <div className="mt-1 flex items-end gap-1.5">
                <span className="num text-[46px] font-bold leading-none tracking-tight">
                  {daysLeft}
                </span>
                <span className="mb-1 text-[13px] font-semibold text-white/70">天</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-[16px] text-white/60">
                本月代扣 {cad(taxSummary.total)} · 建议 12月13日前完成
              </p>
            </div>

            <div className="w-[134px] shrink-0 rounded-[12px] bg-white/10 p-2.5">
              <div className="text-[10px] text-white/70">GST/HST 季度申报</div>
              <div className="mt-1 text-[12.5px] font-bold">2027年1月31日</div>
              <div className="num mt-0.5 text-[14px] font-bold text-[#FFB392]">
                {cad(taxSummary.gstAmount)}
              </div>
              <div className="mt-1 text-[9px] text-white/70">本季应缴 GST</div>
            </div>
          </div>
        </div>

        <Card className="mt-3">
          <div className="grid grid-cols-2 gap-2">
            {kpis.map((item) => (
              <div key={item.label} className="rounded-[11px] bg-[#F8F7F4] px-3 py-2.5">
                <div className="truncate text-[10.5px] font-medium text-ink-3">{item.label}</div>
                <div
                  className={`num mt-0.5 truncate text-[17px] font-bold leading-6 ${toneText[item.tone]}`}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 border-t border-line pt-2">
            <div className="grid grid-cols-[1fr_1fr_1fr] pb-1.5 text-[10px] font-semibold text-ink-3">
              <span>扣缴项目</span>
              <span className="text-right">计税基数</span>
              <span className="text-right">本月金额</span>
            </div>
            {detailRows.map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-[1fr_1fr_1fr] items-center border-t border-line/60 py-1.5 text-[11px]"
              >
                <span className={`font-semibold ${row.tone ? toneText[row.tone] : 'text-ink'}`}>
                  {row.label}
                </span>
                <span className="num text-right text-ink-3">{row.base}</span>
                <span className={`num text-right font-semibold ${row.tone ? toneText[row.tone] : 'text-ink'}`}>
                  {row.amount}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <section className="mt-4">
          <SectionTitle
            title={`工资明细 · ${scopeLabel}`}
            hint={`${staffList.length} 名员工 · 本月工时与代扣`}
            action={
              staffList.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="press flex h-11 items-center gap-0.5 pr-0.5 text-[11px] font-semibold text-brand-deep"
                >
                  {showAll ? (
                    <>
                      收起 <ChevronUp size={13} />
                    </>
                  ) : (
                    <>
                      展开全部 <ChevronDown size={13} />
                    </>
                  )}
                </button>
              ) : null
            }
          />
          <div className="overflow-hidden rounded-card bg-white shadow-card">
            <div className="grid grid-cols-[1.15fr_0.65fr_1.1fr_1fr_1fr] gap-1 border-b border-line px-3.5 py-2 text-[9.5px] font-semibold text-ink-3">
              <span>员工</span>
              <span className="text-right">工时</span>
              <span className="text-right">应发</span>
              <span className="text-right">代扣</span>
              <span className="text-right">到手</span>
            </div>
            {visibleStaff.map((member) => {
              const pay = payroll.find((p) => p.staffId === member.id);
              if (!pay) return null;
              const deduction = pay.cpp + pay.ei + pay.tax;
              return (
                <div
                  key={member.id}
                  className="grid grid-cols-[1.15fr_0.65fr_1.1fr_1fr_1fr] items-center gap-1 border-b border-line/60 px-3.5 py-2.5 last:border-0"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[11.5px] font-semibold text-ink">
                      {member.name}
                    </span>
                    <span className="block truncate text-[9px] text-ink-3">{member.role}</span>
                  </span>
                  <span className="num text-right text-[10px] text-ink-3">{pay.hours}h</span>
                  <span className="num text-right text-[10px] text-ink">{cad(pay.gross)}</span>
                  <span className="num text-right text-[10px] text-warn">{cad(deduction)}</span>
                  <span className="num text-right text-[10px] font-semibold text-success">
                    {cad(pay.net)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mt-3">
          <Card>
            <div className="flex items-start gap-3">
              <IconBadge tone="info">
                <FileText size={16} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13.5px] font-bold text-ink">T4 年度工资汇总</span>
                  <Pill tone={t4Done ? 'success' : 'default'}>{t4Done ? '草稿已生成' : '年度'}</Pill>
                </div>
                <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">
                  2027年2月底前需发给员工并申报 CRA，掌柜会按工资单自动汇总。
                </p>
              </div>
            </div>
            <Btn
              variant={t4Done ? 'success' : 'ghost'}
              size="md"
              className="mt-3 w-full"
              onClick={generateT4}
            >
              {t4Done ? (
                <>
                  <CheckCircle2 size={15} />
                  T4 草稿已生成
                </>
              ) : (
                '生成 T4 草稿'
              )}
            </Btn>
          </Card>
        </section>

        <section className="mt-3">
          <Card>
            <button
              type="button"
              role="switch"
              aria-checked={reminderOn}
              onClick={toggleReminder}
              className="press flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-ink">
                  <Bell size={14} className="text-brand-deep" />
                  12月13日提前提醒
                </span>
                <span className="mt-0.5 block text-[11px] leading-[16px] text-ink-3">
                  截止前 2 天推送手机与 App，留足转账时间。
                </span>
              </span>
              <span
                className={`relative h-6 w-11 shrink-0 rounded-pill transition-colors ${
                  reminderOn ? 'bg-brand' : 'bg-[#D8D5CE]'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    reminderOn ? 'left-[22px]' : 'left-0.5'
                  }`}
                />
              </span>
            </button>

            <Btn size="md" className="mt-3 w-full" onClick={() => requestConfirm(remindAction, '税务与工资')}>
              <Bell size={15} />
              让掌柜设提醒
            </Btn>
          </Card>
        </section>

        <Btn size="lg" className="mt-4" onClick={() => ask('这个月要交多少税')}>
          <Sparkles size={16} />
          这个月要交多少税？
        </Btn>

        <p className="px-1 pt-4 text-center text-[10px] leading-4 text-ink-3/80">
          按 CRA 2026 税率估算 · 演示数据，不接真实 CRA
        </p>
      </div>
    </div>
  );
}

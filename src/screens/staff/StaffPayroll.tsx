import {
  Download,
  Landmark,
  ShieldCheck,
  TrendingDown,
  WalletCards,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, EmptyState, IconBadge, Pill, SectionTitle } from '../../components/ui';
import { payrollFor, staffById } from '../../data/mock';
import { cad, pct } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';

/** 4 周工时拆分，合计与 mock 中 c1 的 132 小时一致：32 + 30 + 46 + 24。 */
const WEEK_HOURS = [32, 30, 46, 24];
const WEEK_LABELS = ['第1周', '第2周', '第3周', '第4周'];
const OVERTIME_LINE = 44;
const LAST_MONTH_NET = 2180.4;

export function StaffPayroll() {
  const setToast = useAppStore((s) => s.setToast);
  const pay = payrollFor('c1');
  const me = staffById('c1');

  if (!pay) {
    return (
      <div className="pb-28">
        <PageHeader
          title="工资单"
          subtitle="2026年11月 · 市中心店"
          eyebrow="PAYROLL"
          showStore={false}
        />
        <EmptyState
          icon={<WalletCards size={20} />}
          title="暂无工资单"
          hint="本月工资还在核算，先看看班次与任务。"
        />
      </div>
    );
  }

  const name = me?.name ?? '陈晓';
  const wage = me?.hourlyWage ?? 17;
  const { hours, gross, cpp, ei, tax, net } = pay;
  const deductions = cpp + ei + tax;
  const totalHours = WEEK_HOURS.reduce((sum, h) => sum + h, 0);
  const overtimeHours = WEEK_HOURS.reduce((sum, h) => sum + Math.max(0, h - OVERTIME_LINE), 0);
  const maxHours = Math.max(OVERTIME_LINE, ...WEEK_HOURS);
  const diff = net - LAST_MONTH_NET;
  const diffPct = LAST_MONTH_NET ? (diff / LAST_MONTH_NET) * 100 : 0;

  const rows = [
    {
      label: '应发工资',
      amount: gross,
      hint: `${hours} 小时 × ${cad(wage)}`,
      sign: '',
    },
    {
      label: 'CPP 退休金',
      amount: cpp,
      hint: `${pct(5.95, 2)} · 加拿大退休金计划`,
      sign: '−',
    },
    {
      label: 'EI 就业保险',
      amount: ei,
      hint: `${pct(1.66, 2)} · 联邦就业保险`,
      sign: '−',
    },
    {
      label: '所得税',
      amount: tax,
      hint: '预估 · 按平均税率 9% 计算',
      sign: '−',
    },
  ];

  return (
    <div className="pb-28">
      <PageHeader
        title="工资单"
        subtitle="2026年11月 · 市中心店"
        eyebrow="PAYROLL"
        showStore={false}
      />

      <div className="space-y-3 px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] font-medium text-white/65">
                {name} · 11 月到手（预估）
              </span>
              <span className="rounded-pill bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/75">
                预估
              </span>
            </div>
            <div className="num mt-1 text-[32px] font-bold leading-[38px] tracking-tight">
              {cad(net)}
            </div>
            <div className="mt-1 text-[11.5px] text-white/65">
              应发 {cad(gross)} · 工时 {hours} 小时
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">时薪</div>
                <div className="num text-[14px] font-bold">{cad(wage)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">代扣合计</div>
                <div className="num text-[14px] font-bold">{cad(deductions)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">到账日</div>
                <div className="num text-[14px] font-bold">12/15</div>
              </div>
            </div>
          </div>
        </div>

        <section>
          <SectionTitle title="代扣明细" hint="每一笔都写清楚，不用猜" />
          <Card>
            <div className="divide-y divide-line/70">
              {rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink">{row.label}</div>
                    <div className="mt-0.5 text-[10px] leading-4 text-ink-3">{row.hint}</div>
                  </div>
                  <div className="num shrink-0 text-[14px] font-bold text-ink">
                    {row.sign}
                    {cad(row.amount)}
                  </div>
                </div>
              ))}
            </div>
            <div className="-mx-1 mt-1 flex items-center justify-between gap-3 rounded-[12px] bg-[#E8F6EF] px-3 py-3">
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-success">到手工资</div>
                <div className="mt-0.5 text-[10px] text-success/80">
                  12月15日自动到账 · 尾号 4821
                </div>
              </div>
              <div className="num shrink-0 text-[19px] font-bold text-success">{cad(net)}</div>
            </div>
          </Card>
        </section>

        <section>
          <SectionTitle title="工时明细" hint={`4 周合计 ${totalHours} 小时 · 加班 ${overtimeHours} 小时`} />
          <Card>
            <div className="relative grid h-32 grid-cols-4 items-end gap-2">
              <div
                className="pointer-events-none absolute inset-x-0 z-0 border-t border-dashed border-warn/50"
                style={{ bottom: `${(OVERTIME_LINE / maxHours) * 82}%` }}
              >
                <span className="absolute right-0 -top-[13px] rounded-pill bg-[#FEF4E4] px-1.5 text-[9px] font-bold text-[#B97708]">
                  {OVERTIME_LINE}h
                </span>
              </div>
              {WEEK_HOURS.map((h, index) => {
                const overtime = h > OVERTIME_LINE;
                return (
                  <div
                    key={WEEK_LABELS[index]}
                    className="relative z-10 flex h-full flex-col items-center justify-end"
                  >
                    <span
                      className={`num mb-1 text-[10px] font-semibold ${
                        overtime ? 'text-[#B97708]' : 'text-ink-3'
                      }`}
                    >
                      {h}h
                    </span>
                    <div
                      className={`w-full max-w-[26px] rounded-t-[7px] ${
                        overtime
                          ? 'bg-warn'
                          : 'bg-gradient-to-t from-[#FFB392] to-brand'
                      }`}
                      style={{ height: `${(h / maxHours) * 82}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {WEEK_HOURS.map((h, index) => (
                <div key={WEEK_LABELS[index]} className="text-center">
                  <div
                    className={`text-[10px] font-semibold ${
                      h > OVERTIME_LINE ? 'text-[#B97708]' : 'text-ink-3'
                    }`}
                  >
                    {WEEK_LABELS[index]}
                  </div>
                  <div
                    className={`mt-0.5 h-3 text-[9px] font-semibold ${
                      h > OVERTIME_LINE ? 'text-[#B97708]' : 'text-transparent'
                    }`}
                  >
                    {h > OVERTIME_LINE ? `加班 ${h - OVERTIME_LINE}h` : ''}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-[12px] bg-[#F7F7F5] px-3 py-2.5">
              <div>
                <div className="text-[10px] text-ink-3">4 周合计</div>
                <div className="num text-[15px] font-bold text-ink">{totalHours} 小时</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-ink-3">加班工时</div>
                <div className="num text-[15px] font-bold text-warn">{overtimeHours} 小时</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-ink-3">时薪</div>
                <div className="num text-[15px] font-bold text-ink">{cad(wage)}</div>
              </div>
            </div>
          </Card>
        </section>

        <section>
          <SectionTitle title="发薪安排" hint="到账与上月对比" />
          <div className="space-y-3">
            <Card>
              <div className="flex items-start gap-3">
                <IconBadge tone="success">
                  <Landmark size={18} />
                </IconBadge>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <div className="text-[14px] font-bold text-ink">发薪日 12月15日</div>
                    <Pill tone="success">自动转账</Pill>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-[17px] text-ink-3">
                    自动转入尾号 4821 的账户 · 无需操作
                  </p>
                </div>
              </div>
              <Btn
                size="lg"
                variant="soft"
                className="mt-3"
                onClick={() => setToast('工资单 PDF 已生成（演示 mock）')}
              >
                <Download size={16} />
                下载工资单
              </Btn>
            </Card>

            <Card className="flex items-center gap-3">
              <IconBadge tone="warn">
                <TrendingDown size={18} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-ink-3">上月到手估算</div>
                <div className="num text-[17px] font-bold text-ink">{cad(LAST_MONTH_NET)}</div>
                <div className="mt-0.5 text-[10px] text-ink-3">本月工时变化，到手相应调整</div>
              </div>
              <div className="shrink-0 text-right">
                <div className={`num text-[14px] font-bold ${diff >= 0 ? 'text-success' : 'text-warn'}`}>
                  {diff >= 0 ? '+' : '−'}
                  {cad(Math.abs(diff))}
                </div>
                <div className="text-[10px] text-ink-3">
                  {diff >= 0 ? '+' : '−'}
                  {Math.abs(diffPct).toFixed(1)}% 较上月
                </div>
              </div>
            </Card>
          </div>
        </section>

        <p className="flex items-start gap-1.5 px-1 pt-1 text-[10px] leading-4 text-ink-3">
          <ShieldCheck size={12} className="mt-[1px] shrink-0" />
          数字为预估，以实际发薪为准。工资单可自助查看，少跑一趟找老板对质。
        </p>
      </div>
    </div>
  );
}

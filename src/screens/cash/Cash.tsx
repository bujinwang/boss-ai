import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, Card, IconBadge, Pill, SectionTitle } from '../../components/ui';
import { DEMO_TODAY, getStore, settlements, stores } from '../../data/mock';
import { cad, cnDateFull } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { FlowAction, SettlementRow } from '../../types';

type CashTab = 'platform' | 'diff' | 'daily';

interface ScopedRow extends SettlementRow {
  storeId: string;
  storeShort: string;
}

interface DiffRow extends ScopedRow {
  delta: number;
}

const TABS: { id: CashTab; label: string }[] = [
  { id: 'platform', label: '平台到账' },
  { id: 'diff', label: '差额解释' },
  { id: 'daily', label: '日结' },
];

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function signedCad(n: number): string {
  if (Math.abs(n) < 0.005) return cad(0);
  return `${n > 0 ? '+' : '−'}${cad(Math.abs(n))}`;
}

function channelIcon(channel: string) {
  if (channel === '现金') return Banknote;
  if (channel.includes('Square')) return CreditCard;
  return Wallet;
}

function explainRow(row: DiffRow): string {
  if (row.note.includes('抽成')) return '平台按约定抽成后打款，不是丢钱。';
  if (row.fixed) return '支付方式录错：小票 #1042 把现金记成了刷卡。';
  return '未找到对应小票，先标记待查，让店长补小票。';
}

export function Cash() {
  const storeId = useAppStore((s) => s.storeId);
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const setToast = useAppStore((s) => s.setToast);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const confirmedActions = useAppStore((s) => s.confirmedActions);

  const [tab, setTab] = useState<CashTab>('platform');

  const scopeIds = storeId === 'all' ? stores.map((s) => s.id) : [storeId];
  const rows: ScopedRow[] = scopeIds.flatMap((id) =>
    (settlements[id] ?? []).map((row) => ({
      ...row,
      storeId: id,
      storeShort: getStore(id)?.short ?? id,
    })),
  );

  const receivable = round2(sum(rows.map((r) => r.receivable)));
  const received = round2(sum(rows.map((r) => r.received)));
  const fees = round2(
    sum(rows.filter((r) => r.note.includes('抽成')).map((r) => r.receivable - r.received)),
  );
  const expected = round2(receivable - fees);
  const unexplained = round2(expected - received);

  const diffRows: DiffRow[] = rows
    .map((r) => ({ ...r, delta: round2(r.received - r.receivable) }))
    .filter((r) => Math.abs(r.delta) > 0.01);

  const cashRows = rows.filter((r) => r.channel === '现金');
  const cashReceived = round2(sum(cashRows.map((r) => r.received)));
  const southCash = rows.find((r) => r.storeId === 'south' && r.channel === '现金');
  const southCashDelta = southCash ? round2(southCash.receivable - southCash.received) : 0;
  const channelCount = new Set(rows.map((r) => r.channel)).size;

  const confirmedFix = confirmedActions.includes('fix-cash-diff');

  const [counts, setCounts] = useState<Record<string, string>>({});
  const [settledFor, setSettledFor] = useState<string | null>(null);

  const countInput = counts[storeId] ?? cashReceived.toFixed(2);
  const counted = Number.parseFloat(countInput);
  const countedValue = Number.isFinite(counted) ? counted : 0;
  const countDiff = round2(countedValue - cashReceived);
  const countOk = Math.abs(countDiff) <= 0.02;
  const settled = settledFor === storeId;

  const scopeLabel = storeId === 'all' ? '三家店合并' : (getStore(storeId)?.short ?? '本店');

  const fixAction: FlowAction = {
    id: 'fix-cash-diff',
    label: '一键校正差额',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认校正小票 #1042？',
    confirmLines: [
      '小票 #1042：刷卡 → 现金',
      '现金差额 C$42.00 → C$0.00',
      '日结报表与今日对账同步更新',
    ],
    effect: 'generic',
    effectData: { fixedAmount: 42 },
    toast: '已校正小票 #1042，差额归零 ✅',
  };

  const completeDaily = () => {
    if (countOk) {
      setSettledFor(storeId);
      setToast(`日结完成：现金清点 ${cad(countedValue)}，分文不差 ✅`);
    } else {
      setToast(`清点差 ${signedCad(countDiff)}，先把差额归因再日结`);
    }
  };

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  const renderTag = (row: ScopedRow) => {
    const isFee = row.note.includes('抽成');
    const isCash = row.channel === '现金';
    const delta = round2(row.received - row.receivable);

    if (isFee) return <Pill tone="default">已扣</Pill>;
    if (isCash && Math.abs(delta) > 0.01) {
      return row.fixed ? <Pill tone="success">已校正</Pill> : <Pill tone="danger">待查</Pill>;
    }
    if (isCash) return <Pill tone="success">一致</Pill>;
    if (Math.abs(delta) <= 0.01) return <Pill tone="success">已到账</Pill>;
    return null;
  };

  return (
    <div className="pb-28">
      <PageHeader
        title="收银"
        subtitle="POS 应收 vs 实际到账 · 逐笔归因"
        eyebrow="RECONCILIATION"
      />

      <div className="px-5">
        <div className="relative overflow-hidden rounded-[20px] bg-ink p-4 text-white shadow-card">
          <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-brand/25 blur-2xl" />
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-white/65">
                {cnDateFull(DEMO_TODAY)} · {scopeLabel}
              </span>
              <Pill tone={unexplained > 0.005 ? 'danger' : 'success'}>
                {unexplained > 0.005 ? '有待归因' : '分文不差'}
              </Pill>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">应收</div>
                <div className="num mt-0.5 whitespace-nowrap text-[14.5px] font-bold leading-5">{cad(receivable)}</div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">实到</div>
                <div className="num mt-0.5 whitespace-nowrap text-[14.5px] font-bold leading-5 text-[#7BE0B0]">
                  {cad(received)}
                </div>
              </div>
              <div className="rounded-[11px] bg-white/10 px-2.5 py-2">
                <div className="text-[10px] text-white/55">差额</div>
                <div
                  className={`num mt-0.5 whitespace-nowrap text-[14.5px] font-bold leading-5 ${
                    unexplained > 0.005 ? 'text-[#FF9EA1]' : 'text-[#7BE0B0]'
                  }`}
                >
                  {cad(unexplained)}
                </div>
              </div>
            </div>
            <div className="mt-3 border-t border-white/10 pt-2.5 text-[11px] leading-[16px] text-white/60">
              平台抽成 {cad(fees)} 已扣 · 应到 {cad(expected)} · 未解释差额{' '}
              <span className={unexplained > 0.005 ? 'font-semibold text-[#FFB392]' : 'font-semibold text-[#7BE0B0]'}>
                {cad(unexplained)}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1 rounded-[13px] bg-[#EFEDE8] p-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`press h-11 rounded-[10px] text-[12.5px] font-semibold ${
                tab === item.id ? 'bg-white text-ink shadow-sm' : 'text-ink-3'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'platform' ? (
          <div className="mt-3 overflow-hidden rounded-card bg-white shadow-card">
            {rows.map((row) => {
              const isCash = row.channel === '现金';
              const isFee = row.note.includes('抽成');
              const delta = round2(row.received - row.receivable);
              const Icon = channelIcon(row.channel);
              const iconTone = isFee
                ? 'default'
                : isCash && Math.abs(delta) > 0.01
                  ? row.fixed
                    ? 'success'
                    : 'danger'
                  : 'info';
              return (
                <div
                  key={`${row.storeId}-${row.channel}`}
                  className="border-b border-line/70 px-4 py-3 last:border-0"
                >
                  <div className="flex items-center gap-2.5">
                    <IconBadge tone={iconTone}>
                      <Icon size={15} />
                    </IconBadge>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-bold text-ink">{row.channel}</span>
                        {storeId === 'all' ? (
                          <span className="shrink-0 rounded-pill bg-[#F5F4F0] px-1.5 py-0.5 text-[9px] font-semibold text-ink-3">
                            {row.storeShort}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-3">
                        <span className="num">应收 {cad(row.receivable)}</span>
                        <ArrowRight size={10} />
                        <span className={`num font-semibold ${isFee ? 'text-ink-3' : 'text-ink'}`}>
                          实到 {cad(row.received)}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0">{renderTag(row)}</div>
                  </div>
                  <p className="mt-1.5 pl-[46px] text-[10.5px] leading-[15px] text-ink-3">{row.note}</p>
                </div>
              );
            })}
          </div>
        ) : null}

        {tab === 'diff' ? (
          <div className="mt-3 space-y-3">
            <div className="rounded-card border border-brand/15 bg-gradient-to-br from-brand-soft to-[#FFF9F4] p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white text-brand-deep shadow-sm">
                  <Sparkles size={15} />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-ink">差额不是丢钱，多是录错</div>
                  <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">
                    平台抽成是约定扣款；现金对不上，先查支付方式有没有记错，再找小票。
                  </p>
                </div>
              </div>
            </div>

            {southCashDelta > 0.01 ? (
              <div className="rounded-card border border-danger/20 bg-[#FDECEC] p-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold text-danger">
                      南门店现金差 {cad(southCashDelta)}，待查
                    </div>
                    <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">
                      未找到对应小票，已标记待查，请张薇今天补小票。
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="overflow-hidden rounded-card bg-white shadow-card">
              {diffRows.map((row) => {
                const isFee = row.note.includes('抽成');
                return (
                  <div
                    key={`${row.storeId}-${row.channel}`}
                    className="border-b border-line/70 px-4 py-3 last:border-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-semibold text-ink">
                          {row.channel}
                        </span>
                        {storeId === 'all' ? (
                          <span className="shrink-0 text-[9.5px] text-ink-3">{row.storeShort}</span>
                        ) : null}
                      </div>
                      <span
                        className={`num shrink-0 text-[13px] font-bold ${
                          isFee || row.fixed ? 'text-ink-3' : 'text-danger'
                        }`}
                      >
                        {signedCad(row.delta)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <p className="text-[10.5px] leading-[15px] text-ink-3">{explainRow(row)}</p>
                      <Pill tone={isFee ? 'default' : row.fixed ? 'success' : 'danger'}>
                        {isFee ? '平台抽成' : row.fixed ? '录错已定位' : '待查'}
                      </Pill>
                    </div>
                  </div>
                );
              })}
            </div>

            {unexplained > 0.005 && !confirmedFix ? (
              <Btn size="lg" onClick={() => requestConfirm(fixAction, '每日对账')}>
                <Sparkles size={16} />
                一键校正差额
              </Btn>
            ) : (
              <div className="flex h-12 w-full items-center justify-center gap-1.5 rounded-[14px] border border-success/30 bg-[#E8F6EF] text-[14px] font-semibold text-success">
                <CheckCircle2 size={16} />
                {confirmedFix ? '已校正，分文不差 ✅' : '今日分文不差 ✅'}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'daily' ? (
          <div className="mt-3 space-y-3">
            <Card>
              <SectionTitle title="现金清点" hint={`系统收到现金 ${cad(cashReceived)}`} />
              <div className="flex h-12 items-center gap-2 rounded-[12px] border border-line bg-[#F8F7F4] px-3">
                <span className="text-[15px] font-bold text-ink-3">C$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  value={countInput}
                  onChange={(e) =>
                    setCounts((prev) => ({ ...prev, [storeId]: e.target.value }))
                  }
                  aria-label="现金清点金额"
                  className="num min-w-0 flex-1 bg-transparent text-[22px] font-bold text-ink outline-none"
                />
              </div>

              <div
                className={`mt-3 flex items-center justify-between rounded-[11px] px-3 py-2.5 ${
                  countOk ? 'bg-[#E8F6EF]' : 'bg-[#FDECEC]'
                }`}
              >
                <span className={`text-[11.5px] font-medium ${countOk ? 'text-success' : 'text-danger'}`}>
                  清点差额
                </span>
                <span className={`num text-[15px] font-bold ${countOk ? 'text-success' : 'text-danger'}`}>
                  {signedCad(countDiff)}
                </span>
              </div>

              <Btn
                size="lg"
                className="mt-3"
                variant={settled ? 'success' : 'primary'}
                disabled={settled}
                onClick={completeDaily}
              >
                {settled ? (
                  <>
                    <CheckCircle2 size={16} />
                    今日已日结
                  </>
                ) : (
                  '完成日结'
                )}
              </Btn>

              <div className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-3">
                <CheckCircle2 size={13} className="shrink-0 text-success" />
                平台抽成已核对 {channelCount} 笔
              </div>
            </Card>

            <div className="rounded-card border border-line/70 bg-white p-3.5 shadow-sm">
              <div className="text-[11px] leading-[17px] text-ink-3">
                日结口径：现金抽屉实点 = 系统现金到账。差额 ≤ C$0.02 视为分文不差；超过先回到「差额解释」归因。
              </div>
            </div>
          </div>
        ) : null}

        <Btn size="lg" className="mt-4" onClick={() => ask('今天收的钱对得上吗')}>
          <Sparkles size={16} />
          让掌柜对账
        </Btn>

        <p className="px-1 pt-4 text-center text-[10px] leading-4 text-ink-3/80">
          数据来自 mock POS 与外卖平台，演示用 · 金额均为 CAD
        </p>
      </div>
    </div>
  );
}

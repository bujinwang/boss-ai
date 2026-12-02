import { useEffect, useRef, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { ResultCards } from '../../components/ResultCards';
import { Stepper } from '../../components/Stepper';
import { Btn, IconBadge, Pill, SectionTitle } from '../../components/ui';
import { procurementStepCards } from '../../ai/flows';
import {
  DEMO_TODAY,
  getStore,
  ordersFor,
  primaryStoreId,
  skusFor,
  stores,
} from '../../data/mock';
import { cad, cnDateFull } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import type { FlowAction, Order, ResultCard, Tone } from '../../types';

const STEP_LABELS = ['清点', '订货', '收货', '付款'];
const STEP_HINTS = [
  'POS 自动扣减，掌柜标出偏差、临期与低库存。',
  '按销量 + 周末因子 + 天气生成采购单，明早 07:30 到货。',
  '拍送货单 OCR 比对，差异自动记入应付调整。',
  '汇总未付订单、到期日与早付折扣，一次安排 EFT。',
];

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

function SummaryStat({
  icon,
  iconClass,
  label,
  value,
  valueClass,
  hint,
}: {
  icon: ReactNode;
  iconClass: string;
  label: string;
  value: string;
  valueClass: string;
  hint: string;
}) {
  return (
    <div className="min-w-0 rounded-[12px] bg-[#F8F7F4] px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] font-medium text-ink-3">
        <span className={`shrink-0 ${iconClass}`}>{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className={`num mt-1 truncate text-[18px] font-bold leading-6 ${valueClass}`}>
        {value}
      </div>
      <div className="truncate text-[9px] text-ink-3">{hint}</div>
    </div>
  );
}

export function Procurement() {
  const topRef = useRef<HTMLDivElement | null>(null);
  const storeId = useAppStore((s) => s.storeId);
  const procurementStep = useAppStore((s) => s.procurementStep);
  const setProcurementStep = useAppStore((s) => s.setProcurementStep);
  const paidOrderIds = useAppStore((s) => s.paidOrderIds);
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const setToast = useAppStore((s) => s.setToast);

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  useEffect(() => {
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [procurementStep]);

  const id = primaryStoreId(storeId);
  const currentStore = getStore(id) ?? stores[0];
  const step = procurementStep;

  const skuList = skusFor(id);
  const lowSkus = skuList.filter((s) => s.onHand < s.safetyStock);
  const expiringSkus = skuList.filter(
    (s) => s.expiryDate === '2026-12-02' || s.expiryDate === '2026-12-04',
  );
  const expiringToday = expiringSkus.filter((s) => s.expiryDate === '2026-12-02').length;
  const expiringSoon = expiringSkus.length - expiringToday;

  const orders = ordersFor(id);
  const isPaid = (o: Order) => o.paid || paidOrderIds.includes(o.id);
  const unpaidOrders = orders.filter((o) => !isPaid(o));
  const unpaidTotal = unpaidOrders.reduce((sum, o) => sum + o.total, 0);
  const paidOrders = orders.filter(isPaid);
  const paidTotal = paidOrders.reduce((sum, o) => sum + o.total, 0);
  const earlyDiscount = unpaidOrders.reduce((sum, o) => sum + o.earlyPayDiscount, 0);

  /** 第 4 步的应付卡跟着 paidOrderIds 实时变化；前 3 步原样渲染。 */
  const stepCards: ResultCard[] = procurementStepCards(id, step).map((card): ResultCard => {
    if (card.kind === 'payables') {
      return {
        ...card,
        title: '应付账款（实时）',
        items: orders.map((o) => ({
          supplier: o.supplier,
          amount: cad(o.total),
          due: cnDateFull(o.dueDate),
          discount:
            !isPaid(o) && o.earlyPayDiscount ? `早付省 ${cad(o.earlyPayDiscount)}` : undefined,
          paid: isPaid(o),
        })),
        total: cad(unpaidTotal),
        note: unpaidOrders.length
          ? `未付 ${unpaidOrders.length} 笔，早付合计可省 ${cad(earlyDiscount)}。`
          : '本期应付已全部付清，付款记录已同步到台账。',
      };
    }
    if (card.kind === 'kpis') {
      return {
        ...card,
        items: card.items.map((item) => {
          if (item.label === '待付合计') {
            return {
              ...item,
              value: cad(unpaidTotal),
              tone: unpaidTotal ? ('warn' as const) : ('success' as const),
            };
          }
          if (item.label === '早付可省') {
            return { ...item, value: cad(earlyDiscount), tone: 'success' as const };
          }
          return item;
        }),
      };
    }
    return card;
  });

  const goNext = () => {
    if (step === 1) {
      setProcurementStep(2);
      setToast('清点完成，3 个异常已记录');
      return;
    }
    if (step === 2) {
      setProcurementStep(3);
      setToast('采购单 PO-1202 已生成，等待明天 07:30 到货');
      return;
    }
    if (step === 3) {
      setProcurementStep(4);
      setToast('收货已确认，差异已记入应付调整');
    }
  };

  const paySuppliers = () => {
    if (!unpaidOrders.length) return;
    const action: FlowAction = {
      id: 'pay-suppliers-procurement',
      label: `安排 EFT 付款 ${cad(unpaidTotal)}`,
      tone: 'primary',
      kind: 'confirm',
      confirmTitle: `确认支付 ${cad(unpaidTotal)}？`,
      confirmLines: [
        ...unpaidOrders.map(
          (o) => `${o.supplier} · ${cad(o.total)} · ${cnDateFull(o.dueDate)}到期`,
        ),
        `合计 ${cad(unpaidTotal)}${earlyDiscount ? `，早付再省 ${cad(earlyDiscount)}` : ''}`,
        '确认后安排 EFT，付款结果自动回到应付清单',
      ],
      effect: 'payment',
      effectData: {
        amount: unpaidTotal,
        orderIds: unpaidOrders.map((o) => o.id),
        suppliers: unpaidOrders.map((o) => o.supplier),
      },
      toast: `EFT 已安排：${cad(unpaidTotal)}，供应商 1–2 个工作日到账 ✅`,
    };
    requestConfirm(action, '进货付款');
  };

  return (
    <div ref={topRef} className="pb-28">
      <PageHeader
        title="进货"
        subtitle="清点 → 订货 → 收货 → 付款"
        eyebrow="PROCUREMENT"
      />

      <div className="px-5">
        <div className="rounded-card bg-white p-4 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-ink">今天先看这 3 个数</div>
              <div className="mt-0.5 truncate text-[10.5px] text-ink-3">
                {currentStore.short} · {cnDateFull(DEMO_TODAY)}
              </div>
            </div>
            {storeId === 'all' ? (
              <Pill tone="info" className="shrink-0">
                当前按 {currentStore.short} 演示
              </Pill>
            ) : (
              <Pill tone="success" className="shrink-0">
                四步闭环
              </Pill>
            )}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <SummaryStat
              icon={<AlertTriangle size={11} />}
              iconClass="text-danger"
              label="库存预警"
              value={`${lowSkus.length} 个`}
              valueClass={lowSkus.length ? 'text-danger' : 'text-success'}
              hint="低于安全线"
            />
            <SummaryStat
              icon={<Wallet size={11} />}
              iconClass="text-warn"
              label="未付应付"
              value={cad(unpaidTotal, { decimals: false })}
              valueClass={unpaidTotal ? 'text-danger' : 'text-success'}
              hint={`${unpaidOrders.length} 笔待付`}
            />
            <SummaryStat
              icon={<Clock3 size={11} />}
              iconClass="text-warn"
              label="临期 SKU"
              value={`${expiringSkus.length} 个`}
              valueClass={expiringSkus.length ? 'text-warn' : 'text-success'}
              hint={`今天 ${expiringToday} · 12/4 ${expiringSoon}`}
            />
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 border-t border-line/70 pt-2 text-[10px] text-ink-3">
            <CheckCircle2 size={12} className="shrink-0 text-success" />
            清点、应付、临期都从同一份库存与订单数据算出来
          </div>
        </div>

        <div className="mt-3 rounded-card bg-white p-3.5 shadow-card">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-ink">进货进度</span>
            <span className="text-[10px] text-ink-3">点已完成的步骤可回看</span>
          </div>
          <Stepper
            current={step}
            maxUnlocked={step}
            onSelect={setProcurementStep}
          />
        </div>
      </div>

      <section className="px-5 pt-4">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-white">
            {step}
          </span>
          <div className="min-w-0">
            <div className="text-[17px] font-bold leading-6 text-ink">
              第 {step} 步 · {STEP_LABELS[step - 1]}
            </div>
            <p className="text-[10.5px] leading-4 text-ink-3">{STEP_HINTS[step - 1]}</p>
          </div>
        </div>
        <div className="mt-2.5">
          <ResultCards cards={stepCards} />
        </div>
      </section>

      <section className="px-5 pt-3">
        {step < 4 ? (
          <div className="rounded-card bg-white p-3.5 shadow-card">
            <div className="flex items-center gap-2">
              {step > 1 ? (
                <Btn
                  variant="ghost"
                  size="md"
                  className="shrink-0"
                  onClick={() => setProcurementStep(step - 1)}
                >
                  上一步
                </Btn>
              ) : null}
              <Btn
                size={step > 1 ? 'md' : 'lg'}
                className="flex-1"
                onClick={goNext}
              >
                {step === 1
                  ? '开始订货'
                  : step === 2
                    ? '生成采购单 PO-1202'
                    : '确认收货'}
                <ChevronRight size={16} />
              </Btn>
            </div>
            <p className="mt-2 text-center text-[10px] leading-4 text-ink-3">
              {step === 1
                ? '清点无异议，掌柜会按销量与周末因子生成采购单'
                : step === 2
                  ? '供应商 Sysco Edmonton · 明早 07:30 送到市中心店'
                  : '拍照即可，差异会自动进应付调整，不用手填'}
            </p>
          </div>
        ) : (
          <div className="rounded-card bg-white p-3.5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-bold text-ink">付款进度</span>
              <span className="num text-[10.5px] text-ink-3">
                {paidOrders.length}/{orders.length} 已付
              </span>
            </div>

            <div className="mt-2 space-y-1.5">
              {orders.map((order) => {
                const done = isPaid(order);
                return (
                  <div
                    key={order.id}
                    className={`flex items-center gap-2 rounded-[11px] px-2.5 py-2 ${
                      done ? 'bg-[#F8F7F4]' : 'border border-line/70 bg-white'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                        done ? 'bg-[#E8F6EF] text-success' : 'bg-[#FDECEC] text-danger'
                      }`}
                    >
                      {done ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-[12.5px] font-semibold ${
                            done ? 'text-ink-3 line-through' : 'text-ink'
                          }`}
                        >
                          {order.supplier}
                        </span>
                        {!done && order.earlyPayDiscount ? (
                          <span className="shrink-0 rounded-pill bg-[#E8F6EF] px-1.5 py-[1px] text-[9px] font-semibold text-success">
                            省 {cad(order.earlyPayDiscount)}
                          </span>
                        ) : null}
                      </div>
                      <div className="truncate text-[10px] text-ink-3">
                        {cnDateFull(order.dueDate)} 到期 · {order.items.length} 项
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={`num text-[12.5px] font-bold ${
                          done ? 'text-ink-3 line-through' : 'text-ink'
                        }`}
                      >
                        {cad(order.total)}
                      </div>
                      <div
                        className={`text-[9.5px] font-semibold ${
                          done ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {done ? '已付' : '待付'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5">
              <span className="text-[11px] font-medium text-ink-3">
                本期应付 · {unpaidOrders.length} 笔
              </span>
              <span
                className={`num text-[17px] font-bold ${
                  unpaidTotal ? 'text-danger' : 'text-success'
                }`}
              >
                {cad(unpaidTotal)}
              </span>
            </div>

            {unpaidOrders.length ? (
              <>
                <Btn size="lg" className="mt-2.5" onClick={paySuppliers}>
                  <Wallet size={17} />
                  安排 EFT 付款 {cad(unpaidTotal)}
                </Btn>
                <p className="mt-2 text-center text-[10px] leading-4 text-ink-3">
                  点确认后会走二次确认，付款结果自动标记为已付
                </p>
              </>
            ) : (
              <div className="mt-2.5 rounded-[12px] bg-[#E8F6EF] p-3">
                <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-success">
                  <CheckCircle2 size={16} /> 本期应付已全部付清
                </div>
                <p className="mt-0.5 text-[10.5px] leading-4 text-ink-3">
                  已通过 EFT 支付 {paidOrders.length} 笔，共 {cad(paidTotal)}。付款记录已同步到应付台账。
                </p>
              </div>
            )}

            <Btn
              variant="ghost"
              size="md"
              className="mt-2 w-full"
              onClick={() => setProcurementStep(3)}
            >
              上一步
            </Btn>
          </div>
        )}
      </section>

      <section className="px-5 pt-5">
        <SectionTitle title="让掌柜帮你算" hint="不用自己翻库存和账单" />
        <div className="space-y-2">
          <ActionRow
            icon={<Sparkles size={17} />}
            tone="info"
            title="让掌柜预测备货"
            desc="珍珠、杯盖、鲜奶按周末因子算，误差 ±12%"
            onClick={() => ask('明天珍珠备多少')}
          />
          <ActionRow
            icon={<Wallet size={17} />}
            tone="warn"
            title="让掌柜汇总应付"
            desc="未付订单、到期日、早付折扣一起算"
            onClick={() => ask('要付供应商多少')}
          />
          <ActionRow
            icon={<ClipboardList size={17} />}
            tone="success"
            title="走一遍进货四步"
            desc="从清点到付款，掌柜带你过一遍"
            onClick={() => ask('走一遍今天的进货流程')}
          />
        </div>
      </section>

      <p className="px-5 pt-5 text-center text-[10px] leading-4 text-ink-3/80">
        库存、订单与付款均为 mock · 不接真实供应商 / 银行 / POS
      </p>
    </div>
  );
}

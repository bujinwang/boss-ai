import {
  chatsFor,
  getStore,
  ordersFor,
  payrollFor,
  primaryStoreId,
  revenueTrend,
  settlements,
  shiftsFor,
  skusFor,
  staffById,
  staffTasks,
  stores,
  taxSummary,
  tasksFor,
  weekly,
} from '../data/mock';
import { cad } from '../lib/format';
import type {
  AlertItem,
  DiffItem,
  FlowAction,
  FlowResult,
  PayableItem,
  ResultCard,
  ScheduleDayView,
  Staff,
  TableCell,
} from '../types';
import { EXAMPLE_COMMANDS, type FlowId } from './prompts';

const cnDow = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日 ${cnDow[new Date(y, m - 1, d).getDay()]}`;
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function signed(n: number): string {
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${cad(Math.abs(n))}`;
}

interface CashAnalysis {
  receivable: number;
  received: number;
  fees: number;
  expected: number;
  unexplained: number;
  rows: {
    storeId: string;
    channel: string;
    receivable: number;
    received: number;
    note: string;
    fixed?: boolean;
    tone?: string;
  }[];
}

function analyzeCash(storeId: string): CashAnalysis {
  const ids = storeId === 'all' ? stores.map((s) => s.id) : [primaryStoreId(storeId)];
  const rows = ids.flatMap((id) => (settlements[id] ?? []).map((r) => ({ ...r, storeId: id })));
  const receivable = sum(rows.map((r) => r.receivable));
  const received = sum(rows.map((r) => r.received));
  const fees = sum(
    rows.filter((r) => r.note.includes('抽成')).map((r) => r.receivable - r.received),
  );
  const expected = receivable - fees;
  return {
    receivable,
    received,
    fees,
    expected,
    unexplained: Math.round((expected - received) * 100) / 100,
    rows,
  };
}

function cashDiffItems(a: CashAnalysis, withStore = false): DiffItem[] {
  return a.rows
    .filter((r) => Math.abs(r.receivable - r.received) > 0.001)
    .map((r) => {
      const delta = r.received - r.receivable;
      const isFee = r.note.includes('抽成');
      return {
        label: withStore
          ? `${getStore(r.storeId)?.short ?? r.storeId} · ${r.channel}`
          : r.channel,
        amount: signed(delta),
        explain: r.note,
        fixed: isFee || Boolean(r.fixed),
      };
    });
}

/* ------------------------------ 排班 ------------------------------ */

function scheduleComplianceAlerts(): AlertItem[] {
  return [
    {
      severity: 'success',
      title: '休息间隔合规',
      detail: '每位员工两次班次之间至少间隔 11 小时，符合阿省《就业标准法》。',
    },
    {
      severity: 'success',
      title: '周工时合规',
      detail: '最高为刘洋 42 小时，低于 44 小时加班线；Amy 顶班后 36 小时。',
    },
    {
      severity: 'success',
      title: '证书匹配',
      detail: '顶班员工 Amy 持食品处理证；无证员工周杰已排除。',
    },
  ];
}

function weekendScheduleDays(): ScheduleDayView[] {
  return [
    {
      date: '2026-12-05',
      label: '12月5日 周六',
      shifts: [
        { staff: 'Amy', time: '10:00–18:00', role: '顶班', resolved: true },
        { staff: '孙悦', time: '14:00–22:00' },
        { staff: '周杰', time: '10:00–18:00' },
        { staff: 'Kevin', time: '16:00–22:00' },
      ],
    },
    {
      date: '2026-12-06',
      label: '12月6日 周日',
      shifts: [
        { staff: '周杰', time: '10:00–18:00' },
        { staff: '孙悦', time: '14:00–22:00' },
        { staff: 'Kevin', time: '16:00–22:00' },
      ],
    },
  ];
}

function scheduleWeekend(command: string, storeId: string): FlowResult {
  const store = getStore(primaryStoreId(storeId)) ?? stores[0];
  const publishAction: FlowAction = {
    id: 'publish-weekend-schedule',
    label: '发布班表并通知员工',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认发布本周末班表？',
    confirmLines: [
      `${store.short} · 12月5日–6日 共 7 个班次`,
      'Amy 顶替小陈周六 10:00–18:00',
      '发布后短信 + App 通知 8 名员工',
    ],
    effect: 'schedule-apply',
    effectData: { dateRange: '12月5日–6日', storeId: store.id },
    toast: '班表已发布，8 名员工已收到通知 ✅',
  };

  return {
    id: 'schedule-weekend',
    command,
    title: '周末排班',
    thinking: [
      '正在读取 8 名员工的可用时间与证书…',
      '正在核对阿省《就业标准法》休息与周工时规则…',
      '正在处理周六小陈请假后的缺口…',
    ],
    speech:
      '周末班排好了，0 冲突。周六小陈请假，我把 10:00–18:00 换给 Amy——她有食品处理证，本周只干了 28 小时，换完 36 小时，不超时。已生成通知，等你确认发布。',
    cards: [
      { kind: 'schedule', title: '本周末班表', days: weekendScheduleDays(), note: '周日晚高峰 3 人配置，覆盖 14:00–22:00。' },
      { kind: 'alerts', title: '合规检查（阿省）', items: scheduleComplianceAlerts() },
    ],
    actions: [publishAction],
    route: '/schedule',
  };
}

interface Candidate {
  staff: Staff;
  hasCert: boolean;
  available: boolean;
  after: number;
  verdict: string;
  tone: 'success' | 'warn' | 'danger' | 'default';
}

function replaceCandidates(): Candidate[] {
  // 演示候选人：Amy 最合适；刘洋已排周六且会超时；赵敏会到 44h 上限；
  // 周杰没有食品证；王梅是店长且会超时。
  const ids = ['c2', 'c3', 'c4', 'c7', 'c8'];
  const worksSaturday = ['c3', 'c7'];
  return ids
    .map((id) => staffById(id))
    .filter((s): s is Staff => Boolean(s))
    .map((s) => {
      const after = s.weeklyHours + 8;
      const hasCert = s.certifications.includes('食品处理证');
      const busy = worksSaturday.includes(s.id);
      const available = !busy;
      let verdict = '推荐顶班';
      let tone: Candidate['tone'] = 'success';
      if (!hasCert) {
        verdict = '无食品证，不符合';
        tone = 'danger';
      } else if (busy) {
        verdict = after > 44 ? `已有班 · ${after}h 超时` : '周六已有班，冲突';
        tone = 'danger';
      } else if (after > 44) {
        verdict = `顶班后 ${after}h，超时`;
        tone = 'danger';
      } else if (after === 44) {
        verdict = '可顶，但到 44h 上限';
        tone = 'warn';
      }
      return { staff: s, hasCert, available, after, verdict, tone };
    });
}

function scheduleReplace(command: string, storeId: string): FlowResult {
  const store = getStore(primaryStoreId(storeId)) ?? stores[0];
  const candidates = replaceCandidates();
  const rows: TableCell[][] = candidates.map((c) => [
    c.staff.name,
    c.staff.certifications.join('、') || '无',
    c.available ? '可用' : '不可用',
    `${c.staff.weeklyHours}h`,
    `${c.after}h`,
    { text: c.verdict, tone: c.tone },
  ]);

  const approve: FlowAction = {
    id: 'approve-swap-chen',
    label: '批准换班并通知两人',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认批准换班？',
    confirmLines: [
      `${store.short} · 12月5日（周六）10:00–18:00`,
      '小陈 → Amy：有食品处理证 · 换后 36h · 间隔 11h+',
      '将短信 + App 通知小陈与 Amy',
    ],
    effect: 'swap-approve',
    effectData: { from: '陈晓', to: '林艾米', date: '12月5日' },
    toast: '换班已批准，小陈和 Amy 都收到通知 ✅',
  };

  return {
    id: 'schedule-replace',
    command,
    title: '周六顶班',
    thinking: [
      '正在读取小陈周六的班次与请假原因…',
      '正在筛选持有食品处理证的可用员工…',
      '正在核对阿省周工时与休息间隔…',
    ],
    speech:
      '小陈周六发烧请假。最合适的是 Amy：有食品证、周六有空、本周 28 小时，顶 8 小时变 36 小时，不超阿省 44 小时上限。赵敏能顶，但正好到 44 小时上限，不优先；刘洋周六本来就有班；周杰没有食品证。建议让 Amy 顶，通知我都写好了。',
    cards: [
      {
        kind: 'table',
        title: '顶班候选人',
        columns: ['员工', '证书', '周六', '本周', '顶班后', '结论'],
        rows,
        note: '阿省规则：周工时超过 44 小时需付加班；食品岗位须持食品处理证。',
      },
      {
        kind: 'alerts',
        title: 'AI 建议',
        items: [
          {
            severity: 'success',
            title: 'Amy 顶周六 10:00–18:00',
            detail: '食品处理证 · 换后 36 小时 · 与小陈无交接冲突。',
          },
          {
            severity: 'warn',
            title: '刘洋不可用',
            detail: '虽然周六有空，但 42 + 8 = 50 小时，超过 44 小时加班线。',
          },
        ],
      },
    ],
    actions: [approve],
    route: '/schedule',
  };
}

/* ------------------------------ 进货 ------------------------------ */

function skuByName(storeId: string, name: string) {
  return skusFor(storeId).find((s) => s.name === name);
}

function forecastQuantities(storeId: string) {
  const id = primaryStoreId(storeId);
  return {
    pearl: id === 'west' ? 12 : id === 'south' ? 6 : 8,
    lid: id === 'west' ? 700 : id === 'south' ? 400 : 500,
    milk: id === 'west' ? 14 : id === 'south' ? 8 : 10,
  };
}

function procurementForecast(command: string, storeId: string): FlowResult {
  const id = primaryStoreId(storeId);
  const store = getStore(id) ?? stores[0];
  const qty = forecastQuantities(id);
  const pearl = skuByName(id, '珍珠');
  const lid = skuByName(id, '杯盖');
  const milk = skuByName(id, '鲜奶');
  const strawberry = skuByName(id, '草莓');
  const syrup = skuByName(id, '果糖');
  const amount = Math.round((qty.pearl * 8.5 + qty.lid * 0.12 + qty.milk * 3.2) * 100) / 100;

  const rows: TableCell[][] = [
    [
      '珍珠',
      `${pearl?.onHand ?? 3.2}kg`,
      `${pearl?.safetyStock ?? 4}kg`,
      '1.9kg',
      { text: `+${qty.pearl}kg`, tone: 'success' },
      '周六 + 低温，热饮 +35%',
    ],
    [
      '杯盖',
      `${lid?.onHand ?? 380}个`,
      `${lid?.safetyStock ?? 500}个`,
      '180个',
      { text: `+${qty.lid}个`, tone: 'warn' },
      '低于安全线，必须补',
    ],
    [
      '鲜奶',
      `${milk?.onHand ?? 8}L`,
      `${milk?.safetyStock ?? 10}L`,
      '3.6L',
      { text: `+${qty.milk}L`, tone: 'success' },
      '12月4日到期，留足周转',
    ],
    [
      '草莓',
      `${strawberry?.onHand ?? 1.5}kg`,
      `${strawberry?.safetyStock ?? 2}kg`,
      '1.2kg',
      { text: '不补', tone: 'warn' },
      '今天到期，先出草莓单品',
    ],
    [
      '果糖',
      `${syrup?.onHand ?? 5.8}L`,
      `${syrup?.safetyStock ?? 4}L`,
      '1.1L',
      { text: '不补', tone: 'default' },
      '库存充足，够 5 天',
    ],
  ];

  const create: FlowAction = {
    id: 'create-po',
    label: '生成采购单',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认生成采购单？',
    confirmLines: [
      `珍珠 ${qty.pearl}kg · 杯盖 ${qty.lid}个 · 鲜奶 ${qty.milk}L`,
      `预计金额 ${cad(amount)} · 供应商 Sysco Edmonton`,
      '生成后可在「进货」页走收货与付款',
    ],
    effect: 'purchase-order',
    effectData: { orderId: 'PO-1202', amount, storeId: id },
    toast: `采购单 PO-1202 已生成（${cad(amount)}），去进货页收货 →`,
  };

  return {
    id: 'procurement-forecast',
    command,
    title: '备货预测',
    thinking: [
      '正在拉过去 14 天的珍珠与包材销量…',
      '正在叠加周末因子 1.35 与周六低温（−8°C）热饮增量…',
      '正在对照安全库存与在途订单…',
    ],
    speech: `周六（12月5日）珍珠建议备 ${qty.pearl}kg（比工作日多 35%）：现在 ${pearl?.onHand ?? 3.2}kg，预计用 1.9kg，晚高峰会断。杯盖只剩 ${lid?.onHand ?? 380} 个，低于 ${lid?.safetyStock ?? 500} 安全线，建议一起补 ${qty.lid} 个。草莓今天到期，别再订，先出草莓单品。`,
    cards: [
      {
        kind: 'kpis',
        items: [
          { label: '珍珠现有', value: `${pearl?.onHand ?? 3.2}kg`, tone: 'warn' },
          { label: '明日预计用', value: '1.9kg' },
          { label: '建议补货', value: `+${qty.pearl}kg`, tone: 'success' },
          { label: '采购金额', value: cad(amount), tone: 'default' },
        ],
      },
      {
        kind: 'table',
        title: `补货建议 · ${store.short}`,
        columns: ['SKU', '现有', '安全库存', '预计用量', '建议', '理由'],
        rows,
        note: '预测口径：历史销量 + 周末因子 + 天气 + 在途订单；误差约 ±12%。',
      },
      {
        kind: 'alerts',
        title: '临期提醒（FIFO）',
        items: [
          { severity: 'warn', title: '草莓今天到期', detail: '1.5kg 需今日优先用完，做成草莓奶昔 / 草莓茶，不再补货。' },
          { severity: 'info', title: '鲜奶 12月4日到期', detail: '优先使用先到批次，避免周末断货。' },
        ],
      },
    ],
    actions: [create, { id: 'goto-procurement', label: '查看进货四步', kind: 'navigate', to: '/procurement', tone: 'ghost' }],
    route: '/procurement',
  };
}

export function procurementStepCards(storeId: string, step: number): ResultCard[] {
  const id = primaryStoreId(storeId);
  const qty = forecastQuantities(id);
  const skuList = skusFor(id);

  if (step === 1) {
    const low = skuList.filter((s) => s.onHand < s.safetyStock).slice(0, 4);
    return [
      {
        kind: 'alerts',
        title: '清点结果',
        items: [
          { severity: 'success', title: '珍珠账实差 −0.2kg', detail: '属正常损耗（<3%），已自动记入损耗。' },
          { severity: 'warn', title: '草莓今天到期', detail: '1.5kg 需今日优先用完，已标记 FIFO。' },
          { severity: 'warn', title: '杯盖低于安全线', detail: `现有 ${skuByName(id, '杯盖')?.onHand ?? 380} 个，安全库存 500 个。` },
        ],
      },
      {
        kind: 'table',
        title: '低于安全线的 SKU',
        columns: ['SKU', '现有', '安全库存', '缺口'],
        rows: low.map((s) => [s.name, `${s.onHand}${s.unit}`, `${s.safetyStock}${s.unit}`, { text: `${Math.round((s.safetyStock - s.onHand) * 100) / 100}${s.unit}`, tone: 'warn' }]),
        note: 'POS 自动扣减，老板基本不用手点。',
      },
    ];
  }

  if (step === 2) {
    return [
      {
        kind: 'table',
        title: '采购单草案',
        columns: ['SKU', '建议数量', '单价', '小计'],
        rows: [
          ['珍珠', `+${qty.pearl}kg`, cad(8.5, { decimals: true }), cad(Math.round(qty.pearl * 8.5 * 100) / 100)],
          ['杯盖', `+${qty.lid}个`, 'C$0.12', cad(Math.round(qty.lid * 0.12 * 100) / 100)],
          ['鲜奶', `+${qty.milk}L`, 'C$3.20', cad(Math.round(qty.milk * 3.2 * 100) / 100)],
        ],
        note: '草莓、果糖不补；三家店合并下单可再省 C$48。',
      },
      {
        kind: 'kpis',
        items: [
          { label: '采购金额', value: cad(Math.round((qty.pearl * 8.5 + qty.lid * 0.12 + qty.milk * 3.2) * 100) / 100), tone: 'default' },
          { label: '预计到货', value: '明天 07:30', tone: 'success' },
          { label: '供应商', value: 'Sysco Edmonton' },
        ],
      },
    ];
  }

  if (step === 3) {
    const diff = id === 'west' ? 0.5 : id === 'south' ? 0 : 0.5;
    return [
      {
        kind: 'table',
        title: 'OCR 送货单比对',
        columns: ['品项', '订单', '送货单', '差异', '处理'],
        rows: [
          ['珍珠', `${qty.pearl}kg`, `${qty.pearl - diff}kg`, { text: diff ? `−${diff}kg` : '一致', tone: diff ? 'danger' : 'success' }, diff ? `记账，下批扣款 ${cad(diff * 8.5)}` : '打勾通过'],
          ['杯盖', `${qty.lid}个`, `${qty.lid}个`, { text: '一致', tone: 'success' }, '打勾通过'],
          ['鲜奶', `${qty.milk}L`, `${qty.milk}L`, { text: '一致', tone: 'success' }, '打勾通过'],
        ],
        note: '拍照即可，AI 抽品项、对订单，差异自动进应付调整。',
      },
      {
        kind: 'alerts',
        title: '差异记录',
        items: diff
          ? [{ severity: 'warn', title: `珍珠少送 ${diff}kg`, detail: `已记应付调整 ${cad(diff * 8.5)}，下批货款自动扣除，不用再跟供应商扯。` }]
          : [{ severity: 'success', title: '整单一致', detail: '三件品项全部对得上，收货单已归档。' }],
      },
    ];
  }

  return payablesCards(id);
}

function payablesCards(storeId: string): ResultCard[] {
  const list = ordersFor(storeId);
  const unpaid = list.filter((o) => !o.paid);
  const items: PayableItem[] = list.map((o) => ({
    supplier: o.supplier,
    amount: cad(o.total),
    due: dayLabel(o.dueDate),
    discount: o.earlyPayDiscount ? `早付省 ${cad(o.earlyPayDiscount)}` : undefined,
    paid: o.paid,
  }));
  const total = sum(unpaid.map((o) => o.total));
  const discount = sum(unpaid.map((o) => o.earlyPayDiscount));

  return [
    {
      kind: 'payables',
      title: '应付账款',
      items,
      total: cad(total),
      note: `未付 ${unpaid.length} 笔，早付合计可省 ${cad(discount)}。`,
    },
    {
      kind: 'kpis',
      items: [
        { label: '待付合计', value: cad(total), tone: 'warn' },
        { label: '早付可省', value: cad(discount), tone: 'success' },
        { label: '最近到期', value: '12月5日', tone: 'danger' },
      ],
    },
  ];
}

function procurementFlow(command: string, storeId: string): FlowResult {
  const id = primaryStoreId(storeId);
  const store = getStore(id) ?? stores[0];
  const start: FlowAction = {
    id: 'start-procurement',
    label: '开始清点',
    kind: 'navigate',
    to: '/procurement',
    tone: 'primary',
  };

  return {
    id: 'procurement-flow',
    command,
    title: '进货四步闭环',
    thinking: ['正在接入门店库存与在途订单…', '正在把清点 / 订货 / 收货 / 付款串成闭环…'],
    speech: `今天的进货流程拆成四步：清点 → 订货 → 收货 → 付款。${store.short}现在有 3 个异常要你看一眼：珍珠正常损耗、草莓今天到期、杯盖低于安全线。点「开始清点」我带你走一遍。`,
    cards: [
      {
        kind: 'steps',
        title: '今天要走的四步',
        steps: [
          { title: '清点', detail: 'POS 自动扣减，AI 标偏差与临期', status: 'active' },
          { title: '订货', detail: '销量 + 周末 + 天气预测，生成采购单', status: 'todo' },
          { title: '收货', detail: '拍送货单 OCR 比对，差异自动记账', status: 'todo' },
          { title: '付款', detail: '汇总应付、到期日与早付折扣', status: 'todo' },
        ],
      },
      { kind: 'alerts', title: '清点先看到 3 件事', items: [
        { severity: 'success', title: '珍珠蒸发 0.2kg', detail: '正常损耗，占比不到 3%。' },
        { severity: 'warn', title: '草莓今天到期', detail: '1.5kg 优先出单。' },
        { severity: 'warn', title: '杯盖低于安全线', detail: '现有 380 个 < 500。' },
      ] },
    ],
    actions: [start],
    route: '/procurement',
  };
}

/* ------------------------------ 对账 ------------------------------ */

function cashReconcile(command: string, storeId: string): FlowResult {
  const a = analyzeCash(storeId);
  const diffItems = cashDiffItems(a, storeId === 'all');
  const pending = diffItems.filter((d) => !d.fixed);
  const scopeName = storeId === 'all' ? '三家店' : (getStore(primaryStoreId(storeId))?.short ?? '门店');
  const speech =
    a.unexplained <= 0
      ? `${scopeName}今天应收 ${cad(a.receivable)}，扣平台抽成 ${cad(a.fees)} 后应到 ${cad(a.expected)}，实际到账 ${cad(a.received)}，分文不差 ✅。平台抽成我按 15% 逐笔核过了。`
      : storeId === 'all'
        ? `三家店今天应收 ${cad(a.receivable)}，扣平台抽成 ${cad(a.fees)} 后应到 ${cad(a.expected)}，实际到账 ${cad(a.received)}，差 ${cad(a.unexplained)}。市中心店这 C$42 不是丢钱——小票 #1042 把现金记成了刷卡；南门店现金那 C$36 还没找到小票，需要你标记待查。`
        : pending.length
          ? `${scopeName}今天应收 ${cad(a.receivable)}，扣平台抽成 ${cad(a.fees)} 后应到 ${cad(a.expected)}，实际到账 ${cad(a.received)}，差 ${cad(a.unexplained)}。现金差额还没找到小票，先标记待查，别急着当丢钱。`
          : `今天应收 ${cad(a.receivable)}，扣平台抽成 ${cad(a.fees)} 后应到 ${cad(a.expected)}，实际到账 ${cad(a.received)}，差 ${cad(a.unexplained)}。这不是丢钱——小票 #1042 把现金记成了刷卡。已定位，点一下就能校正，分文不差。`;

  const fix: FlowAction = {
    id: 'fix-cash-diff',
    label: pending.length ? '标记南门店差额待查' : '一键校正差额',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: pending.length ? '确认标记待查？' : '确认校正小票 #1042？',
    confirmLines: pending.length
      ? ['南门店现金差额 C$36.00 标记为待查', '已通知南门店店长张薇补充小票']
      : ['小票 #1042：刷卡 → 现金', '现金差额 C$42.00 → C$0.00', '日结报表同步更新'],
    effect: 'generic',
    effectData: { fixedAmount: a.unexplained },
    toast: pending.length ? '已标记待查，并通知张薇补小票' : '已校正小票 #1042，差额归零 ✅',
  };

  return {
    id: 'cash-reconcile',
    command,
    title: '每日对账',
    thinking: [
      '正在同步 Square 刷卡与现金清点…',
      '正在核对 Uber Eats / Skip / DoorDash 到账与抽成…',
      '正在逐笔归因差额…',
    ],
    speech,
    cards: [
      {
        kind: 'kpis',
        items: [
          { label: '应收', value: cad(a.receivable) },
          { label: '实到', value: cad(a.received), tone: 'success' },
          { label: '差额', value: cad(a.unexplained), tone: a.unexplained > 0 ? 'warn' : 'success' },
          { label: '平台抽成', value: cad(a.fees), tone: 'default' },
        ],
      },
      {
        kind: 'diff',
        title: '逐笔差额解释',
        receivable: cad(a.receivable),
        received: cad(a.received),
        delta: cad(a.unexplained),
        items: diffItems,
        note: a.unexplained > 0 ? '差额 ≠ 丢钱：先看支付方式是否录错，再看平台抽成。' : '所有差额已归因，分文不差。',
      },
    ],
    actions: [fix, { id: 'goto-cash', label: '打开日结', kind: 'navigate', to: '/cash', tone: 'ghost' }],
    route: '/cash',
  };
}

/* ------------------------------ 经营 ------------------------------ */

function insightsWeek(command: string, storeId: string): FlowResult {
  const scoped = storeId === 'all' ? weekly : weekly.filter((w) => w.storeId === primaryStoreId(storeId));
  const revenue = sum(scoped.map((w) => w.revenue));
  const cogs = sum(scoped.map((w) => w.cogs));
  const labor = sum(scoped.map((w) => w.labor));
  const rent = sum(scoped.map((w) => w.rent));
  const marketing = sum(scoped.map((w) => w.marketing));
  const other = sum(scoped.map((w) => w.other));
  const profit = revenue - cogs - labor - rent - marketing - other;
  const margin = (profit / revenue) * 100;
  const lastProfit = sum(scoped.map((w) => w.lastWeekProfit));
  const delta = profit - lastProfit;
  const teaShare = revenue > 0 ? scoped.reduce((acc, w) => acc + w.teaCostShare * w.revenue, 0) / revenue : 0;
  const lastTeaShare = revenue > 0 ? scoped.reduce((acc, w) => acc + w.lastTeaCostShare * w.revenue, 0) / revenue : 0;
  const worst = [...scoped].sort((a, b) => b.cogs / b.revenue - a.cogs / a.revenue)[0];
  const worstStore = getStore(worst.storeId);

  const rows: TableCell[][] = scoped.map((w) => {
    const p = w.revenue - w.cogs - w.labor - w.rent - w.marketing - w.other;
    const m = (p / w.revenue) * 100;
    const st = getStore(w.storeId);
    return [
      st?.short ?? w.storeId,
      cad(w.revenue),
      cad(p),
      { text: `${m.toFixed(1)}%`, tone: m < 12 ? 'warn' : 'default' },
      { text: `${st?.lossRate ?? 0}%`, tone: (st?.lossRate ?? 0) > 6 ? 'danger' : 'default' },
    ];
  });

  return {
    id: 'insights-week',
    command,
    title: '本周经营复盘',
    thinking: [
      '正在拉三家店本周营收、食材、人工与租金…',
      '正在计算毛利与净利，并对比上周…',
      '正在扫描异常成本项…',
    ],
    speech: `这周${storeId === 'all' ? '三家店' : (getStore(primaryStoreId(storeId))?.short ?? '门店')}营收 ${cad(revenue)}，净利 ${cad(profit)}，净利率 ${margin.toFixed(1)}%，比上周少赚 ${cad(Math.abs(delta))}（${delta >= 0 ? '+' : '−'}${((Math.abs(delta) / lastProfit) * 100).toFixed(0)}%）。钱主要少在茶叶：成本占比从 ${lastTeaShare.toFixed(0)}% 涨到 ${teaShare.toFixed(0)}%，查一下是不是供应商调价。${worstStore && worstStore.lossRate > 5 ? `${worstStore.short}损耗 ${worstStore.lossRate}%，也偏高。` : ''}`,
    cards: [
      {
        kind: 'kpis',
        items: [
          { label: '本周营收', value: cad(revenue) },
          { label: '净利', value: cad(profit), tone: 'success' },
          { label: '净利率', value: `${margin.toFixed(1)}%`, tone: margin < 15 ? 'warn' : 'success' },
          { label: '环比', value: `${delta >= 0 ? '+' : '−'}${cad(Math.abs(delta))}`, tone: delta >= 0 ? 'success' : 'danger' },
        ],
      },
      {
        kind: 'table',
        title: '分店表现',
        columns: ['门店', '营收', '净利', '净利率', '损耗率'],
        rows,
      },
      {
        kind: 'alerts',
        title: '异常预警',
        items: [
          { severity: 'danger', title: `茶叶成本占比 ${lastTeaShare.toFixed(0)}% → ${teaShare.toFixed(0)}%`, detail: '高于近 8 周均值，优先核对茶农茶业本周调价。' },
          ...(worstStore && worstStore.lossRate > 5
            ? [{ severity: 'warn' as const, title: `${worstStore.short}损耗率 ${worstStore.lossRate}%`, detail: '是另外两店的 2 倍，查报废记录与鲜果周转。' }]
            : []),
        ],
      },
      {
        kind: 'bullets',
        title: '本周日营收（CAD）',
        items: revenueTrend.map((v, i) => `${cnDow[(i + 1) % 7]} · ${cad(v)}`),
      },
    ],
    actions: [{ id: 'goto-insights', label: '查看经营明细', kind: 'navigate', to: '/insights', tone: 'primary' }],
    route: '/insights',
  };
}

/* ------------------------------ 税务 ------------------------------ */

function taxMonth(command: string): FlowResult {
  const remind: FlowAction = {
    id: 'set-cra-reminder',
    label: '设置 CRA 提醒',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: '确认设置申报提醒？',
    confirmLines: ['12月13日（提前 2 天）提醒交 CPP / EI / 所得税', '2027年1月29日提醒 GST/HST 申报', '提醒发到你的手机与 App'],
    effect: 'generic',
    effectData: { reminder: 'CRA' },
    toast: 'CRA 提醒已设好，到期前我会催你 🔔',
  };

  return {
    id: 'tax-month',
    command,
    title: '工资与税务',
    thinking: [
      '正在汇总本月 386 个工时…',
      '正在按 CRA 税率计算 CPP / EI / 所得税…',
      '正在核对申报日历与 GST/HST 节点…',
    ],
    speech: `本月工资代扣合计 ${cad(taxSummary.total)}：CPP ${cad(taxSummary.cpp)}、EI ${cad(taxSummary.ei)}、所得税 ${cad(taxSummary.tax)}。12月15日前要交 CRA，还有 13 天。GST/HST 这季 ${cad(taxSummary.gstAmount)}，明年 1月31日前申报。要不要我把提醒设好？`,
    cards: [
      {
        kind: 'kpis',
        items: [
          { label: '本月代扣', value: cad(taxSummary.total), tone: 'warn' },
          { label: '申报截止', value: '12月15日', tone: 'danger' },
          { label: 'GST/HST', value: cad(taxSummary.gstAmount) },
          { label: 'GST 截止', value: '1月31日' },
        ],
      },
      {
        kind: 'table',
        title: '代扣明细',
        columns: ['项目', '基数', '金额'],
        rows: [
          ['CPP', cad(taxSummary.gross), cad(taxSummary.cpp)],
          ['EI', cad(taxSummary.gross), cad(taxSummary.ei)],
          ['联邦所得税', cad(taxSummary.gross), cad(taxSummary.tax)],
          [{ text: '合计', tone: 'danger' }, cad(taxSummary.gross), { text: cad(taxSummary.total), tone: 'danger' }],
        ],
        note: '按 CRA 2026 税率估算；年终会自动生成 T4 草稿。',
      },
      {
        kind: 'alerts',
        title: '申报日历',
        items: [
          { severity: 'danger', title: '12月15日 · 本月代扣汇缴', detail: '迟交会有罚息，建议提前 2 天完成。' },
          { severity: 'warn', title: '2027年1月31日 · GST/HST 季度申报', detail: `本季应缴 ${cad(taxSummary.gstAmount)}。` },
          { severity: 'info', title: 'T4 草稿', detail: '2027年2月底前生成，员工可自助下载。' },
        ],
      },
    ],
    actions: [remind, { id: 'goto-tax', label: '查看工资单', kind: 'navigate', to: '/tax', tone: 'ghost' }],
    route: '/tax',
  };
}

/* ------------------------------ 多店 ------------------------------ */

function storesCompare(command: string): FlowResult {
  const yesterday = sum(stores.map((s) => s.yesterdayRevenue));
  const worst = [...stores].sort((a, b) => b.lossRate - a.lossRate)[0];
  return {
    id: 'stores-compare',
    command,
    title: '三家店昨天怎么样',
    thinking: [
      '正在汇总三家店昨天的 POS 与平台数据…',
      '正在对比损耗率、人效与差评…',
      '正在点名最需要处理的店…',
    ],
    speech: `三家店昨天合计营收 ${cad(yesterday)}。西茂店最能打（${cad(stores[1].yesterdayRevenue)}），市中心店稳。${worst.short}损耗率 ${worst.lossRate}%，是另外两店的两倍，差评也最多（${worst.badReviews} 条）——先查南门店的报废记录。另外三家店珍珠合订 24kg，统一向 Sysco 下单能再省 C$48。`,
    cards: [
      {
        kind: 'compare',
        title: '昨日跨店对比',
        columns: ['门店', '营收', '损耗率', '人效', '差评'],
        rows: stores.map((s) => ({
          name: s.short,
          values: [
            cad(s.yesterdayRevenue),
            { text: `${s.lossRate}%`, tone: s.lossRate > 6 ? 'danger' : 'default' },
            `${s.laborEfficiency}`,
            { text: `${s.badReviews} 条`, tone: s.badReviews > 3 ? 'danger' : 'default' },
          ],
          highlight: s.id === worst.id,
        })),
        note: '人效 = 每工时营业额（CAD）。',
      },
      {
        kind: 'alerts',
        title: 'AI 点名',
        items: [
          { severity: 'danger', title: `${worst.short}：损耗率 ${worst.lossRate}%`, detail: `差评 ${worst.badReviews} 条，建议今天查报废与鲜果周转。` },
          { severity: 'success', title: '集中采购可省 C$48', detail: '三家店珍珠合计 24kg，合并向 Sysco 下单。' },
          { severity: 'info', title: '人员调配', detail: '西茂店 Emily 本周 38h，可支援市中心店周六晚高峰。' },
        ],
      },
    ],
    actions: [{ id: 'goto-stores', label: '打开多店看板', kind: 'navigate', to: '/stores', tone: 'primary' }],
    route: '/stores',
  };
}

/* ------------------------------ 应付 ------------------------------ */

function payables(command: string, storeId: string): FlowResult {
  const id = primaryStoreId(storeId);
  const unpaid = ordersFor(storeId === 'all' ? 'central' : id).filter((o) => !o.paid);
  const total = sum(unpaid.map((o) => o.total));
  const discount = sum(unpaid.map((o) => o.earlyPayDiscount));

  const pay: FlowAction = {
    id: 'pay-suppliers',
    label: '安排 EFT 付款',
    tone: 'primary',
    kind: 'confirm',
    confirmTitle: `确认支付 ${cad(total)}？`,
    confirmLines: [
      ...unpaid.map((o) => `${o.supplier} · ${cad(o.total)} · ${dayLabel(o.dueDate)}到期`),
      `合计 ${cad(total)}，早付折扣 ${cad(discount)}`,
      '确认后安排 EFT，付款结果回到应付清单',
    ],
    effect: 'payment',
    effectData: {
      amount: total,
      suppliers: unpaid.map((o) => o.supplier),
      orderIds: unpaid.map((o) => o.id),
    },
    toast: `EFT 已安排：${cad(total)}，早付省 ${cad(discount)} ✅`,
  };

  return {
    id: 'payables',
    command,
    title: '供应商付款',
    thinking: ['正在汇总未付订单与到期日…', '正在计算早付折扣与最佳付款时间…'],
    speech: `现在有 ${unpaid.length} 笔未付，合计 ${cad(total)}。${unpaid.map((o) => `${o.supplier} ${cad(o.total)} 在 ${dayLabel(o.dueDate)} 到期${o.earlyPayDiscount ? `，早付省 ${cad(o.earlyPayDiscount)}` : ''}`).join('；')}。要现在安排 EFT 吗？`,
    cards: payablesCards(id),
    actions: [pay],
    route: '/procurement',
  };
}

/* ------------------------------ 员工 ------------------------------ */

function tasksSummary(command: string, storeId: string): FlowResult {
  const id = primaryStoreId(storeId);
  const tasks = tasksFor(id);
  const undone = tasks.filter((t) => !t.done);
  const rows: TableCell[][] = tasks.map((t) => [
    t.title,
    t.assignee,
    t.due,
    { text: t.done ? '已完成' : '待完成', tone: t.done ? 'success' : 'warn' },
  ]);

  return {
    id: 'staff-tasks',
    command,
    title: '今日员工任务',
    thinking: ['正在读取明日营业预测…', '正在按岗位与工时派发备料 / 清洁 / 盘点任务…'],
    speech: `今天派了 ${tasks.length} 个任务：${tasks.map((t) => `${t.assignee}${t.title.split('：')[0]}`).join('、')}。还有 ${undone.length} 个没勾，最晚 ${undone[0]?.due?.replace('今日 ', '') ?? '17:00'} 前要完成。`,
    cards: [
      {
        kind: 'table',
        title: '今日任务',
        columns: ['任务', '负责人', '截止', '状态'],
        rows,
      },
      {
        kind: 'alerts',
        title: '需要盯一下',
        items: undone.slice(0, 2).map((t) => ({ severity: 'warn' as const, title: `${t.assignee} · ${t.title}`, detail: `${t.due} 截止，尚未完成。` })),
      },
    ],
    actions: [{ id: 'goto-tasks', label: '用员工版查看', kind: 'navigate', to: '/staff/tasks', tone: 'primary' }],
    route: '/staff/tasks',
  };
}

function chatSummary(command: string, storeId: string): FlowResult {
  const messages = chatsFor(storeId === 'all' ? 'central' : primaryStoreId(storeId));
  const todos = messages.filter((m) => m.todo);
  return {
    id: 'chat-summary',
    command,
    title: '群消息总结',
    thinking: ['正在读取门店群最近消息…', '正在提取待办与需要老板拍板的事项…'],
    speech: `群里有 ${messages.length} 条新消息，我提炼出 ${todos.length} 件要你拍板的事：${todos.slice(0, 3).map((t) => t.todo).join('、')}。陈晓周六请假我已经走换班流程了。要不要我生成待办并 @ 店长？`,
    cards: [
      {
        kind: 'bullets',
        title: '提取的待办',
        items: todos.map((t) => `${t.todo} —— ${t.from}（${t.at}）`),
      },
      {
        kind: 'alerts',
        title: '建议',
        items: [
          { severity: 'info', title: '排班争议走正式流程', detail: '陈晓请假已自动进入换班审批，不在群里扯。' },
          { severity: 'warn', title: '冰箱温度 8°C', detail: '高于 4°C 冷链标准，建议今天报修并记录。' },
        ],
      },
    ],
    actions: [
      {
        id: 'notify-todos',
        label: '生成待办并 @店长',
        tone: 'primary',
        kind: 'confirm',
        confirmTitle: '确认生成待办？',
        confirmLines: [...todos.map((t) => `@${t.from} · ${t.todo}`), '发送到门店群'],
        effect: 'notify',
        effectData: { channel: '团队群' },
        toast: '待办已生成，已在门店群 @ 相关同事 ✅',
      },
    ],
    route: '/staff/chat',
  };
}

function helpFlow(command: string): FlowResult {
  return {
    id: 'help',
    command,
    title: '换个说法试试',
    thinking: ['正在理解你的意思…'],
    speech: '这句我还没完全听懂。你可以直接说「今天收的钱对得上吗」「明天珍珠备多少」「这周我赚了多少」，或者点下面的快捷指令——效果一样。',
    cards: [{ kind: 'bullets', title: '试着这样说', items: EXAMPLE_COMMANDS.slice(0, 6) }],
    actions: [],
  };
}

/* ------------------------------ 入口 ------------------------------ */

export function buildFlow(flowId: FlowId, command: string, storeId: string): FlowResult {
  switch (flowId) {
    case 'schedule-weekend':
      return scheduleWeekend(command, storeId);
    case 'schedule-replace':
      return scheduleReplace(command, storeId);
    case 'procurement-forecast':
      return procurementForecast(command, storeId);
    case 'procurement-flow':
      return procurementFlow(command, storeId);
    case 'cash-reconcile':
      return cashReconcile(command, storeId);
    case 'insights-week':
      return insightsWeek(command, storeId);
    case 'tax-month':
      return taxMonth(command);
    case 'stores-compare':
      return storesCompare(command);
    case 'payables':
      return payables(command, storeId);
    case 'staff-tasks':
      return tasksSummary(command, storeId);
    case 'chat-summary':
      return chatSummary(command, storeId);
    default:
      return helpFlow(command);
  }
}

/** 员工版工资单：按员工 id 取月度代扣明细。 */
export function payrollBreakdown(staffId: string) {
  return payrollFor(staffId);
}

/** 员工版班表：按员工 id 过滤本周班次。 */
export function staffWeekShifts(staffId: string, storeId: string) {
  return shiftsFor(storeId).filter((s) => s.staffId === staffId);
}

export { staffById, staffTasks };

import type {
  ChatMessage,
  Order,
  QuickCommand,
  SettlementRow,
  Shift,
  SKU,
  Staff,
  StaffTask,
  Store,
} from '../types';

/** 演示日：2026-12-02（周三）。全项目使用固定数据，保证现场演示可复现。 */
export const DEMO_TODAY = '2026-12-02';
export const WEEK_DATES = [
  '2026-11-30', // 周一
  '2026-12-01', // 周二
  '2026-12-02', // 周三（演示日）
  '2026-12-03', // 周四
  '2026-12-04', // 周五
  '2026-12-05', // 周六
  '2026-12-06', // 周日
];

export const stores: Store[] = [
  {
    id: 'central',
    name: '茶语茶饮 · 市中心店',
    short: '市中心店',
    city: 'Edmonton',
    address: '102 Ave NW',
    manager: '王梅',
    todayRevenue: 3240.5,
    yesterdayRevenue: 3012.4,
    cash: 860,
    platformFees: 84.07,
    staffCount: 8,
    lossRate: 3.1,
    laborEfficiency: 68,
    badReviews: 2,
  },
  {
    id: 'west',
    name: '茶语茶饮 · 西茂店',
    short: '西茂店',
    city: 'Edmonton',
    address: 'West Edmonton Mall',
    manager: '李强',
    todayRevenue: 4120.8,
    yesterdayRevenue: 3890.2,
    cash: 1280,
    platformFees: 102.4,
    staffCount: 9,
    lossRate: 2.9,
    laborEfficiency: 74,
    badReviews: 1,
  },
  {
    id: 'south',
    name: '茶语茶饮 · 南门店',
    short: '南门店',
    city: 'Edmonton',
    address: 'Southgate Centre',
    manager: '张薇',
    todayRevenue: 2580.2,
    yesterdayRevenue: 2320.9,
    cash: 640,
    platformFees: 61.2,
    staffCount: 7,
    lossRate: 6.8,
    laborEfficiency: 59,
    badReviews: 5,
  },
];

export const staff: Staff[] = [
  {
    id: 'c8',
    name: '王梅',
    role: '店长',
    storeId: 'central',
    certifications: ['食品处理证', '急救证'],
    availability: '周一至周五 8:00–16:00',
    weeklyHours: 40,
    hourlyWage: 24,
  },
  {
    id: 'c1',
    name: '陈晓',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证'],
    availability: '周一至周六 10:00–18:00',
    weeklyHours: 32,
    hourlyWage: 17,
  },
  {
    id: 'c2',
    name: '林艾米',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证', '急救证'],
    availability: '周二至周五 9:00–17:00',
    weeklyHours: 28,
    hourlyWage: 17,
  },
  {
    id: 'c3',
    name: '刘洋',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证'],
    availability: '周一至周六 12:00–20:00',
    weeklyHours: 42,
    hourlyWage: 17,
  },
  {
    id: 'c4',
    name: '赵敏',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证'],
    availability: '周一至周五 14:00–22:00',
    weeklyHours: 36,
    hourlyWage: 17,
  },
  {
    id: 'c5',
    name: '孙悦',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证'],
    availability: '周五至周日 14:00–22:00',
    weeklyHours: 24,
    hourlyWage: 16,
  },
  {
    id: 'c6',
    name: 'Kevin',
    role: '员工',
    storeId: 'central',
    certifications: ['食品处理证'],
    availability: '周一至周四、周日 16:00–22:00',
    weeklyHours: 24,
    hourlyWage: 16,
  },
  {
    id: 'c7',
    name: '周杰',
    role: '员工',
    storeId: 'central',
    certifications: [],
    availability: '周六至周日 10:00–18:00',
    weeklyHours: 16,
    hourlyWage: 16,
  },
  {
    id: 'w1',
    name: '李强',
    role: '店长',
    storeId: 'west',
    certifications: ['食品处理证', '急救证'],
    availability: '周一至周六 8:00–16:00',
    weeklyHours: 42,
    hourlyWage: 25,
  },
  {
    id: 'w2',
    name: 'Emily',
    role: '员工',
    storeId: 'west',
    certifications: ['食品处理证'],
    availability: '周一至周日 10:00–18:00',
    weeklyHours: 38,
    hourlyWage: 17,
  },
  {
    id: 'w3',
    name: '阿杰',
    role: '员工',
    storeId: 'west',
    certifications: ['食品处理证'],
    availability: '周三至周日 14:00–22:00',
    weeklyHours: 34,
    hourlyWage: 17,
  },
  {
    id: 'w4',
    name: '张悦',
    role: '员工',
    storeId: 'west',
    certifications: ['食品处理证', '急救证'],
    availability: '周一至周五 12:00–20:00',
    weeklyHours: 36,
    hourlyWage: 17,
  },
  {
    id: 'w5',
    name: '陈晨',
    role: '员工',
    storeId: 'west',
    certifications: ['食品处理证'],
    availability: '周五至周日 16:00–22:00',
    weeklyHours: 20,
    hourlyWage: 16,
  },
  {
    id: 's1',
    name: '张薇',
    role: '店长',
    storeId: 'south',
    certifications: ['食品处理证', '急救证'],
    availability: '周一至周五 8:00–16:00',
    weeklyHours: 40,
    hourlyWage: 24,
  },
  {
    id: 's2',
    name: '刘婷',
    role: '员工',
    storeId: 'south',
    certifications: ['食品处理证'],
    availability: '周一至周日 10:00–18:00',
    weeklyHours: 38,
    hourlyWage: 17,
  },
  {
    id: 's3',
    name: '黄伟',
    role: '员工',
    storeId: 'south',
    certifications: ['食品处理证'],
    availability: '周二至周六 14:00–22:00',
    weeklyHours: 32,
    hourlyWage: 17,
  },
  {
    id: 's4',
    name: '林可',
    role: '员工',
    storeId: 'south',
    certifications: ['食品处理证'],
    availability: '周三至周日 12:00–20:00',
    weeklyHours: 30,
    hourlyWage: 17,
  },
  {
    id: 's5',
    name: '苏珊',
    role: '员工',
    storeId: 'south',
    certifications: [],
    availability: '周五至周日 16:00–22:00',
    weeklyHours: 16,
    hourlyWage: 16,
  },
  {
    id: 's6',
    name: '马超',
    role: '员工',
    storeId: 'south',
    certifications: ['食品处理证'],
    availability: '周一至周四 16:00–22:00',
    weeklyHours: 24,
    hourlyWage: 16,
  },
];

/* ------------------------------ 班表 ------------------------------ */

interface ShiftPattern {
  staffId: string;
  start: string;
  end: string;
  days: number[]; // 1=周一 ... 7=周日
}

const SHIFT_PATTERNS: Record<string, ShiftPattern[]> = {
  central: [
    { staffId: 'c8', start: '08:00', end: '16:00', days: [1, 2, 3, 4, 5] },
    { staffId: 'c1', start: '10:00', end: '18:00', days: [1, 2, 3, 4, 5, 6] },
    { staffId: 'c2', start: '09:00', end: '17:00', days: [2, 3, 4, 5] },
    { staffId: 'c3', start: '12:00', end: '20:00', days: [1, 2, 3, 4, 5, 6] },
    { staffId: 'c4', start: '14:00', end: '22:00', days: [1, 2, 3, 4, 5] },
    { staffId: 'c5', start: '14:00', end: '22:00', days: [5, 6, 7] },
    { staffId: 'c6', start: '16:00', end: '22:00', days: [1, 2, 3, 4, 7] },
    { staffId: 'c7', start: '10:00', end: '18:00', days: [6, 7] },
  ],
  west: [
    { staffId: 'w1', start: '08:00', end: '16:00', days: [1, 2, 3, 4, 5, 6] },
    { staffId: 'w2', start: '10:00', end: '18:00', days: [1, 2, 3, 4, 5, 6, 7] },
    { staffId: 'w3', start: '14:00', end: '22:00', days: [3, 4, 5, 6, 7] },
    { staffId: 'w4', start: '12:00', end: '20:00', days: [1, 2, 3, 4, 5] },
    { staffId: 'w5', start: '16:00', end: '22:00', days: [5, 6, 7] },
  ],
  south: [
    { staffId: 's1', start: '08:00', end: '16:00', days: [1, 2, 3, 4, 5] },
    { staffId: 's2', start: '10:00', end: '18:00', days: [1, 2, 3, 4, 5, 6, 7] },
    { staffId: 's3', start: '14:00', end: '22:00', days: [2, 3, 4, 5, 6] },
    { staffId: 's4', start: '12:00', end: '20:00', days: [3, 4, 5, 6, 7] },
    { staffId: 's5', start: '16:00', end: '22:00', days: [5, 6, 7] },
    { staffId: 's6', start: '16:00', end: '22:00', days: [1, 2, 3, 4] },
  ],
};

function buildShifts(): Shift[] {
  const result: Shift[] = [];
  for (const [storeId, patterns] of Object.entries(SHIFT_PATTERNS)) {
    patterns.forEach((p, pi) => {
      p.days.forEach((day) => {
        const isSaturdaySick = storeId === 'central' && p.staffId === 'c1' && day === 6;
        result.push({
          id: `${storeId}-sh-${pi}-${day}`,
          storeId,
          staffId: p.staffId,
          date: WEEK_DATES[day - 1],
          start: p.start,
          end: p.end,
          status: isSaturdaySick ? 'swap-pending' : 'confirmed',
          conflict: isSaturdaySick ? '临时请假，待顶班' : undefined,
        });
      });
    });
  }
  return result;
}

export const shifts: Shift[] = buildShifts();

/* ------------------------------ 库存 ------------------------------ */

interface SkuSeed {
  key: string;
  name: string;
  category: SKU['category'];
  unit: string;
  onHand: number;
  safetyStock: number;
  unitCost: number;
  dailyUsage: number;
  expiryDate?: string;
}

const SKU_SEEDS: SkuSeed[] = [
  { key: 'pearl', name: '珍珠', category: '原料', unit: 'kg', onHand: 3.2, safetyStock: 4, unitCost: 8.5, dailyUsage: 1.4 },
  { key: 'coco', name: '椰果', category: '原料', unit: 'kg', onHand: 2.1, safetyStock: 1.5, unitCost: 6.2, dailyUsage: 0.5 },
  { key: 'syrup', name: '果糖', category: '原料', unit: 'L', onHand: 5.8, safetyStock: 4, unitCost: 4.8, dailyUsage: 1.1 },
  { key: 'jasmine', name: '茉莉绿茶', category: '原料', unit: 'kg', onHand: 1.2, safetyStock: 1.5, unitCost: 22, dailyUsage: 0.35 },
  { key: 'assam', name: '阿萨姆红茶', category: '原料', unit: 'kg', onHand: 0.9, safetyStock: 1, unitCost: 26, dailyUsage: 0.3 },
  { key: 'milk', name: '鲜奶', category: '原料', unit: 'L', onHand: 8, safetyStock: 10, unitCost: 3.2, dailyUsage: 3.6, expiryDate: '2026-12-04' },
  { key: 'strawberry', name: '草莓', category: '原料', unit: 'kg', onHand: 1.5, safetyStock: 2, unitCost: 12.8, dailyUsage: 1.2, expiryDate: '2026-12-02' },
  { key: 'mango', name: '芒果', category: '原料', unit: 'kg', onHand: 3.2, safetyStock: 2, unitCost: 9.6, dailyUsage: 0.8, expiryDate: '2026-12-05' },
  { key: 'passion', name: '百香果', category: '原料', unit: 'kg', onHand: 2.4, safetyStock: 1.5, unitCost: 11, dailyUsage: 0.6 },
  { key: 'cup', name: '500ml 杯', category: '包材', unit: '个', onHand: 420, safetyStock: 500, unitCost: 0.28, dailyUsage: 180 },
  { key: 'lid', name: '杯盖', category: '包材', unit: '个', onHand: 380, safetyStock: 500, unitCost: 0.12, dailyUsage: 180 },
  { key: 'film', name: '封口膜', category: '包材', unit: '卷', onHand: 3, safetyStock: 2, unitCost: 18, dailyUsage: 0.4 },
  { key: 'straw', name: '吸管', category: '包材', unit: '根', onHand: 900, safetyStock: 600, unitCost: 0.03, dailyUsage: 220 },
  { key: 'bag', name: '打包袋', category: '包材', unit: '个', onHand: 260, safetyStock: 300, unitCost: 0.15, dailyUsage: 90 },
  { key: 'cleaner', name: '清洁剂', category: '耗材', unit: '瓶', onHand: 4, safetyStock: 2, unitCost: 7.5, dailyUsage: 0.3 },
];

const STORE_FACTOR: Record<string, number> = { central: 1, west: 1.25, south: 0.85 };

function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export const skus: SKU[] = Object.entries(STORE_FACTOR).flatMap(([storeId, factor]) =>
  SKU_SEEDS.map((s) => ({
    id: `${storeId}-${s.key}`,
    storeId,
    name: s.name,
    category: s.category,
    unit: s.unit,
    onHand: round(s.onHand * factor),
    safetyStock: round(s.safetyStock * factor),
    unitCost: s.unitCost,
    dailyUsage: round(s.dailyUsage * factor, 2),
    expiryDate: s.expiryDate,
  })),
);

/* ------------------------------ 应付账款 ------------------------------ */

export const orders: Order[] = [
  {
    id: 'po-1',
    supplier: 'Sysco Edmonton',
    storeId: 'central',
    items: [
      { skuId: 'central-pearl', name: '珍珠', qty: 8, unit: 'kg', unitCost: 8.5 },
      { skuId: 'central-lid', name: '杯盖', qty: 500, unit: '个', unitCost: 0.12 },
      { skuId: 'central-milk', name: '鲜奶', qty: 10, unit: 'L', unitCost: 3.2 },
    ],
    total: 320,
    dueDate: '2026-12-05',
    paid: false,
    earlyPayDiscount: 6.4,
  },
  {
    id: 'po-2',
    supplier: '茶农茶业',
    storeId: 'central',
    items: [
      { skuId: 'central-jasmine', name: '茉莉绿茶', qty: 2, unit: 'kg', unitCost: 22 },
      { skuId: 'central-assam', name: '阿萨姆红茶', qty: 1.5, unit: 'kg', unitCost: 26 },
    ],
    total: 180,
    dueDate: '2026-12-03',
    paid: true,
    earlyPayDiscount: 0,
  },
  {
    id: 'po-3',
    supplier: '鲜果直供',
    storeId: 'central',
    items: [
      { skuId: 'central-strawberry', name: '草莓', qty: 4, unit: 'kg', unitCost: 12.8 },
      { skuId: 'central-mango', name: '芒果', qty: 4.5, unit: 'kg', unitCost: 9.6 },
    ],
    total: 96,
    dueDate: '2026-12-06',
    paid: false,
    earlyPayDiscount: 1.9,
  },
  {
    id: 'po-4',
    supplier: '佳美包材',
    storeId: 'central',
    items: [
      { skuId: 'central-cup', name: '500ml 杯', qty: 500, unit: '个', unitCost: 0.28 },
      { skuId: 'central-film', name: '封口膜', qty: 5, unit: '卷', unitCost: 18 },
    ],
    total: 245,
    dueDate: '2026-12-08',
    paid: false,
    earlyPayDiscount: 0,
  },
  {
    id: 'po-w1',
    supplier: 'Sysco Edmonton',
    storeId: 'west',
    items: [{ skuId: 'west-pearl', name: '珍珠', qty: 12, unit: 'kg', unitCost: 8.5 }],
    total: 410,
    dueDate: '2026-12-07',
    paid: false,
    earlyPayDiscount: 8.2,
  },
  {
    id: 'po-s1',
    supplier: '佳美包材',
    storeId: 'south',
    items: [{ skuId: 'south-cup', name: '500ml 杯', qty: 700, unit: '个', unitCost: 0.28 }],
    total: 210,
    dueDate: '2026-12-09',
    paid: false,
    earlyPayDiscount: 0,
  },
];

/* ------------------------------ 对账 ------------------------------ */

export const settlements: Record<string, SettlementRow[]> = {
  central: [
    { channel: 'Square 刷卡', receivable: 1820, received: 1820, note: 'T+1 已到账' },
    {
      channel: '现金',
      receivable: 860,
      received: 818,
      note: '小票 #1042 C$42 误记为刷卡，实为现金',
      fixed: true,
      tone: 'success',
    },
    {
      channel: 'Uber Eats',
      receivable: 328.4,
      received: 279.14,
      note: '平台抽成 15% · C$49.26',
    },
    {
      channel: 'Skip',
      receivable: 152.1,
      received: 129.29,
      note: '平台抽成 15% · C$22.81',
    },
    {
      channel: 'DoorDash',
      receivable: 80,
      received: 68,
      note: '平台抽成 15% · C$12.00',
    },
  ],
  west: [
    { channel: 'Square 刷卡', receivable: 2310, received: 2310, note: 'T+1 已到账' },
    { channel: '现金', receivable: 1280, received: 1280, note: '现金清点一致 ✅', tone: 'success' },
    { channel: 'Uber Eats', receivable: 388.6, received: 330.31, note: '平台抽成 15% · C$58.29' },
    { channel: 'Skip', receivable: 142.2, received: 120.87, note: '平台抽成 15% · C$21.33' },
    { channel: 'DoorDash', receivable: 120, received: 102, note: '平台抽成 15% · C$18.00' },
  ],
  south: [
    { channel: 'Square 刷卡', receivable: 1420, received: 1420, note: 'T+1 已到账' },
    { channel: '现金', receivable: 640, received: 604, note: '差额 C$36，未找到小票', tone: 'danger' },
    { channel: 'Uber Eats', receivable: 328.4, received: 279.14, note: '平台抽成 15% · C$49.26' },
    { channel: 'Skip', receivable: 152.1, received: 129.29, note: '平台抽成 15% · C$22.81' },
    { channel: 'DoorDash', receivable: 80, received: 68, note: '平台抽成 15% · C$12.00' },
  ],
};

/* ------------------------------ 经营周报 ------------------------------ */

export interface WeeklyStoreMetric {
  storeId: string;
  revenue: number;
  cogs: number;
  labor: number;
  rent: number;
  marketing: number;
  other: number;
  lastWeekProfit: number;
  teaCostShare: number;
  lastTeaCostShare: number;
}

export const weekly: WeeklyStoreMetric[] = [
  {
    storeId: 'central',
    revenue: 7240,
    cogs: 2790,
    labor: 1680,
    rent: 900,
    marketing: 150,
    other: 330,
    lastWeekProfit: 1580,
    teaCostShare: 26,
    lastTeaCostShare: 18,
  },
  {
    storeId: 'west',
    revenue: 9120,
    cogs: 3330,
    labor: 2050,
    rent: 1150,
    marketing: 180,
    other: 390,
    lastWeekProfit: 2180,
    teaCostShare: 21,
    lastTeaCostShare: 19,
  },
  {
    storeId: 'south',
    revenue: 6120,
    cogs: 2740,
    labor: 1490,
    rent: 750,
    marketing: 150,
    other: 384,
    lastWeekProfit: 1020,
    teaCostShare: 24,
    lastTeaCostShare: 20,
  },
];

export const revenueTrend = [2980, 3060, 3240, 3120, 3580, 4100, 2400];

/* ------------------------------ 工资 / 税务 ------------------------------ */

export interface PayrollSummary {
  staffId: string;
  hours: number;
  gross: number;
  cpp: number;
  ei: number;
  tax: number;
  net: number;
}

export const payroll: PayrollSummary[] = staff.map((s) => {
  const hours = s.weeklyHours * 4 + (s.id === 'c1' ? 4 : 0);
  const gross = Math.round(hours * s.hourlyWage * 100) / 100;
  const cpp = Math.round(gross * 0.0595 * 100) / 100;
  const ei = Math.round(gross * 0.0166 * 100) / 100;
  const tax = Math.round(gross * 0.09 * 100) / 100;
  return { staffId: s.id, hours, gross, cpp, ei, tax, net: Math.round((gross - cpp - ei - tax) * 100) / 100 };
});

export const taxSummary = {
  monthHours: 386,
  gross: 7420,
  cpp: 441.49,
  ei: 123.17,
  tax: 618.9,
  total: 1183.56,
  dueDate: '2026-12-15',
  gstDue: '2027-01-31',
  gstAmount: 2140,
};

/* ------------------------------ 团队沟通 ------------------------------ */

export const chats: ChatMessage[] = [
  {
    id: 'ch-1',
    storeId: 'central',
    from: '孙悦',
    text: '明天下午我可能要晚到 20 分钟，能帮我顶一下前台吗？',
    at: '09:12',
    todo: '前台顶班 14:00–14:20',
  },
  {
    id: 'ch-2',
    storeId: 'central',
    from: 'Kevin',
    text: '冰箱温度有点高，显示 8 度，要不要报修？',
    at: '09:40',
    todo: '确认冰箱温度并报修',
  },
  {
    id: 'ch-3',
    storeId: 'central',
    from: '王梅',
    text: '本周六草莓到货 6kg，记得先做临期那批。',
    at: '10:05',
    todo: '周六优先消耗临期草莓',
  },
  {
    id: 'ch-4',
    storeId: 'central',
    from: '赵敏',
    text: '新来的兼职下周一入职，需要排培训。',
    at: '10:22',
    todo: '安排新兼职入职培训',
  },
  {
    id: 'ch-5',
    storeId: 'central',
    from: '陈晓',
    text: '我周六发烧了，实在来不了，已经跟店长说了 😷',
    at: '10:31',
    todo: '周六班次已发起换班',
  },
  {
    id: 'ch-6',
    storeId: 'west',
    from: 'Emily',
    text: '晚高峰排队有点长，能不能多排一个人？',
    at: '11:02',
    todo: '评估周五晚高峰增排 1 人',
  },
  {
    id: 'ch-7',
    storeId: 'south',
    from: '刘婷',
    text: '今天有个客人投诉等太久，已经道歉并送了券。',
    at: '11:18',
    todo: '复盘南门店出杯速度',
  },
];

/* ------------------------------ 员工任务 ------------------------------ */

export const staffTasks: StaffTask[] = [
  {
    id: 't-1',
    storeId: 'central',
    title: '备料：珍珠 8kg、茶底 6L',
    assignee: '陈晓',
    due: '今日 10:30',
    done: false,
    kind: '备料',
  },
  {
    id: 't-2',
    storeId: 'central',
    title: '清洁：封口机与操作台',
    assignee: 'Kevin',
    due: '今日 15:00',
    done: true,
    kind: '清洁',
  },
  {
    id: 't-3',
    storeId: 'central',
    title: '盘点：杯盖、吸管、打包袋',
    assignee: '孙悦',
    due: '今日 17:00',
    done: false,
    kind: '盘点',
  },
  {
    id: 't-4',
    storeId: 'central',
    title: '临期处理：草莓优先出单',
    assignee: '赵敏',
    due: '今日 12:00',
    done: false,
    kind: '临期',
  },
  {
    id: 't-5',
    storeId: 'west',
    title: '备料：珍珠 12kg',
    assignee: 'Emily',
    due: '今日 10:00',
    done: false,
    kind: '备料',
  },
  {
    id: 't-6',
    storeId: 'south',
    title: '清洁：制冰机',
    assignee: '刘婷',
    due: '今日 16:00',
    done: false,
    kind: '清洁',
  },
];

/* ------------------------------ 快捷指令 ------------------------------ */

export const quickCommands: QuickCommand[] = [
  { id: 'schedule', label: '排班', command: '帮我排下这周末的班', icon: 'CalendarDays' },
  { id: 'stock', label: '进货', command: '明天珍珠备多少', icon: 'PackagePlus' },
  { id: 'flow', label: '备货', command: '走一遍今天的进货流程', icon: 'ClipboardList' },
  { id: 'cash', label: '对账', command: '今天收的钱对得上吗', icon: 'Wallet' },
  { id: 'profit', label: '赚钱', command: '这周我赚了多少', icon: 'TrendingUp' },
  { id: 'tax', label: '税务', command: '这个月要交多少税', icon: 'ReceiptText' },
];

export const demoCommands = [
  '帮我排下这周末的班',
  '明天珍珠备多少',
  '今天收的钱对得上吗',
  '这个月要交多少税',
  '这周我赚了多少',
];

export const painPoints = [
  {
    id: 'schedule',
    index: 1,
    title: '排班冲突 + 劳工合规',
    subtitle: '小陈周六请假，谁来顶？',
    command: '小陈请假了谁来顶',
    tone: 'danger' as const,
    icon: 'CalendarDays',
  },
  {
    id: 'procurement',
    index: 2,
    title: '进货与库存浪费',
    subtitle: '明天珍珠备多少？杯盖够不够？',
    command: '明天珍珠备多少',
    tone: 'warn' as const,
    icon: 'PackagePlus',
  },
  {
    id: 'cash',
    index: 3,
    title: '每日收银对账',
    subtitle: '今天收的钱差 C$42，差在哪？',
    command: '今天收的钱对得上吗',
    tone: 'info' as const,
    icon: 'Wallet',
  },
  {
    id: 'tax',
    index: 4,
    title: '工资与税务合规',
    subtitle: '这个月要交多少税？别错过 15 号',
    command: '这个月要交多少税',
    tone: 'warn' as const,
    icon: 'ReceiptText',
  },
  {
    id: 'insights',
    index: 5,
    title: '经营数据看不懂',
    subtitle: '这周到底赚没赚？',
    command: '这周我赚了多少',
    tone: 'success' as const,
    icon: 'TrendingUp',
  },
];

/* ------------------------------ 选择器 ------------------------------ */

export function getStore(storeId: string): Store | undefined {
  return stores.find((s) => s.id === storeId);
}

export function scopedStores(storeId: string): Store[] {
  if (storeId === 'all') return stores;
  const one = getStore(storeId);
  return one ? [one] : stores;
}

/** 演示数据的默认门店：选中「全部门店」时，进货/排班等需要单店的操作落到市中心店。 */
export function primaryStoreId(storeId: string): string {
  return storeId === 'all' ? 'central' : storeId;
}

export function staffFor(storeId: string): Staff[] {
  return staff.filter((s) => s.storeId === storeId);
}

export function staffById(id: string): Staff | undefined {
  return staff.find((s) => s.id === id);
}

export function skusFor(storeId: string): SKU[] {
  return skus.filter((s) => s.storeId === primaryStoreId(storeId));
}

export function shiftsFor(storeId: string): Shift[] {
  if (storeId === 'all') return shifts;
  return shifts.filter((s) => s.storeId === storeId);
}

export function ordersFor(storeId: string): Order[] {
  if (storeId === 'all') return orders;
  return orders.filter((o) => o.storeId === storeId);
}

export function chatsFor(storeId: string): ChatMessage[] {
  if (storeId === 'all') return chats;
  return chats.filter((c) => c.storeId === storeId);
}

export function tasksFor(storeId: string): StaffTask[] {
  return staffTasks.filter((t) => t.storeId === primaryStoreId(storeId));
}

export function payrollFor(staffId: string): PayrollSummary | undefined {
  return payroll.find((p) => p.staffId === staffId);
}

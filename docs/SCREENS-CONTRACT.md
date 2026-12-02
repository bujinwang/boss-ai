# 屏幕实现契约（给并行实现的 subagents）

项目根目录：`/Users/bujin/Projects/boss-ai`。这是一个 **Vite + React 18 + TS + Tailwind + Zustand** 的移动端演示 App。只允许修改/创建自己负责的 screen 文件；**不要改共享文件**（components / store / data / ai / App.tsx）。如果确实需要共享改动，在最终报告里说明，不要动手。

## 必读文件（先读再写）

- `src/types.ts` — 所有数据类型与 ResultCard 协议
- `src/data/mock.ts` — 门店 / 员工 / SKU / 订单 / 班表 / 对账 / 周报 / 税务 / 群聊 / 任务，以及选择器
- `src/store/useAppStore.ts` — 全局状态与动作
- `src/components/ui.tsx` — Card / SectionTitle / Pill / Btn / Stat / Sheet / IconBadge / EmptyState / ProgressBar / toneText / toneSoft
- `src/components/PageHeader.tsx`、`StoreSwitcher.tsx`
- `src/components/ResultCards.tsx`、`AiParts.tsx`（FlowActions / SpeechBubble / ThinkingBubble）
- `src/components/Stepper.tsx`
- `src/ai/flows.ts` — 可复用 `procurementStepCards(storeId, step)`
- `src/lib/format.ts` — `cad()` / `cnDate()` / `cnDateFull()` / `weekday()` / `pct()` / `clamp()`
- `src/screens/today/Today.tsx` — **视觉与代码风格标杆，先看一遍**

## 设计规范（必须遵守）

- iPhone 逻辑宽度 390px；页面外层已有滚动容器，screen 根节点用 `pb-28` 左右给麦克风留空间。
- 暖橙主色 `brand`、浅底 `brand-soft`、深色文字 `ink`、次级 `ink-3`；成功 `success`、提醒 `warn`、危险 `danger`。
- 字号偏大：标题 24px bold，模块 17px，正文 13–14px，说明 10.5–12px。
- 卡片：`rounded-card`（16px）+ `bg-white` + `shadow-card`，页面内边距 `px-5`。
- 所有可点元素 ≥ 44px 高，必须有按压反馈（`press` class）。
- 金额一律 `cad(n)` → `C$1,240.50`；日期用中文（`cnDateFull`）。
- 文案中文，语气像懂行的老朋友：具体数字、店名、时间；敢指出问题但不刻薄。
- 只用已安装依赖：`react`、`react-router-dom`、`zustand`、`lucide-react`。不要新增依赖，不要图表库（用 CSS 画）。
- 不要引入死链：每个按钮都要有真实行为（导航 / executeCommand / requestConfirm / setToast / 本地状态）。

## 全局状态 API（`useAppStore`）

```ts
const storeId = useAppStore(s => s.storeId);        // 'all' | 'central' | 'west' | 'south'
const role = useAppStore(s => s.role);              // 'boss' | 'manager' | 'staff'
const setStore = useAppStore(s => s.setStore);
const setRole = useAppStore(s => s.setRole);
const openMic = useAppStore(s => s.openMic);
const executeCommand = useAppStore(s => s.executeCommand); // Promise<void>，会打开面板并跑 flow
const requestConfirm = useAppStore(s => s.requestConfirm); // (action: FlowAction, flowTitle: string)
const setToast = useAppStore(s => s.setToast);
const confirmedActions = useAppStore(s => s.confirmedActions); // string[]
const paidOrderIds = useAppStore(s => s.paidOrderIds);
const swapApproved = useAppStore(s => s.swapApproved);
const tasksDone = useAppStore(s => s.tasksDone);
const toggleTask = useAppStore(s => s.toggleTask);
const procurementStep = useAppStore(s => s.procurementStep);
const setProcurementStep = useAppStore(s => s.setProcurementStep);
const startDemo = useAppStore(s => s.startDemo);
const resetDemoData = useAppStore(s => s.resetDemoData);
const setSubscription = useAppStore(s => s.setSubscription);
```

调用 AI：`const ask = (cmd: string) => { openMic(); void executeCommand(cmd); }`。
二次确认：构造 `FlowAction`（见 types.ts）并 `requestConfirm(action, '页面/流程标题')`，共享 ConfirmSheet 会弹出预览并在确认后写时间线 + toast。

## 数据选择器（`src/data/mock.ts`）

`stores`、`staffFor(storeId)`、`skusFor(storeId)`、`shiftsFor(storeId)`、`ordersFor(storeId)`、`settlements[storeId]`、`weekly`、`payroll`、`taxSummary`、`chatsFor(storeId)`、`tasksFor(storeId)`、`primaryStoreId(storeId)`（'all' → 'central'）、`getStore(id)`、`scopedStores(storeId)`、`WEEK_DATES`、`DEMO_TODAY`、`revenueTrend`、`staffById(id)`。

## 代码规则

- 每个 screen 文件导出**具名组件**（如 `export function Schedule()`），不要 default export。
- 不使用 `any`；不要留 unused import / variable（构建开启了 `noUnusedLocals`）。
- 页面状态优先用局部 `useState`；跨页演示状态用 store。
- 可复用共享组件，但不要为了复用去改共享文件。
- 完成后可运行：`cd /Users/bujin/Projects/boss-ai && npx tsc --noEmit -p tsconfig.app.json 2>&1 | grep '你的文件路径'`；不要运行 `npm run build` 或 `npm install`，不要启动 dev server（主会话统一做）。

# 掌柜 AI（BossAI）

[![CI](https://github.com/bujinwang/boss-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/bujinwang/boss-ai/actions/workflows/ci.yml)

面向**加拿大餐饮小老板**（餐厅 / 奶茶店）的**移动优先、语音优先** AI 管店 App 演示原型。
老板不学软件、不填表格——**说一句话，活就干完**。

- 覆盖 3 家门店（埃德蒙顿）的多店经营、老板 / 店长 / 员工三态角色
- 5 大痛点闭环：排班合规、进货浪费、收银对账、工资税务、经营复盘
- 奶茶店进货四步闭环：清点 → 订货 → 收货 → 付款
- 全部本地 mock 数据 + 脚本化 AI，**无后端、无 API Key、离线可跑**

<p align="center">
  <img src="docs/screenshot-today.png" width="440" alt="首页 Today" />
  <img src="docs/screenshot-demo.png" width="440" alt="掌柜在听 · AI 对话" />
</p>

> 这是一个用于投资人 / 真实老板现场演示的高保真原型，不接真实 POS、CRA、OCR 或支付。

---

## 快速开始

```bash
npm install
npm run dev
```

打开终端提示的地址（默认 http://localhost:5173）。桌面浏览器会居中显示 390 × 844 的 iPhone 画布；手机浏览器直接全屏运行。

生产构建：

```bash
npm run build
npm run preview
```

环境要求：Node 18+（开发使用 Node 24 验证），现代浏览器。语音输入使用 Web Speech API；不支持时自动回退到快捷指令与文字输入，**演示不受影响**。

---

## 演示脚本（照着点）

### A. 一键演示（最稳，15 秒）

1. 首页点橙色大按钮 **「▶ 一键演示全部 5 大痛点」**。
2. 掌柜面板自动依次执行：排班冲突 → 进货备货 → 收银对账 → 工资税务 → 经营复盘，每条都有 AI 思考过程、人话结论和结果卡片。
3. 结束后可继续点卡片上的「确认执行 / 生成采购单 / 一键校正」等下一步动作，体验二次确认与操作时间线。

### B. 5 大痛点逐条演示

| # | 操作 | 预期结果 |
|---|---|---|
| 1 | 首页痛点卡「排班冲突 + 劳工合规」或说「小陈请假了谁来顶」 | 候选人对比表（证书 / 工时 / 合规结论）→ 批准换班 → 通知两人 |
| 2 | 痛点卡「进货与库存浪费」或说「明天珍珠备多少」 | 珍珠 +8kg / 杯盖 +500 / 草莓不补，带周末 + 低温因子 → 生成采购单 |
| 3 | 痛点卡「每日收银对账」或说「今天收的钱对得上吗」 | 应收 C$3,240.50 → 实到 C$3,114.43 → 差额 C$42 归因到小票 #1042 录错，一键校正 |
| 4 | 痛点卡「工资与税务合规」或说「这个月要交多少税」 | CPP / EI / 所得税明细，12月15日 CRA 倒计时，设置提醒 |
| 5 | 痛点卡「经营数据看不懂」或说「这周我赚了多少」 | 一句话结论 + 营收/净利/净利率 + 茶叶成本异常预警 |

### C. 进货四步闭环

1. 底部 Tab 进「进货」，或说「走一遍今天的进货流程」。
2. 点「开始清点」→ 依次点亮 **清点 → 订货 → 收货 → 付款**。
3. 每步都有对应结果：临期 FIFO / 采购单 / OCR 送货单差异 / 应付账款与早付折扣。
4. 第 4 步可「安排 EFT 付款」，先弹二次确认，确认后应付状态更新。

### D. 多店

- 首页顶部下拉切换「全部门店 / 市中心店 / 西茂店 / 南门店」，各页数据联动。
- 「我的店」页看跨店对比：南门店损耗率 6.8% 被 AI 点名；集中采购省 C$48；跨店人员调配建议。
- 说「三家店昨天怎么样」直达跨店对比结果。

### E. 员工版与角色切换

1. 「我的」页把角色切到 **员工**，自动进入员工版（班次 / 任务 / 沟通 / 工资单）。
2. 「打卡 / 换班」：打卡（含防代打提示）→ 提交换班申请 → 二次确认 → 审批时间线。
3. 回到老板 / 店长角色后，排班页会显示周六「已顶班」（若已批准）或「待顶班」。
4. 店长视角只看市中心店并保留审批权；老板视角看全部门店。

---

## 页面与能力

**老板端（8 页）**

| 页面 | 路由 | 核心内容 |
|---|---|---|
| 首页 Today | `/` | 门店切换、跨店关键指标、主动提醒、5 大痛点演示卡、一键演示、操作时间线 |
| 排班 Schedule | `/schedule` | 周日历、冲突高亮、换班入口、阿省合规提示 |
| 进货 Procurement | `/procurement` | 四步 Stepper、库存预警、采购单、OCR 收货、应付与 EFT |
| 收银 Reconciliation | `/cash` | 平台到账、应收 vs 实到、逐笔差额解释、日结 |
| 经营 Insights | `/insights` | 营收趋势、成本结构、异常预警、分店对比 |
| 税务 Tax & Payroll | `/tax` | 工时与代扣、CRA 倒计时、GST/HST、T4 草稿 |
| 门店 Stores | `/stores` | 三店列表与对比、集中采购、跨店调配、店长日报 |
| 我的 Profile | `/profile` | 老板 / 店长 / 员工切换、订阅、通知、演示工具 |

**员工端（5 页）**：我的班次 `/staff/shifts`、打卡换班 `/staff/clock`、今日任务 `/staff/tasks`、团队沟通 `/staff/chat`、工资单 `/staff/payroll`。

---

## 技术栈

- **Vite + React 18 + TypeScript**
- **Tailwind CSS** + `src/styles/tokens.css` 设计 token
- **lucide-react** 图标（内联 SVG，离线可用）
- **react-router-dom** 路由
- **Zustand** 状态管理（`persist` 持久化角色、门店、操作时间线、审批/付款/任务状态到 localStorage）
- **Web Speech API**（`SpeechRecognition`）真实语音输入，失败回退快捷指令
- **本地 mock 数据**，无后端、无外部 API Key

```
src/
  ai/            engine.ts（入口 + LLM 预留）、flows.ts（12 条脚本化流程）、prompts.ts（意图路由）
  components/    PhoneShell、TabBar、MicPanel、ConfirmSheet、ResultCards、AiParts、Stepper、ui
  data/          mock.ts（3 店 / 19 名员工 / 15 个 SKU / 班表 / 应付 / 对账 / 周报 / 税务 / 群聊 / 任务）
  screens/       today / schedule / procurement / cash / insights / tax / stores / profile / staff
  store/         useAppStore.ts
  styles/        tokens.css
  types.ts       数据模型 + ResultCard 协议
```

### AI 抽象层与接真实 LLM

`src/ai/engine.ts` 暴露唯一的 `runFlow(command, storeId, onThinking)`：

1. 当前：`matchFlow()` 用关键词把中文指令路由到 12 条脚本化 flow，`buildFlow()` 返回结构化 `FlowResult`（人话结论 + 卡片 + 可执行动作）。
2. 接 LLM 时：把意图匹配替换为 function-calling，让模型选择 flow / 填参数；`FlowResult` 卡片协议与 UI 完全不变。
3. 涉及付款、群发、改班表的动作统一走 `FlowAction.kind === 'confirm'` → 预览 → 确认后才执行。

没有引入任何 API Key，也不在构建时访问网络。

---

## Mock 数据与边界

- 背景：埃德蒙顿（Alberta），金额全部 CAD（`C$1,240.50`），日期中文习惯。
- 门店：市中心店 / 西茂店 / 南门店；员工含食品处理证、可用时间、周工时；SKU 含安全库存、单价、临期日。
- 供应商：Sysco Edmonton、茶农茶业、鲜果直供、佳美包材；含 Net-30 到期日与早付折扣。
- 税务：CPP 5.95% / EI 1.66% / 所得税预估，CRA 月度汇缴 12月15日、GST/HST 季度 1月31日——均为**演示估算**。
- 第一版不接真实 POS / 外卖平台 / CRA / OCR / 支付；OCR 收货为模拟比对。
- 不做登录注册，用角色切换模拟身份；订阅显示 Pro C$79/店/月，不发起真实扣款。
- 语音识别依赖浏览器能力，Chrome / Edge 体验最佳；不可用时快捷指令等价。

---

## 验收对照

| 验收项 | 状态 |
|---|---|
| `npm install && npm run dev` 一条命令运行，无 API Key | ✅ |
| 390×844 手机视觉；桌面居中手机壳 | ✅ |
| 5 大痛点：语音/芯片 → 思考态 → 结果卡 → 下一步动作 | ✅ |
| 麦克风面板、6 条快捷指令、一键演示 | ✅ |
| 进货四步 Stepper 逐步点亮并出结果 | ✅ |
| 多店切换联动 + 「全部门店」跨店对比 | ✅ |
| 员工版角色切换；换班申请 → 审批 → 通知 | ✅ |
| 语气：人话、具体数字、敢指出问题 | ✅ |
| 按钮有反馈、无死链；CAD 金额；中文文案 | ✅ |
| README 启动方式 / 演示脚本 / mock 边界 | ✅ |

---

## 已知限制

- 语音识别在 Firefox / Safari 上行为不一致，演示请用 Chrome 或直接点快捷指令。
- 刷新后保留演示状态（localStorage）；「我的 → 重置演示数据」可恢复初始状态。
- 所有 AI 结论由脚本根据 mock 数据生成，不构成真实财务、税务或劳工法建议。

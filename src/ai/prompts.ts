export type FlowId =
  | 'schedule-weekend'
  | 'schedule-replace'
  | 'procurement-forecast'
  | 'procurement-flow'
  | 'cash-reconcile'
  | 'insights-week'
  | 'tax-month'
  | 'stores-compare'
  | 'payables'
  | 'staff-tasks'
  | 'chat-summary'
  | 'help';

interface IntentRule {
  id: FlowId;
  test: RegExp;
}

/**
 * 关键词意图匹配。真实产品这里会替换成 LLM function-calling；
 * 当前用规则保证离线、可复现的演示效果。
 */
const RULES: IntentRule[] = [
  { id: 'schedule-replace', test: /请假|顶班|谁来顶|换班|病假|替班/ },
  { id: 'procurement-flow', test: /走一遍|进货流程|四步|清点|收货|备货流程/ },
  { id: 'schedule-weekend', test: /排班|排.*班|周末的班|班表/ },
  { id: 'payables', test: /付.*供应商|应付|要付多少|付款|账单/ },
  { id: 'cash-reconcile', test: /对账|收的钱|到账|差额|POS|钱对得上|钱对吗/ },
  { id: 'tax-month', test: /税|CRA|代扣|工资|CPP|EI|GST|HST|T4/ },
  { id: 'stores-compare', test: /三家店|几家店|多店|门店.*怎么样|跨店|对比/ },
  { id: 'insights-week', test: /赚|利润|亏|成本|毛利|复盘|营收|钱少/ },
  { id: 'chat-summary', test: /群|消息|未读|沟通|待办/ },
  { id: 'staff-tasks', test: /员工.*任务|任务派发|今天.*做什么|备料任务/ },
  { id: 'procurement-forecast', test: /珍珠|备多少|库存|订货|进货|补货|杯盖|鲜奶/ },
];

export function matchFlow(command: string): FlowId {
  const text = command.trim();
  if (!text) return 'help';
  for (const rule of RULES) {
    if (rule.test.test(text)) return rule.id;
  }
  return 'help';
}

export const EXAMPLE_COMMANDS = [
  '帮我排下这周末的班',
  '小陈请假了谁来顶',
  '明天珍珠备多少',
  '今天收的钱对得上吗',
  '这个月要交多少税',
  '这周我赚了多少',
  '三家店昨天怎么样',
  '要付供应商多少',
];

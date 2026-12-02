import { sleep } from '../lib/format';
import type { FlowResult } from '../types';
import { buildFlow } from './flows';
import { matchFlow } from './prompts';

/**
 * AI 抽象层入口。
 *
 * 当前实现：关键词路由 + 脚本化流程，保证离线、可复现的演示效果。
 * 后续接真实 LLM 时，只需把 `matchFlow` 换成 function-calling，
 * 让模型选择 flow 并填充参数，`FlowResult` 的卡片协议保持不变。
 */
export async function runFlow(
  command: string,
  storeId: string,
  onThinking?: (text: string, index: number) => void,
): Promise<FlowResult> {
  const flowId = matchFlow(command);
  const result = buildFlow(flowId, command, storeId);

  for (let i = 0; i < result.thinking.length; i += 1) {
    onThinking?.(result.thinking[i], i);
    await sleep(360);
  }

  return result;
}

export { matchFlow } from './prompts';
export type { FlowId } from './prompts';

import "server-only";
import { serverEnv } from "@/lib/env";

/**
 * 工具执行超时包装（Phase F）。
 *
 * - `MCP_TOOL_TIMEOUT_MS`（默认 15000）；
 * - `Promise.race` 语义：超时后**放弃等待**并返回 TOOL_TIMEOUT——
 *   底层查询**不会**被取消（现有 service 层不支持 AbortSignal，PRD §17
 *   "当前 Service 能支持时"不成立），它可能仍跑完；这一限制写进
 *   data-dictionary 与 deployment，不假装取消了底层查询；
 * - 单测用 fake 慢 promise 打本函数（不为此改任何工具）。
 */

export const MCP_TOOL_TIMEOUT_MS = serverEnv.MCP_TOOL_TIMEOUT_MS;

/** 永不 resolve 的占位 promise（AbortController 不可用时）。 */
function never(timeoutMs: number): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error(`__mcp_timeout_${timeoutMs}`));
    }, timeoutMs);
  });
}

/**
 * 带超时执行。超时抛 `McpTimeoutError`（注册层映射 TOOL_TIMEOUT +
 * error 审计，durationMs 记**配置的超时值**而非实际竞态耗时）。
 */
export async function withMcpTimeout<T>(
  work: () => Promise<T>,
  timeoutMs: number = MCP_TOOL_TIMEOUT_MS,
): Promise<T> {
  try {
    return await Promise.race([work(), never(timeoutMs)]);
  } catch (error) {
    if (error instanceof Error && error.message === `__mcp_timeout_${timeoutMs}`) {
      throw new McpTimeoutError(timeoutMs);
    }
    throw error;
  }
}

export class McpTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`工具执行超时（上限 ${timeoutMs} ms；底层查询不会被取消）`);
    this.name = "McpTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

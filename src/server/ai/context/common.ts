import "server-only";
import { createHash } from "node:crypto";
import { maskObject } from "@/server/ai/masking";

/**
 * 上下文构建的公共收尾（Phase 4 §2.1）。
 *
 * 顺序固定：先组装原始对象 → 逐字符串脱敏 → 以脱敏后的对象 JSON 计算 hash。
 * 预览与生成走同一函数，hash 才能代表「实际发送的内容」。
 */

export type BuiltContext = {
  /** 已脱敏、将原样 JSON.stringify 发送的对象。 */
  payload: unknown;
  maskedCount: number;
  contextHash: string;
  excluded: readonly string[];
  /** capture-classify 用：本次候选项目 id，用于校验模型返回的项目是否存在。 */
  candidateProjectIds: readonly string[];
  /** risk-prompts 用：输入事实 id（带 `kind:` 前缀），用于校验 factRefs 子集。 */
  factIds: readonly string[];
};

export function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
}

export function finalizeContext(
  rawPayload: unknown,
  excluded: readonly string[],
  extras: {
    candidateProjectIds?: readonly string[];
    factIds?: readonly string[];
  } = {},
): BuiltContext {
  const masked = maskObject(rawPayload);
  return {
    payload: masked.value,
    maskedCount: masked.maskedCount,
    contextHash: hashPayload(masked.value),
    excluded,
    candidateProjectIds: extras.candidateProjectIds ?? [],
    factIds: extras.factIds ?? [],
  };
}

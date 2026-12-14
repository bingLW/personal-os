import "server-only";
import { serverEnv } from "@/lib/env";

/**
 * MCP 每 Token 限流（Phase F）。
 *
 * - 滑动窗口计数器，key = **tokenId**（不是 token 明文）；
 * - 两档：全量档（MCP_RATE_LIMIT_PER_MINUTE，默认 60；工具调用 +
 *   resources/prompts 读取都计入）与重型档
 *   （MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE，默认 20；重型工具 =
 *   get_cross_domain_analytics / get_personal_timeline）；
 * - 超限 → RATE_LIMITED + Retry-After（窗口剩余秒数）+ denied 审计（调用方落）；
 * - **模块级 Map 是数据缓存不是身份状态**：只有 tokenId 与时间戳，无 scope
 *   无 principal（与 Phase C 的身份隔离铁律不冲突）；
 * - 过期窗口条目惰性清理（读写时顺手扫，无后台定时器）。
 *
 * **单实例局限**（deployment.md 同文声明）：多实例部署时此限流是
 * 每实例独立口径，不是全局——PRD §11 允许单实例自托管先用进程内实现。
 */

/** 重型工具清单（与 rate-limit 档位绑定；Phase D 工具名）。 */
export const HEAVY_TOOLS: ReadonlySet<string> = new Set([
  "get_cross_domain_analytics",
  "get_personal_timeline",
]);

const WINDOW_MS = 60_000;
/** 惰性清理上限：防止一次读写扫过大。 */
const LAZY_CLEAN_LIMIT = 256;

type Bucket = {
  /** 环形时间戳（ms）。 */
  timestamps: number[];
  /** 清理水位：超过 LAZY_CLEAN_LIMIT 次操作后全表扫一次。 */
  ops: number;
};

const buckets = new Map<string, Bucket>();

function recordCount(bucket: Bucket, now: number): number {
  // 移出窗口外的旧时间戳（惰性）
  while (bucket.timestamps[0] !== undefined && bucket.timestamps[0] <= now - WINDOW_MS) {
    bucket.timestamps.shift();
  }
  return bucket.timestamps.length;
}

/** 全表惰性清理：删除"最后一个时间戳也已出窗"的 bucket。 */
function lazySweep(now: number): void {
  if (buckets.size <= LAZY_CLEAN_LIMIT) {
    return;
  }
  for (const [key, bucket] of buckets) {
    const last = bucket.timestamps[bucket.timestamps.length - 1];
    if (last === undefined || last <= now - WINDOW_MS) {
      buckets.delete(key);
    }
  }
}

export type RateLimitDecision = {
  allowed: boolean;
  /** 窗口剩余毫秒（超限时用于 Retry-After 秒数；放行时为 0）。 */
  retryAfterMs: number;
};

/**
 * 计数并判定。`heavy = true` 时按重型档判定（同时仍计入全量档——
 * 重型调用占两个桶，与"重型工具默认 20 次/分钟且计入总量"语义一致）。
 */
export function checkRateLimit(
  tokenId: string,
  heavy: boolean,
  now: number = Date.now(),
  limits: { perMinute: number; heavyPerMinute: number } = {
    perMinute: serverEnv.MCP_RATE_LIMIT_PER_MINUTE,
    heavyPerMinute: serverEnv.MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE,
  },
): RateLimitDecision {
  lazySweep(now);

  const generalBucket = getBucket(`${tokenId}:all`);
  const generalCount = recordCount(generalBucket, now);
  if (generalCount >= limits.perMinute) {
    const oldest = generalBucket.timestamps[0] ?? now;
    return { allowed: false, retryAfterMs: Math.max(1, oldest + WINDOW_MS - now) };
  }

  if (heavy) {
    const heavyBucket = getBucket(`${tokenId}:heavy`);
    const heavyCount = recordCount(heavyBucket, now);
    if (heavyCount >= limits.heavyPerMinute) {
      const oldest = heavyBucket.timestamps[0] ?? now;
      return { allowed: false, retryAfterMs: Math.max(1, oldest + WINDOW_MS - now) };
    }
    heavyBucket.timestamps.push(now);
    heavyBucket.ops += 1;
  }

  generalBucket.timestamps.push(now);
  generalBucket.ops += 1;
  return { allowed: true, retryAfterMs: 0 };
}

function getBucket(key: string): Bucket {
  let bucket = buckets.get(key);
  if (bucket === undefined) {
    bucket = { timestamps: [], ops: 0 };
    buckets.set(key, bucket);
  }
  return bucket;
}

/** 测试辅助：清空所有桶（只被测试 import，生产路径不调用）。 */
export function resetRateLimitsForTest(): void {
  buckets.clear();
}

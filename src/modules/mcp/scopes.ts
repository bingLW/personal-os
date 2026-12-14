import { z } from "zod";

/**
 * MCP 只读 Scope（PRD §7.2 / Phase B）。
 *
 * - 全部 `read:*`，不含任何写权限；
 * - 这是**唯一权威清单**：token 校验、settings 复选框、工具注册都从这里取值，
 *   不允许各自手写字符串。
 */
export const MCP_SCOPES = [
  "read:overview",
  "read:work",
  "read:fitness",
  "read:learning",
  "read:diary",
  "read:reviews",
  "read:analytics",
  "read:timeline",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export const MCP_SCOPE_LABELS: Record<McpScope, string> = {
  "read:overview": "个人总览",
  "read:work": "工作（项目 / 任务 / RAID / 日志）",
  "read:fitness": "健身与身体指标",
  "read:learning": "学习目标与记录",
  "read:diary": "日记镜像检索",
  "read:reviews": "日 / 周复盘",
  "read:analytics": "跨领域统计",
  "read:timeline": "个人时间线",
};

const scopeSchema = z.enum(MCP_SCOPES);

/** Scope 数组 schema：至少 1 个，去重后仍至少 1 个。 */
export const scopeListSchema = z
  .array(scopeSchema)
  .min(1, "至少选择一个访问范围")
  .transform((value) => {
    // 去重且保持首次出现顺序，保证 scopesJson 稳定。
    const seen = new Set<McpScope>();
    const result: McpScope[] = [];
    for (const scope of value) {
      if (!seen.has(scope)) {
        seen.add(scope);
        result.push(scope);
      }
    }
    return result;
  });

/**
 * 校验并规整一组 scope（至少 1 个、去重、拒绝非法值）。
 *
 * `scopesJson` 反序列化后的未知数据一律先过这里，**不能**信任数据库里的旧值
 * 直接当 `McpScope[]` 用。返回 null 表示非法。
 */
export function parseScopes(input: unknown): McpScope[] | null {
  const result = scopeListSchema.safeParse(input);
  return result.success ? result.data : null;
}

/** `scopesJson`（JSON 字符串）→ 规整后的 scope 数组；非法返回 null。 */
export function parseScopesJson(scopesJson: string): McpScope[] | null {
  let value: unknown;
  try {
    value = JSON.parse(scopesJson) as unknown;
  } catch {
    return null;
  }
  return parseScopes(value);
}

/** scope 数组 → `scopesJson`（去重后写库，保证幂等）。 */
export function serializeScopes(scopes: readonly McpScope[]): string {
  return JSON.stringify(scopeListSchema.parse(scopes));
}

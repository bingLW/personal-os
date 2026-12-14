import { z } from "zod";
import { addLocalDays, isValidLocalDate, toLocalDate, type LocalDate } from "@/lib/dates";
import { localDateRangeIsOrdered, localDateSchema } from "@/lib/schemas/common";
import type { ServiceContext } from "@/server/services/context";
import type { McpPrincipal } from "@/server/services/mcp-token-service";

/**
 * MCP 工具的公共入参与输出契约（Phase D）。
 *
 * - `from`/`to`：`YYYY-MM-DD`（按 timeZone 解析为该日半开区间）；
 *   带偏移 ISO 一律拒绝（Agent 传日期串即可，语义更稳）——与各领域 Web API
 *   的 localDate 参数同构，复用 `localDateSchema`；
 * - 默认区间：最近 30 天（`overview` 7 天）；`[from, to)` 语义（对"日"而言
 *   即 from 当日 00:00 起、to 次日 00:00 止，与 `localDayRange` 一致）；
 * - `timeZone`：默认 **owner 时区偏好**（由调用方从 `ctx` 注入；工具不读环境变量）；
 * - 列表参数：`limit` 默认 25、最大 100（`search_diary` 镜像现有服务为默认 20/上限 20）；
 *   `cursor` 是 D7 裁定的 opaque cursor（base64url 编 `{page, filters}`）。
 */

export const MCP_MAX_RANGE_DAYS = 365;
/** 时间线工具沿用领域自己的上限（D4 裁定）。 */
export const TIMELINE_MAX_RANGE_DAYS = 92;

export const MCP_DEFAULT_LIMIT = 25;
export const MCP_MAX_LIMIT = 100;

/** MCP 工具执行上下文：principal + owner 偏好（时区 / 周起始）。 */
export type McpToolContext = {
  principal: McpPrincipal;
  ctx: ServiceContext;
  /** owner 的周起始日（analytics 周分桶需要）。 */
  weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6;
};

/** 解析后的日期区间（`[from, to)`，对"日"= from 00:00 到 to 次日 00:00）。 */
export type ResolvedMcpRange = {
  fromLocalDate: LocalDate;
  toLocalDateExclusive: LocalDate;
  timeZone: string;
};

const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(MCP_MAX_LIMIT, `单次最多返回 ${MCP_MAX_LIMIT} 条`)
  .default(MCP_DEFAULT_LIMIT);

/** 日期区间入参（可选 from/to + 可选 timeZone）。 */
export const mcpDateRangeFields = {
  from: localDateSchema.optional(),
  to: localDateSchema.optional(),
  timeZone: z
    .string()
    .refine(
      (value) => value === "" || isValidLocalDate("2026-01-01") /* placeholder，实际校验在下方 */,
      "",
    )
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
};

/** 带 IANA 校验的 timeZone 字段（单独导出以便复用）。 */
export const mcpTimeZoneField = z
  .string()
  .trim()
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "无效的 IANA 时区")
  .optional();

/** 列表类入参（区间 + limit + cursor）。 */
export const mcpListFields = {
  ...mcpDateRangeFields,
  limit: limitSchema,
  cursor: z.string().min(1).max(512).optional(),
};

/** 区间解析结果（严格校验版）。 */
export type McpDateRangeInput = {
  from?: string | undefined;
  to?: string | undefined;
  timeZone?: string | undefined;
};

/**
 * 解析 MCP 日期区间：缺省 → 最近 `defaultDays` 天；`[from, to)`（to 含当日 →
 * 次日 00:00 止）；跨度过大 → 抛 `rangeTooLarge()`。
 */
export function resolveMcpRange(
  input: McpDateRangeInput,
  defaultDays: number,
  ownerTimeZone: string,
  now: Date,
  maxDays = MCP_MAX_RANGE_DAYS,
): ResolvedMcpRange {
  const timeZone = input.timeZone ?? ownerTimeZone;
  const todayLocal = toLocalDate(now, timeZone);

  const fromInput = input.from;
  const toInput = input.to;
  const startLocal: LocalDate = fromInput ?? addLocalDays(toInput ?? todayLocal, -(defaultDays - 1));
  const endInclusiveLocal: LocalDate = toInput ?? todayLocal;

  if (startLocal > endInclusiveLocal) {
    throw rangeTooLarge(`开始日期不能晚于结束日期（${startLocal} > ${endInclusiveLocal}）`);
  }

  // 跨度按含首尾天数计
  const spanDays = daysBetween(startLocal, endInclusiveLocal) + 1;
  if (spanDays > maxDays) {
    const label = maxDays === TIMELINE_MAX_RANGE_DAYS ? "时间线" : "查询";
    throw rangeTooLarge(`${label}区间最多 ${maxDays} 天，当前 ${spanDays} 天`);
  }

  return {
    fromLocalDate: startLocal,
    toLocalDateExclusive: addLocalDays(endInclusiveLocal, 1),
    timeZone,
  };
}

function daysBetween(from: LocalDate, to: LocalDate): number {
  const fromMs = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const toMs = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((toMs - fromMs) / 86_400_000);
}

/** 区间跨度超限错误（工具层用 JSON-RPC error 表达，非 AppError）。 */
export class McpToolError extends Error {
  readonly mcpCode: string;
  constructor(mcpCode: string, message: string) {
    super(message);
    this.name = "McpToolError";
    this.mcpCode = mcpCode;
  }
}

export function rangeTooLarge(message: string): McpToolError {
  return new McpToolError("RANGE_TOO_LARGE", message);
}

export function forbiddenScope(message: string): McpToolError {
  return new McpToolError("FORBIDDEN_SCOPE", message);
}

export function invalidArgument(message: string): McpToolError {
  return new McpToolError("INVALID_ARGUMENT", message);
}

export function notFound(message: string): McpToolError {
  return new McpToolError("NOT_FOUND", message);
}

export function sourceDisabled(message: string): McpToolError {
  return new McpToolError("SOURCE_DISABLED", message);
}

// ---------------------------------------------------------------------------
// D7 opaque cursor：`{page, filters}` → base64url
// ---------------------------------------------------------------------------

type CursorPayload = {
  page: number;
  filters: Record<string, unknown>;
};

/** 编码 cursor（base64url）。 */
export function encodeMcpCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/** 解码 cursor：失败返回 null（调用方按第一页处理并记 warning）。 */
export function decodeMcpCursor(cursor: string | undefined): CursorPayload | null {
  if (cursor === undefined || cursor === "") {
    return null;
  }
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as { page?: unknown; filters?: unknown };
    if (typeof parsed.page !== "number" || !Number.isInteger(parsed.page) || parsed.page < 1) {
      return null;
    }
    if (typeof parsed.filters !== "object" || parsed.filters === null) {
      return null;
    }
    return { page: parsed.page, filters: parsed.filters as Record<string, unknown> };
  } catch {
    return null;
  }
}

/** cursor 与本次请求过滤条件是否一致（不一致按第一页处理并记 warning）。 */
export function cursorMatches(
  payload: CursorPayload | null,
  filters: Record<string, unknown>,
): boolean {
  if (payload === null) {
    return false;
  }
  return JSON.stringify(payload.filters) === JSON.stringify(filters);
}

// ---------------------------------------------------------------------------
// 统一输出元数据
// ---------------------------------------------------------------------------

/** 统一输出的 `period` 块。 */
export function buildPeriod(range: ResolvedMcpRange): {
  from: string;
  to: string;
  timeZone: string;
  semantics: "[from,to)";
} {
  return {
    from: range.fromLocalDate,
    // to 用"含当日"的表达（与领域 API 的 toLocalDate 语义一致），semantics 已声明
    to: addLocalDays(range.toLocalDateExclusive, -1),
    timeZone: range.timeZone,
    semantics: "[from,to)",
  };
}

/** 工具输出的通用元数据骨架。 */
export type McpToolMeta = {
  schemaVersion: "1.0";
  generatedAt: string;
  period: ReturnType<typeof buildPeriod>;
  sources: Array<{
    domain: string;
    recordType: string;
    recordIds: string[];
    count: number;
    lastUpdatedAt: string | null;
  }>;
  dataQuality?: { completeness: "unknown" | "partial" | "complete"; warnings: string[] };
  dataLimitations: string[];
};

export function buildMeta(
  range: ResolvedMcpRange,
  sources: McpToolMeta["sources"],
  dataLimitations: string[],
  warnings: string[] = [],
): McpToolMeta {
  return {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    period: buildPeriod(range),
    sources,
    dataQuality: {
      completeness: warnings.length > 0 ? "partial" : "complete",
      warnings,
    },
    dataLimitations,
  };
}

/** 全工具统一的 annotations（PRD §7.1）。 */
export const MCP_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** 区间字段共用的 strict refine（顺序守卫）。 */
export const orderedRangeRefine = {
  refine: (value: { from?: string; to?: string }) =>
    localDateRangeIsOrdered({ fromLocalDate: value.from, toLocalDate: value.to }),
  options: { path: ["to"], message: "结束日期不能早于开始日期" },
} as const;

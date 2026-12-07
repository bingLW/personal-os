/**
 * 全项目唯一的错误码清单。
 *
 * 规则（phase0-design.md §11.1）：
 * - 服务层只抛 `AppError`，不抛裸 `Error`；
 * - HTTP 状态码一律由 `ERROR_STATUS` 映射，禁止各写各的。
 */
export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "SETUP_CLOSED",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "AI_UNAVAILABLE",
  "AI_OUTPUT_INVALID",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** 错误码 → HTTP 状态码的唯一映射表。 */
export const ERROR_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SETUP_CLOSED: 409,
  RATE_LIMITED: 429,
  /** 依赖项（数据库等）不可用。用于 `/api/health` 探活失败，见 T09。 */
  SERVICE_UNAVAILABLE: 503,
  /** AI 未启用 / 未配置 / 超时 / 上游鉴权或网络失败（Phase 4）。 */
  AI_UNAVAILABLE: 503,
  /** AI 返回为空、非 JSON 或不符合结构化 schema（Phase 4）。 */
  AI_OUTPUT_INVALID: 502,
  INTERNAL: 500,
};

/** 运行期判断一个字符串是否为合法错误码（用于日志/DTO 边界）。 */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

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
  "DIARY_DISABLED",
  "MEMOS_UNCONFIGURED",
  "MEMOS_UNAVAILABLE",
  "MEMOS_UNAUTHORIZED",
  "MEMOS_API_VERSION_UNSUPPORTED",
  "WEBHOOK_SIGNATURE_INVALID",
  "WEBHOOK_TIMESTAMP_EXPIRED",
  "WEBHOOK_REPLAYED",
  "SYNC_ALREADY_RUNNING",
  "SYNC_INCOMPLETE",
  "DIARY_AI_DISABLED",
  "AI_CONTEXT_TOO_LARGE",
  "CONTEXT_CHANGED",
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
  /** 日记同步未启用（Phase 5）。 */
  DIARY_DISABLED: 503,
  /** Memos URL 或 PAT 缺失（Phase 5）。 */
  MEMOS_UNCONFIGURED: 503,
  /** Memos 网络不可达或上游 5xx（Phase 5）。 */
  MEMOS_UNAVAILABLE: 502,
  /** PAT 无效或已撤销（Phase 5）。 */
  MEMOS_UNAUTHORIZED: 502,
  /** API 路径/版本不匹配（Phase 5）。 */
  MEMOS_API_VERSION_UNSUPPORTED: 502,
  /** Webhook HMAC 验签失败（Phase 5）。 */
  WEBHOOK_SIGNATURE_INVALID: 401,
  /** Webhook 时间戳超出容许窗口（Phase 5）。 */
  WEBHOOK_TIMESTAMP_EXPIRED: 400,
  /** 已处理的 webhook-id，幂等忽略；接口本身返回 2xx（Phase 5）。 */
  WEBHOOK_REPLAYED: 200,
  /** 同步锁已占用（Phase 5）。 */
  SYNC_ALREADY_RUNNING: 409,
  /** 全量扫描不完整，未执行缺失对账（Phase 5）。 */
  SYNC_INCOMPLETE: 502,
  /** 日记 AI 未单独授权（Phase 5）。 */
  DIARY_AI_DISABLED: 503,
  /** 超出上下文限制且无法安全裁剪（Phase 5）。 */
  AI_CONTEXT_TOO_LARGE: 413,
  /** 预览后上下文哈希变化（Phase 5）。 */
  CONTEXT_CHANGED: 409,
  INTERNAL: 500,
};

/** 运行期判断一个字符串是否为合法错误码（用于日志/DTO 边界）。 */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

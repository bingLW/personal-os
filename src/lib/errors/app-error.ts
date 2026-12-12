import { ERROR_STATUS, type ErrorCode } from "./error-codes";

/**
 * 应用级错误。全项目唯一的"业务失败"表达方式。
 *
 * - `code` 决定 HTTP 状态码（见 `ERROR_STATUS`）
 * - `details` 会原样进入响应体，**不得**包含密码、token、堆栈等敏感信息
 * - `cause` 只用于服务端日志，永不返回给客户端
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }

  /** `RATE_LIMITED` 场景下的重试等待秒数；其它错误返回 null。 */
  get retryAfterSeconds(): number | null {
    const details = this.details;
    if (typeof details !== "object" || details === null) {
      return null;
    }
    const value = (details as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  static validation(message = "输入不合法", details?: unknown): AppError {
    return new AppError("VALIDATION_FAILED", message, details);
  }

  static unauthenticated(message = "未登录或会话已失效"): AppError {
    return new AppError("UNAUTHENTICATED", message);
  }

  static forbidden(message = "请求来源不被允许"): AppError {
    return new AppError("FORBIDDEN", message);
  }

  static notFound(message = "资源不存在"): AppError {
    return new AppError("NOT_FOUND", message);
  }

  static conflict(message: string, details?: unknown): AppError {
    return new AppError("CONFLICT", message, details);
  }

  /** "系统已完成初始化，setup 入口已关闭" */
  static setupClosed(): AppError {
    return new AppError("SETUP_CLOSED", "系统已完成初始化，setup 入口已关闭");
  }

  static rateLimited(retryAfterSeconds: number): AppError {
    const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
    return new AppError("RATE_LIMITED", "尝试过于频繁，请稍后再试", {
      retryAfterSeconds: seconds,
    });
  }

  /**
   * 依赖项不可用（如数据库连不上）。
   *
   * **注意**：`message` 会原样返回给客户端，因此只能写"数据库不可用"这类
   * 无内部细节的文案；SQL、连接串、堆栈一律放 `cause`（只进服务端日志）。
   */
  static serviceUnavailable(message = "服务暂时不可用", cause?: unknown): AppError {
    return new AppError("SERVICE_UNAVAILABLE", message, undefined, cause);
  }

  static internal(message = "服务器内部错误", cause?: unknown): AppError {
    return new AppError("INTERNAL", message, undefined, cause);
  }

  /** AI 未启用 / 未配置 / 超时 / 上游失败。`details` 只放可公开的状态，不含 Key。 */
  static aiUnavailable(message = "AI 服务暂时不可用", details?: unknown, cause?: unknown): AppError {
    return new AppError("AI_UNAVAILABLE", message, details, cause);
  }

  /** AI 返回为空、非 JSON 或结构与 schema 不符。 */
  static aiOutputInvalid(message = "AI 返回内容无法解析，请重试", cause?: unknown): AppError {
    return new AppError("AI_OUTPUT_INVALID", message, undefined, cause);
  }

  /** 上下文超过预算且无法安全裁剪（Phase 5 日记分析）。 */
  static aiContextTooLarge(message = "所选区间数据过多，请缩短区间或减少纳入来源"): AppError {
    return new AppError("AI_CONTEXT_TOO_LARGE", message);
  }

  /** 预览后数据已变化（Phase 5 日记分析 hash 不一致）。 */
  static contextChanged(message = "上下文已变化，请重新预览后再生成"): AppError {
    return new AppError("CONTEXT_CHANGED", message);
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

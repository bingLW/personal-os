import type { ErrorCode } from "@/lib/errors/error-codes";

/**
 * 把 API 错误码映射成用户可读的中文文案。
 *
 * 约定：**只按 `code` 映射**，绝不把 `details` 原样吐给用户
 * （details 里可能含内部信息）。字段级文案由 `api/client.ts` 单独提取
 * zod 的 `fieldErrors` 交给表单逐字段展示，不经过本映射。
 *
 * 用 `Record<ErrorCode, string>` 而不是 `Record<string, string>`：
 * 以后新增错误码时编译期就会要求补文案，不会漏（Phase 1 不新增错误码）。
 */
const ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_FAILED: "填写的内容不符合要求，请检查后重试",
  UNAUTHENTICATED: "登录状态已失效，请重新登录",
  FORBIDDEN: "请求来源不被允许，请刷新页面后重试",
  NOT_FOUND: "请求的资源不存在",
  CONFLICT: "数据发生冲突，例如名称重复，请修改后重试",
  SETUP_CLOSED: "系统已完成初始化，请直接登录",
  RATE_LIMITED: "尝试过于频繁，请稍后再试",
  SERVICE_UNAVAILABLE: "服务暂时不可用，请稍后再试",
  AI_UNAVAILABLE: "AI 服务暂时不可用，请检查配置或稍后再试",
  AI_OUTPUT_INVALID: "AI 返回内容无法解析，请稍后重试",
  DIARY_DISABLED: "日记同步未启用，请先在服务端配置 Memos",
  MEMOS_UNCONFIGURED: "Memos 尚未配置完整，请检查 URL 与访问令牌",
  MEMOS_UNAVAILABLE: "暂时无法连接 Memos，请稍后再试",
  MEMOS_UNAUTHORIZED: "Memos 访问令牌无效或已被撤销",
  MEMOS_API_VERSION_UNSUPPORTED: "Memos API 版本不受支持，请检查 API 路径",
  WEBHOOK_SIGNATURE_INVALID: "Webhook 签名校验失败",
  WEBHOOK_TIMESTAMP_EXPIRED: "Webhook 时间戳已过期",
  WEBHOOK_REPLAYED: "该 Webhook 事件已处理",
  SYNC_ALREADY_RUNNING: "已有同步任务正在执行，请稍后再试",
  SYNC_INCOMPLETE: "全量扫描未完成，已保留现有镜像",
  DIARY_AI_DISABLED: "日记 AI 分析未启用",
  AI_CONTEXT_TOO_LARGE: "所选区间数据过多，请缩短区间或减少纳入来源",
  CONTEXT_CHANGED: "上下文已变化，请重新预览后再生成",
  INTERNAL: "服务器出了点问题，请稍后再试",
};

/** 客户端请求方法集合，与 `api/client.ts` 共用，避免两处各写一份。 */
export type ApiHttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * 同一错误码在不同请求方法下的语义差异。
 *
 * 典型例子：登录页 POST 的 401 是"邮箱或密码不正确"；
 * 业务 GET 的 401 是"会话过期"，绝不能让用户去改密码。
 * 这里只改文案，不引入新错误码。
 */
const METHOD_OVERRIDES: Partial<Record<ApiHttpMethod, Partial<Record<ErrorCode, string>>>> = {
  POST: { UNAUTHENTICATED: "邮箱或密码不正确" },
};

/** 未知 code / 网络异常时的兜底文案。 */
export const FALLBACK_ERROR_MESSAGE = "操作失败，请稍后再试";

export function errorMessageFromCode(code: unknown, method?: ApiHttpMethod): string {
  if (typeof code !== "string") {
    return FALLBACK_ERROR_MESSAGE;
  }
  const override = method === undefined ? undefined : METHOD_OVERRIDES[method]?.[code as ErrorCode];
  if (override !== undefined) {
    return override;
  }
  return ERROR_MESSAGES[code as ErrorCode] ?? FALLBACK_ERROR_MESSAGE;
}

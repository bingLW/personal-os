/**
 * 把 API 错误码映射成用户可读的中文文案。
 *
 * 约定：**只按 `code` 映射**，绝不把 `details` 原样吐给用户
 * （details 里可能含字段级细节、后续阶段可能含内部信息）。
 */
const ERROR_MESSAGES: Record<string, string> = {
  VALIDATION_FAILED: "填写的内容不符合要求，请检查后重试",
  UNAUTHENTICATED: "邮箱或密码不正确",
  FORBIDDEN: "请求来源不被允许，请刷新页面后重试",
  NOT_FOUND: "请求的资源不存在",
  CONFLICT: "数据发生冲突，请刷新后重试",
  SETUP_CLOSED: "系统已完成初始化，请直接登录",
  RATE_LIMITED: "尝试过于频繁，请稍后再试",
  SERVICE_UNAVAILABLE: "服务暂时不可用，请稍后再试",
  INTERNAL: "服务器出了点问题，请稍后再试",
};

/** 未知 code / 网络异常时的兜底文案。 */
export const FALLBACK_ERROR_MESSAGE = "操作失败，请稍后再试";

export function errorMessageFromCode(code: unknown): string {
  if (typeof code === "string" && code in ERROR_MESSAGES) {
    return ERROR_MESSAGES[code] ?? FALLBACK_ERROR_MESSAGE;
  }
  return FALLBACK_ERROR_MESSAGE;
}

import { errorMessageFromCode } from "@/lib/api/error-messages";

/**
 * 学习目标状态迁移的客户端请求封装（T28）。
 *
 * 为什么不直接用 `lib/api/client.ts` 的 `postJson`：
 * 状态机的拒绝理由写在服务端 `message` 里（例如「不能从「DONE」迁移到「IN_PROGRESS」」），
 * 而通用 client 只按 `code` 映射成一句笼统文案、并丢弃 `details`。
 * 验收要求「用 `details.field` 定位 + 展示服务端 `message`」，因此这里单独读这三样：
 * `message`（原样展示）、`details.field`（定位到状态区域）、`details.fieldErrors`（若存在）。
 *
 * 注意：**不自造业务文案**。服务端没给 message 时才退回错误码文案。
 */

export type GoalTransitionFailure = {
  ok: false;
  status: number;
  message: string;
  /** 服务端 `details.field`，用于把错误定位到具体控件/区域（状态迁移固定为 `status`）。 */
  field?: string;
  /** zod / 外键映射产生的字段级错误；存在时优先逐字段展示。 */
  fieldErrors?: Record<string, string[]>;
};

export type GoalTransitionResult = { ok: true } | GoalTransitionFailure;

/** 只接受「字段名 → 中文字符串数组」的 details，其它形状一律丢弃。 */
function extractFieldErrors(raw: unknown): Record<string, string[]> | undefined {
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const entries = Object.entries(raw).filter(
    (entry): entry is [string, string[]] =>
      entry[0].length > 0 &&
      Array.isArray(entry[1]) &&
      entry[1].every((item: unknown) => typeof item === "string"),
  );
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/**
 * `POST` 到状态迁移端点并解析失败原因。
 *
 * `body` 为空时不发 `content-type`，与 `lib/api/client.ts` 的约定保持一致
 * （归档端点没有请求体）。
 */
export async function requestGoalTransition(
  path: string,
  body?: unknown,
): Promise<GoalTransitionResult> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, status: 0, message: "网络异常，请检查连接后重试" };
  }

  if (response.ok) {
    return { ok: true };
  }

  let code: unknown;
  let serverMessage: string | undefined;
  let field: string | undefined;
  let fieldErrors: Record<string, string[]> | undefined;

  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) {
      const record = payload as { code?: unknown; message?: unknown; details?: unknown };
      code = record.code;
      if (typeof record.message === "string" && record.message.trim() !== "") {
        serverMessage = record.message;
      }
      if (typeof record.details === "object" && record.details !== null) {
        const details = record.details as { field?: unknown; fieldErrors?: unknown };
        if (typeof details.field === "string" && details.field !== "") {
          field = details.field;
        }
        fieldErrors = extractFieldErrors(details.fieldErrors);
      }
    }
  } catch {
    // 非 JSON 响应体：下面用错误码兜底
  }

  return {
    ok: false,
    status: response.status,
    message: serverMessage ?? errorMessageFromCode(code),
    ...(field === undefined ? {} : { field }),
    ...(fieldErrors === undefined ? {} : { fieldErrors }),
  };
}

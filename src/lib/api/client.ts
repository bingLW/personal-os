"use client";

import { errorMessageFromCode } from "./error-messages";

export type PostResult = { ok: true } | { ok: false; message: string };

/**
 * 同源 JSON POST。
 *
 * 注意：**不要**手工设置或删除 `Origin` 头——浏览器会自己带上，
 * 服务端依赖它做 CSRF 同源校验（见 `src/server/auth/origin.ts`）。
 */
export async function postJson(path: string, body: unknown): Promise<PostResult> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, message: "网络异常，请检查连接后重试" };
  }

  if (response.ok) {
    return { ok: true };
  }

  let code: unknown;
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null && "code" in payload) {
      code = (payload as { code?: unknown }).code;
    }
  } catch {
    code = undefined;
  }

  const message = errorMessageFromCode(code);
  return { ok: false, message };
}

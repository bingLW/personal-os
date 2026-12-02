"use client";

import { errorMessageFromCode } from "./error-messages";

/** 失败结果。`status` 让调用方能区分「未登录（401）」这类需要特殊处理的场景。 */
export type JsonFailure = { ok: false; status: number; message: string };
export type JsonSuccess<T> = { ok: true; data: T; meta?: PageMeta };

/** 分页元信息，与 `src/lib/pagination.ts` 的 `PageMeta` 同形。 */
export type PageMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

/** 兼容旧签名：调用方只关心成功与否。 */
export type PostResult = { ok: true } | JsonFailure;

type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

/**
 * 同源 JSON 请求。
 *
 * 注意：**不要**手工设置或删除 `Origin` 头——浏览器会自己带上，
 * 服务端依赖它做 CSRF 同源校验（见 `src/server/auth/origin.ts`）。
 *
 * GET / DELETE 不带 body 与 content-type；POST / PATCH 必带。
 */
async function requestJson<T>(
  method: HttpMethod,
  path: string,
  body?: unknown,
): Promise<JsonSuccess<T | undefined> | JsonFailure> {
  const hasBody = method === "POST" || method === "PATCH";
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(hasBody
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : {}),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, status: 0, message: "网络异常，请检查连接后重试" };
  }

  if (response.ok) {
    try {
      const payload = (await response.json()) as { data?: T; meta?: PageMeta };
      return {
        ok: true,
        data: payload.data,
        ...(payload.meta === undefined ? {} : { meta: payload.meta }),
      };
    } catch {
      // 204 / 空响应体：没有 data 是合法的
      return { ok: true, data: undefined };
    }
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

  return {
    ok: false,
    status: response.status,
    message: errorMessageFromCode(code, method),
  };
}

/** `POST` 包装：只回报成功/失败，不解析响应体（多数 POST 无需返回值）。 */
export async function postJson(path: string, body: unknown): Promise<PostResult> {
  const result = await requestJson<unknown>("POST", path, body);
  return result.ok ? { ok: true } : result;
}

/**
 * `PATCH` 包装：必须拿到 `data` 才算成功。
 *
 * 服务端约定所有成功响应都是 `{ data }` 包络，空响应体说明契约被破坏了，
 * 与其让调用方拿着 `undefined` 往下走，不如在这里明确失败。
 */
export async function patchJson<T>(
  path: string,
  body: unknown,
): Promise<JsonSuccess<T> | JsonFailure> {
  const result = await requestJson<T>("PATCH", path, body);
  if (!result.ok) {
    return result;
  }
  if (result.data === undefined) {
    return { ok: false, status: 500, message: "服务器返回了空响应，请稍后重试" };
  }
  return { ok: true, data: result.data };
}

/**
 * `GET` 包装：必须拿到 `data` 才算成功。
 *
 * 列表接口在 `meta` 里返回分页信息，调用方从 `JsonSuccess.meta` 读，
 * 不要自己根据 `data.length` 推算总数。
 */
export async function getJson<T>(path: string): Promise<JsonSuccess<T> | JsonFailure> {
  const result = await requestJson<T>("GET", path);
  if (!result.ok) {
    return result;
  }
  if (result.data === undefined) {
    return { ok: false, status: 500, message: "服务器返回了空响应，请稍后重试" };
  }
  return { ok: true, data: result.data, ...(result.meta === undefined ? {} : { meta: result.meta }) };
}

/** `DELETE` 包装：Phase 1 暂无删除端点，先补齐请求能力供后续阶段使用。 */
export async function deleteJson(path: string): Promise<PostResult> {
  const result = await requestJson<unknown>("DELETE", path);
  return result.ok ? { ok: true } : result;
}

"use client";

import type { PageMeta } from "@/lib/pagination";
import { errorMessageFromCode, type ApiHttpMethod } from "./error-messages";

/** 分页元信息直接复用服务层定义，避免两处各写一份导致字段漂移。 */
export type { PageMeta };

/** zod 校验失败的字段级错误：字段名 → 中文提示数组（由服务端 `fail()` 生成）。 */
export type FieldErrors = Record<string, string[]>;

/**
 * 失败结果。`status` 让调用方能区分「未登录（401）」这类需要特殊处理的场景。
 * `fieldErrors` 只来自服务端 zod/AppError 的 `details`，前端不自行编造校验文案。
 */
export type JsonFailure = {
  ok: false;
  status: number;
  message: string;
  fieldErrors?: FieldErrors;
};
export type JsonSuccess<T> = { ok: true; data: T; meta?: PageMeta };

/** 兼容旧签名：调用方只关心成功与否。 */
export type PostResult = { ok: true } | JsonFailure;

/**
 * 同源 JSON 请求。
 *
 * 注意：**不要**手工设置或删除 `Origin` 头——浏览器会自己带上，
 * 服务端依赖它做 CSRF 同源校验（见 `src/server/auth/origin.ts`）。
 *
 * GET / DELETE 不带 body 与 content-type；POST / PATCH / PUT 必带。
 */
async function requestJson<T>(
  method: ApiHttpMethod,
  path: string,
  body?: unknown,
): Promise<JsonSuccess<T | undefined> | JsonFailure> {
  const hasBody = method === "POST" || method === "PATCH" || method === "PUT";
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
  let fieldErrors: FieldErrors | undefined;
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) {
      if ("code" in payload) {
        code = (payload as { code?: unknown }).code;
      }
      // 只提取 zod 的 fieldErrors，details 里的其它内容一律不暴露给 UI。
      if ("details" in payload) {
        const details: unknown = (payload as { details?: unknown }).details;
        if (typeof details === "object" && details !== null && "fieldErrors" in details) {
          const raw: unknown = (details as { fieldErrors?: unknown }).fieldErrors;
          if (typeof raw === "object" && raw !== null) {
            const entries = Object.entries(raw).filter(
              (entry): entry is [string, string[]] =>
                entry[0].length > 0 &&
                Array.isArray(entry[1]) &&
                entry[1].every((item: unknown) => typeof item === "string"),
            );
            if (entries.length > 0) {
              fieldErrors = Object.fromEntries(entries);
            }
          }
        }
      }
    }
  } catch {
    code = undefined;
  }

  return {
    ok: false,
    status: response.status,
    message: errorMessageFromCode(code, method),
    ...(fieldErrors === undefined ? {} : { fieldErrors }),
  };
}

/** `POST` 包装：只回报成功/失败，不解析响应体（多数 POST 无需返回值）。 */
export async function postJson(path: string, body: unknown): Promise<PostResult> {
  const result = await requestJson<unknown>("POST", path, body);
  return result.ok ? { ok: true } : result;
}

/**
 * `POST` 包装：必须拿到 `data` 才算成功。
 *
 * 离线同步需要读回服务端记录做冲突比对，因此不能像 `postJson` 那样丢弃响应体。
 */
export async function postJsonData<T>(
  path: string,
  body: unknown,
): Promise<JsonSuccess<T> | JsonFailure> {
  const result = await requestJson<T>("POST", path, body);
  if (!result.ok) {
    return result;
  }
  if (result.data === undefined) {
    return { ok: false, status: 500, message: "服务器返回了空响应，请稍后重试" };
  }
  return { ok: true, data: result.data };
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
 * `PUT` 包装：必须拿到 `data` 才算成功。
 *
 * 与 `patchJson` 唯一的差别是 HTTP 方法。复盘接口用 `PUT` 表达"按日期整体 upsert"
 * （同一个 `localDate` / `weekStartLocalDate` 反复保存只会有一行），
 * 语义上比 `PATCH` 更准确，所以服务端就是这么定的（phase2-design.md §3.4）。
 */
export async function putJson<T>(
  path: string,
  body: unknown,
): Promise<JsonSuccess<T> | JsonFailure> {
  const result = await requestJson<T>("PUT", path, body);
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

/** `DELETE` 包装：只回报成功/失败，不解析响应体（删除类接口返回 `{ id }` 即可）。 */
export async function deleteJson(path: string): Promise<PostResult> {
  const result = await requestJson<unknown>("DELETE", path);
  return result.ok ? { ok: true } : result;
}

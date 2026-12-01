import { ZodError } from "zod";
import { AppError, isAppError } from "@/lib/errors/app-error";
import type { ErrorCode } from "@/lib/errors/error-codes";
import { logger } from "@/lib/logger";

/** 成功响应包络：`{ data, meta? }` */
export type ApiSuccess<T> = { data: T; meta?: Record<string, unknown> };

/** 失败响应包络：`{ code, message, details? }` */
export type ApiFailure = { code: ErrorCode; message: string; details?: unknown };

export type OkInit = {
  status?: number;
  meta?: Record<string, unknown>;
  headers?: HeadersInit;
};

export type FailOptions = {
  requestId?: string;
  path?: string;
};

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

function mergeHeaders(headers: HeadersInit | undefined, requestId?: string): Headers {
  const result = new Headers(headers);
  if (!result.has("content-type")) {
    result.set("content-type", JSON_CONTENT_TYPE);
  }
  if (requestId !== undefined && !result.has("x-request-id")) {
    result.set("x-request-id", requestId);
  }
  return result;
}

/** 成功响应。默认 200，可显式指定 201/204 等。 */
export function ok<T>(data: T, init: OkInit = {}): Response {
  const body: ApiSuccess<T> = init.meta === undefined ? { data } : { data, meta: init.meta };

  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: mergeHeaders(init.headers),
  });
}

/** 把 Zod 错误转成 `{ fieldErrors, formErrors }` 结构，供前端逐字段展示。 */
function zodToDetails(error: ZodError): Record<string, unknown> {
  const fieldErrors: Record<string, string[]> = {};
  const formErrors: string[] = [];

  for (const issue of error.issues) {
    const path = issue.path.map((segment) => String(segment)).join(".");
    if (path === "") {
      formErrors.push(issue.message);
      continue;
    }
    const bucket = fieldErrors[path] ?? [];
    bucket.push(issue.message);
    fieldErrors[path] = bucket;
  }

  return { fieldErrors, formErrors };
}

/**
 * 把任意 throw 归一为 `ApiFailure` 并生成响应。
 *
 * - `AppError` → 使用其 `code` / `message` / `details` / `status`
 * - `ZodError` → `VALIDATION_FAILED` + `fieldErrors`
 * - 其它 → `INTERNAL`，**生产环境响应体永不包含 stack**
 */
export function fail(error: unknown, opts: FailOptions = {}): Response {
  const { requestId, path } = opts;

  if (isAppError(error)) {
    const body: ApiFailure = { code: error.code, message: error.message };
    if (error.details !== undefined) {
      body.details = error.details;
    }

    const headers = new Headers();
    const retryAfter = error.retryAfterSeconds;
    if (retryAfter !== null) {
      headers.set("retry-after", String(retryAfter));
    }

    if (error.status >= 500) {
      logger.error("请求处理失败", error, {
        code: error.code,
        status: error.status,
        path,
        requestId,
      });
    } else {
      logger.warn("请求被拒绝", {
        code: error.code,
        status: error.status,
        path,
        requestId,
        message: error.message,
      });
    }

    return new Response(JSON.stringify(body), {
      status: error.status,
      headers: mergeHeaders(headers, requestId),
    });
  }

  if (error instanceof ZodError) {
    const body: ApiFailure = {
      code: "VALIDATION_FAILED",
      message: "输入不合法",
      details: zodToDetails(error),
    };

    logger.warn("请求参数校验失败", {
      code: body.code,
      status: 400,
      path,
      requestId,
    });

    return new Response(JSON.stringify(body), {
      status: 400,
      headers: mergeHeaders(undefined, requestId),
    });
  }

  // 未知错误：绝不把 stack / SQL / 内部细节透给客户端
  const body: ApiFailure = { code: "INTERNAL", message: "服务器内部错误" };

  logger.error("未处理异常", error, {
    code: "INTERNAL",
    status: 500,
    path,
    requestId,
  });

  return new Response(JSON.stringify(body), {
    status: 500,
    headers: mergeHeaders(undefined, requestId),
  });
}

/** 便捷构造：`throw AppError` 之外的场景（如 RSC 内）需要直接返回失败响应。 */
export function failFrom(code: ErrorCode, message: string, details?: unknown): Response {
  return fail(new AppError(code, message, details));
}

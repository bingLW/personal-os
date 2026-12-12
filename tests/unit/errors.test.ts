import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { ERROR_CODES, ERROR_STATUS, isErrorCode, type ErrorCode } from "@/lib/errors/error-codes";
import { createRouteHandler } from "@/lib/api/handler";
import { fail, ok } from "@/lib/api/response";
import { logger, redact } from "@/lib/logger";

const EXPECTED_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SETUP_CLOSED: 409,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  AI_UNAVAILABLE: 503,
  AI_OUTPUT_INVALID: 502,
  DIARY_DISABLED: 503,
  MEMOS_UNCONFIGURED: 503,
  MEMOS_UNAVAILABLE: 502,
  MEMOS_UNAUTHORIZED: 502,
  MEMOS_API_VERSION_UNSUPPORTED: 502,
  WEBHOOK_SIGNATURE_INVALID: 401,
  WEBHOOK_TIMESTAMP_EXPIRED: 400,
  WEBHOOK_REPLAYED: 200,
  SYNC_ALREADY_RUNNING: 409,
  SYNC_INCOMPLETE: 502,
  DIARY_AI_DISABLED: 503,
  AI_CONTEXT_TOO_LARGE: 413,
  CONTEXT_CHANGED: 409,
  INTERNAL: 500,
};

describe("错误码与 HTTP 状态映射", () => {
  it("每个 ErrorCode 都映射到正确的 HTTP 状态", () => {
    expect(Object.keys(ERROR_STATUS).sort()).toEqual([...ERROR_CODES].sort());
    for (const code of ERROR_CODES) {
      expect(ERROR_STATUS[code], `code=${code}`).toBe(EXPECTED_STATUS[code]);
      expect(new AppError(code, "x").status).toBe(EXPECTED_STATUS[code]);
    }
  });

  it("isErrorCode 能区分合法与非法错误码", () => {
    expect(isErrorCode("NOT_FOUND")).toBe(true);
    expect(isErrorCode("not_found")).toBe(false);
    expect(isErrorCode(undefined)).toBe(false);
  });
});

describe("AppError 工厂", () => {
  it("默认文案与 details 正确", () => {
    expect(AppError.setupClosed().code).toBe("SETUP_CLOSED");
    expect(AppError.setupClosed().status).toBe(409);
    expect(AppError.unauthenticated().status).toBe(401);
    expect(AppError.forbidden().status).toBe(403);
    expect(AppError.notFound().status).toBe(404);
    expect(AppError.validation().status).toBe(400);
    expect(AppError.internal().status).toBe(500);
    expect(AppError.conflict("冲突", { a: 1 }).details).toEqual({ a: 1 });
  });

  it("rateLimited 保留 Retry-After 秒数且向上取整", () => {
    const error = AppError.rateLimited(12.2);
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(13);
    expect(AppError.rateLimited(0.1).retryAfterSeconds).toBe(1);
  });

  it("isAppError 能识别 AppError 与普通 Error", () => {
    expect(isAppError(new AppError("INTERNAL", "x"))).toBe(true);
    expect(isAppError(new Error("x"))).toBe(false);
    expect(isAppError(null)).toBe(false);
  });

  it("serviceUnavailable 是 503，且 cause 不进响应体", async () => {
    const cause = new Error("SQLITE_CANTOPEN: unable to open database file /nonexistent/x.db");
    const error = AppError.serviceUnavailable("数据库不可用", cause);

    expect(error.code).toBe("SERVICE_UNAVAILABLE");
    expect(error.status).toBe(503);
    expect(error.details).toBeUndefined();

    const response = fail(error);
    const body = (await response.json()) as { code: string; message: string };

    expect(response.status).toBe(503);
    expect(body.code).toBe("SERVICE_UNAVAILABLE");
    expect(body.message).toBe("数据库不可用");
    // 关键：连接串/SQL 细节绝不能出现在响应体里
    expect(JSON.stringify(body)).not.toContain("SQLITE");
    expect(JSON.stringify(body)).not.toContain("/nonexistent");
  });
});

describe("统一响应体 ok()", () => {
  it("返回 { data } 包络且 content-type 为 JSON", async () => {
    const response = ok({ hello: "world" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({ data: { hello: "world" } });
  });

  it("支持 meta / status / 自定义 header", async () => {
    const response = ok([1, 2], {
      status: 201,
      meta: { total: 2 },
      headers: { "x-custom": "1" },
    });
    expect(response.status).toBe(201);
    expect(response.headers.get("x-custom")).toBe("1");
    await expect(response.json()).resolves.toEqual({ data: [1, 2], meta: { total: 2 } });
  });
});

describe("统一响应体 fail()", () => {
  it("AppError 输出 {code,message,details?} 且不含 stack", async () => {
    const response = fail(new AppError("VALIDATION_FAILED", "邮箱格式不正确", { field: "email" }));
    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toEqual({
      code: "VALIDATION_FAILED",
      message: "邮箱格式不正确",
      details: { field: "email" },
    });
    expect(JSON.stringify(body)).not.toContain("stack");
    expect(JSON.stringify(body)).not.toContain("at ");
  });

  it("RATE_LIMITED 会带 Retry-After 响应头", async () => {
    const response = fail(AppError.rateLimited(900));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("900");
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("RATE_LIMITED");
  });

  it("普通 Error 归一为 500 INTERNAL，且响应体不含 stack", async () => {
    const response = fail(new Error("数据库炸了 at /secret/path.ts:42"));
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ code: "INTERNAL", message: "服务器内部错误" });
    expect(text).not.toContain("/secret/path.ts");
  });

  it("ZodError 归一为 400 VALIDATION_FAILED 并带 fieldErrors", async () => {
    const schema = z.object({ email: z.email(), age: z.number().min(1) });
    const parsed = schema.safeParse({ email: "bad", age: 0 });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      throw new Error("unreachable");
    }

    const response = fail(parsed.error);
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      code: string;
      details: { fieldErrors: Record<string, string[]> };
    };
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(Object.keys(body.details.fieldErrors).sort()).toEqual(["age", "email"]);
  });

  it("请求 ID 会写进响应头", async () => {
    const response = fail(new AppError("NOT_FOUND", "x"), { requestId: "req-1", path: "/x" });
    expect(response.headers.get("x-request-id")).toBe("req-1");
  });
});

describe("redact() 脱敏", () => {
  it("替换 password / passwordHash / token / authorization / cookie / secret", () => {
    const input = {
      email: "a@b.com",
      password: "plain-text",
      passwordHash: "$argon2id$v=19$...",
      token: "abc",
      tokenHash: "def",
      authorization: "Bearer xyz",
      cookie: "pos_session=abc",
      secret: "s",
      apiKey: "k",
      nested: { password: "inner", keep: "ok" },
      list: [{ token: "t1" }, { keep: 1 }],
    };

    const output = redact(input) as Record<string, unknown>;

    expect(output["email"]).toBe("a@b.com");
    expect(output["password"]).toBe("[REDACTED]");
    expect(output["passwordHash"]).toBe("[REDACTED]");
    expect(output["token"]).toBe("[REDACTED]");
    expect(output["tokenHash"]).toBe("[REDACTED]");
    expect(output["authorization"]).toBe("[REDACTED]");
    expect(output["cookie"]).toBe("[REDACTED]");
    expect(output["secret"]).toBe("[REDACTED]");
    expect(output["apiKey"]).toBe("[REDACTED]");
    expect(output["nested"]).toEqual({ password: "[REDACTED]", keep: "ok" });
    expect(output["list"]).toEqual([{ token: "[REDACTED]" }, { keep: 1 }]);
  });

  it("对循环引用安全，对原始值原样返回", () => {
    const cyclic: Record<string, unknown> = { name: "loop" };
    cyclic["self"] = cyclic;
    expect(() => redact(cyclic)).not.toThrow();
    expect(redact("plain")).toBe("plain");
    expect(redact(42)).toBe(42);
    expect(redact(null)).toBeNull();
  });

  it("logger.error 输出不含 stack，且敏感字段已脱敏", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      logger.error("登录失败", new AppError("INTERNAL", "数据库连接超时"), {
        code: "INTERNAL",
        password: "hunter2",
        token: "secret-token-value",
      });

      expect(spy).toHaveBeenCalledTimes(1);
      const line = String(spy.mock.calls[0]?.[0] ?? "");
      const payload = JSON.parse(line) as Record<string, unknown>;

      expect(payload["level"]).toBe("error");
      expect(payload["msg"]).toBe("登录失败");
      expect(payload["code"]).toBe("INTERNAL");
      expect(payload["errorMessage"]).toBe("数据库连接超时");

      // 测试环境（非 development）绝不记录 stack
      expect(payload).not.toHaveProperty("stack");
      expect(line).not.toContain("at ");
      expect(line).not.toContain("node_modules");

      // 敏感字段必须被替换，原文不得出现在日志行里
      expect(payload["password"]).toBe("[REDACTED]");
      expect(payload["token"]).toBe("[REDACTED]");
      expect(line).not.toContain("hunter2");
      expect(line).not.toContain("secret-token-value");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("createRouteHandler 错误映射", () => {
  const req = new NextRequest("http://localhost:3000/api/test");

  it("抛 AppError → 对应状态码", async () => {
    const handler = createRouteHandler(async () => {
      throw AppError.forbidden("来源不对");
    });
    const response = await handler(req, undefined);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      code: "FORBIDDEN",
      message: "来源不对",
    });
  });

  it("抛普通 Error → 500 且响应体无 stack", async () => {
    const handler = createRouteHandler(async () => {
      throw new Error("boom");
    });
    const response = await handler(req, undefined);
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("boom");
    expect(text).not.toContain("stack");
  });

  it("正常返回时原样透传 Response", async () => {
    const handler = createRouteHandler(async () => ok({ status: "ok" }));
    const response = await handler(req, undefined);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: { status: "ok" } });
  });
});

import { describe, expect, it } from "vitest";
import { productionAppUrlError } from "@/lib/env";
import { buildSessionCookieOptions, isSecureCookie, serializeSessionCookie } from "@/server/auth/cookie";

/**
 * 环境变量与 Cookie 安全属性的定向单测。
 *
 * `serverEnv` 是模块级常量（进程内只求值一次），因此把判定逻辑做成可注入参数的
 * 纯函数（`productionAppUrlError` / `isSecureCookie(env)`）以便覆盖各组合。
 */

describe("productionAppUrlError —— 生产环境 APP_URL 定向校验", () => {
  it("production + https:// → 通过", () => {
    expect(productionAppUrlError("production", "https://pos.example.com")).toBeNull();
  });

  it("production + http:// 且非本机 → 报错", () => {
    const message = productionAppUrlError("production", "http://pos.example.com");
    expect(message).not.toBeNull();
    expect(message).toContain("https://");
  });

  it("production + http://localhost / 127.0.0.1 → 放行（本机 start 不能被打断）", () => {
    expect(productionAppUrlError("production", "http://localhost:3000")).toBeNull();
    expect(productionAppUrlError("production", "http://127.0.0.1:3000")).toBeNull();
  });

  it("非 production 一律放行", () => {
    expect(productionAppUrlError("development", "http://192.168.1.5:3000")).toBeNull();
    expect(productionAppUrlError("test", "http://pos.example.com")).toBeNull();
  });
});

describe("isSecureCookie —— Cookie Secure 属性判定", () => {
  it("NODE_ENV=production + http APP_URL → true（不依赖 APP_URL 是否记得改成 https）", () => {
    expect(isSecureCookie({ NODE_ENV: "production", APP_URL: "http://localhost:3000" })).toBe(true);
    expect(isSecureCookie({ NODE_ENV: "production", APP_URL: "http://pos.example.com" })).toBe(true);
  });

  it("development + http APP_URL → false", () => {
    expect(isSecureCookie({ NODE_ENV: "development", APP_URL: "http://localhost:3000" })).toBe(
      false,
    );
  });

  it("APP_URL 为 https 时无论 NODE_ENV 都为 true", () => {
    expect(isSecureCookie({ NODE_ENV: "development", APP_URL: "https://pos.example.com" })).toBe(
      true,
    );
    expect(isSecureCookie({ NODE_ENV: "test", APP_URL: "https://pos.example.com" })).toBe(true);
  });
});

describe("serializeSessionCookie —— Set-Cookie 头拼装", () => {
  it("包含 HttpOnly / SameSite=Lax / Path=/ 与 Max-Age", () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const header = serializeSessionCookie("token-value", expiresAt);

    expect(header).toContain("pos_session=token-value");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).toMatch(/Max-Age=\d+/);
  });

  it("buildSessionCookieOptions 的 maxAge 与剩余有效期一致", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const expiresAt = new Date("2026-12-01T00:10:00Z");
    const options = buildSessionCookieOptions(expiresAt, now);

    expect(options.maxAge).toBe(600);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe("lax");
    expect(options.path).toBe("/");
    expect(options.expires).toBe(expiresAt);
  });
});

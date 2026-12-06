import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { SESSION_COOKIE_NAME } from "@/server/auth/cookie";

/**
 * `proxy.ts` 只做廉价跳转（看 Cookie 是否存在），不做权威鉴权。
 * 这里断言的是它的**行为边界**：有 Cookie 一律放行到 RSC，由 RSC 真校验。
 */

function makeRequest(path: string, cookieValue?: string): NextRequest {
  const headers = new Headers();
  if (cookieValue !== undefined) {
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${cookieValue}`);
  }
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

function locationOf(response: Response): string | null {
  return response.headers.get("location");
}

describe("proxy —— Cookie 缺失时的乐观重定向", () => {
  it("无 Cookie 访问 /dashboard → 重定向到 /login", () => {
    const response = proxy(makeRequest("/dashboard"));
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe("http://localhost:3000/login");
  });

  it("无 Cookie 访问 /settings → 重定向到 /login", () => {
    const response = proxy(makeRequest("/settings"));
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe("http://localhost:3000/login");
  });

  it("重定向时丢弃原始 query，避免把敏感参数带进登录页", () => {
    const response = proxy(makeRequest("/dashboard?token=abc"));
    expect(locationOf(response)).toBe("http://localhost:3000/login");
  });
});

describe("proxy —— 公开路径不拦截", () => {
  it.each([
    "/",
    "/login",
    "/setup",
    "/manifest.webmanifest",
    "/offline.html",
    "/sw.js",
    "/icons/icon-192.png",
  ])("%s 无 Cookie 也放行", (path) => {
    const response = proxy(makeRequest(path));
    expect(response.status).toBe(200);
    expect(locationOf(response)).toBeNull();
  });
});

describe("proxy —— 有 Cookie 时只放行、不做校验", () => {
  it("伪造的 Cookie 值也会被放行到 RSC（权威校验在 requireOwner）", () => {
    const response = proxy(makeRequest("/dashboard", "totally-forged-token"));
    expect(response.status).toBe(200);
    expect(locationOf(response)).toBeNull();
  });

  it("空 Cookie 值视为没有 Cookie", () => {
    const response = proxy(makeRequest("/dashboard", ""));
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe("http://localhost:3000/login");
  });
});

describe("proxy —— 与 cookie.ts 的常量一致性", () => {
  it("proxy 内联的 Cookie 名与 SESSION_COOKIE_NAME 相同", () => {
    // proxy 跑在受限运行时，不能 import 带 server-only 的 cookie.ts，
    // 因此用本断言防止两处常量漂移。
    const withCookie = proxy(makeRequest("/dashboard", "x"));
    const withoutCookie = proxy(makeRequest("/dashboard"));
    expect(withCookie.status).toBe(200);
    expect(withoutCookie.status).toBe(307);
    expect(SESSION_COOKIE_NAME).toBe("pos_session");
  });
});

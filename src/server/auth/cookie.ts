import "server-only";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";

export const SESSION_COOKIE_NAME = "pos_session";

/** Cookie 属性：HttpOnly + SameSite=Lax + Path=/ + 条件 Secure。 */
export type SessionCookieOptions = {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  secure: boolean;
  maxAge: number;
  expires: Date;
};

/** 判定 Secure 所需的最小环境信息（参数化以便单测）。 */
export type SecureCookieEnv = {
  NODE_ENV: string;
  APP_URL: string;
};

/**
 * 是否需要 `Secure` 属性。
 *
 * 两个条件取或：
 * 1. `NODE_ENV === "production"` —— 生产环境**无条件**加 Secure。
 *    只看 `APP_URL` 会在"生产忘了改 APP_URL（默认 http://localhost:3000）"时
 *    静默下发不带 Secure 的 Cookie。localhost 属浏览器可信来源，本机 `next start`
 *    仍能正常存取。
 * 2. `APP_URL` 以 `https://` 开头 —— 非 production 但已启用 HTTPS 的场景。
 */
export function isSecureCookie(env: SecureCookieEnv = serverEnv): boolean {
  return env.NODE_ENV === "production" || env.APP_URL.startsWith("https://");
}

/** 构造 Cookie 选项（纯函数，便于测试）。 */
export function buildSessionCookieOptions(expiresAt: Date, now: Date = new Date()): SessionCookieOptions {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isSecureCookie(),
    maxAge,
    expires: expiresAt,
  };
}

/**
 * 序列化为 `Set-Cookie` 头值。
 *
 * Route Handler 侧优先用 `appendSessionCookie()` 直接挂到响应头上——
 * 这样既符合 HTTP 语义，也让集成测试可以在不启动 Next 请求上下文的情况下断言。
 */
export function serializeSessionCookie(token: string, expiresAt: Date): string {
  const options = buildSessionCookieOptions(expiresAt);
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    `Expires=${options.expires.toUTCString()}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/** 序列化"清除"用的 Set-Cookie 头值。 */
export function serializeClearedSessionCookie(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isSecureCookie()) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/** 在响应上追加会话 Cookie（Route Handler 推荐用法）。 */
export function appendSessionCookie(response: Response, token: string, expiresAt: Date): void {
  response.headers.append("set-cookie", serializeSessionCookie(token, expiresAt));
}

/** 在响应上追加"清除 Cookie"（logout）。 */
export function appendClearedSessionCookie(response: Response): void {
  response.headers.append("set-cookie", serializeClearedSessionCookie());
}

/**
 * 用 `next/headers` 的 `cookies()` 写入 Cookie（Next 16 中必须 await）。
 * 仅用于 Server Action / RSC 上下文；Route Handler 请用 `appendSessionCookie`。
 */
export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions(expiresAt));
}

/** 清除 Cookie（Server Action / RSC 上下文）。 */
export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isSecureCookie(),
    maxAge: 0,
    expires: new Date(0),
  });
}

/** 读取当前请求的会话 token（RSC / Server Action 上下文）。 */
export async function readSessionCookie(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(SESSION_COOKIE_NAME)?.value;
  return value === undefined || value === "" ? null : value;
}

/** 从 `NextRequest` 读取会话 token（Route Handler 上下文，可脱离 Next 运行时测试）。 */
export function readSessionTokenFromHeaders(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (header === null) {
    return null;
  }
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE_NAME) {
      const value = rest.join("=").trim();
      return value === "" ? null : value;
    }
  }
  return null;
}

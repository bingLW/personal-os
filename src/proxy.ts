import { NextResponse, type NextRequest } from "next/server";

/**
 * Next 16 的 `proxy`（原 `middleware`，运行时固定 nodejs）。
 *
 * 只做**乐观重定向**：没有会话 Cookie 且访问受保护路由 → 跳 `/login`。
 *
 * 真正的鉴权在 `(app)/layout.tsx` 的 `requireOwner()` 与每个 Route Handler 的
 * `withOwner()`。理由（phase0-design.md §4.2）：
 * 1. proxy 不应依赖数据库（每次请求都会跑，且不能做重查询）；
 * 2. 仅靠 proxy 做鉴权有被绕过的历史教训（CVE-2025-29927）。
 *
 * 所以**伪造 Cookie 值仍然进不去**：cookie 存在只是"放行到 RSC"，
 * RSC 会用 `validateSession()` 真校验，无效照样 `redirect("/login")`。
 */

/**
 * 必须与 `src/server/auth/cookie.ts` 的 `SESSION_COOKIE_NAME` 保持一致。
 * 这里不 import 那个模块：它带 `server-only` 与 `next/headers`，proxy 跑在受限运行时。
 * 一致性由 `tests/unit/proxy.test.ts` 断言兜底。
 */
const SESSION_COOKIE_NAME = "pos_session";

/** 无需会话即可访问的路径（根路径自己按 setup 状态分流，不能在这里拦）。 */
const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/setup",
  "/manifest.webmanifest",
  "/offline.html",
  "/sw.js",
]);

/** PWA 静态资源前缀：图标必须在登录前可访问，否则安装体验拿不到图标。 */
const PUBLIC_PREFIXES = ["/icons/"];

export function proxy(req: NextRequest): NextResponse {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next();
  }

  const hasSessionCookie = (req.cookies.get(SESSION_COOKIE_NAME)?.value ?? "") !== "";
  if (hasSessionCookie) {
    return NextResponse.next();
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};

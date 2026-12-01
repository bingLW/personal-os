import "server-only";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors/app-error";

/** 不需要同源校验的方法（只读，无副作用）。 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** 从请求头解析"声称的来源"：优先 `Origin`，缺失时退化为 `Referer` 的 origin。 */
export function resolveRequestOrigin(req: Request): string | null {
  const origin = req.headers.get("origin");
  if (origin !== null && origin.trim() !== "" && origin !== "null") {
    return normalizeOrigin(origin.trim());
  }

  const referer = req.headers.get("referer");
  if (referer !== null && referer.trim() !== "") {
    return normalizeOrigin(referer.trim());
  }

  return null;
}

/** 归一化为 `protocol//host[:port]`；非法 URL 返回 null。 */
export function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** 判断两个来源是否同源（协议 + 主机 + 端口）。 */
export function isSameOrigin(candidate: string | null, appUrl: string): boolean {
  if (candidate === null) {
    return false;
  }
  const expected = normalizeOrigin(appUrl);
  if (expected === null) {
    return false;
  }
  return candidate === expected;
}

/**
 * CSRF 防护：所有**非 GET/HEAD/OPTIONS** 请求必须与 `APP_URL` 同源。
 *
 * 缺失 `Origin` 且缺失 `Referer` 时一律拒绝——浏览器发起的 POST 一定带 `Origin`，
 * 不带该头的请求无法证明来源，按不可信处理（非浏览器客户端需显式补 `Origin` 头）。
 */
export function assertSameOrigin(req: Request): void {
  const method = req.method.toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return;
  }

  const candidate = resolveRequestOrigin(req);
  if (candidate === null) {
    throw AppError.forbidden("缺少 Origin/Referer，无法验证请求来源");
  }

  if (!isSameOrigin(candidate, serverEnv.APP_URL)) {
    throw AppError.forbidden("请求来源不被允许");
  }
}

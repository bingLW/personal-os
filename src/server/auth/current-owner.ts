import "server-only";
import { redirect } from "next/navigation";
import type { AuthenticatedOwner } from "@/lib/api/handler";
import { readSessionCookie } from "./cookie";
import { validateSession } from "./session";

/**
 * 只查询不跳转，用于根路径分流。
 * 返回 null 表示未登录 / 会话无效。
 */
export async function getOptionalOwner(): Promise<AuthenticatedOwner | null> {
  const token = await readSessionCookie();
  if (token === null) {
    return null;
  }
  const validated = await validateSession(token);
  return validated === null ? null : validated.owner;
}

/**
 * 在 Server Component / Layout 中调用；未登录时 `redirect("/login")`。
 *
 * 这是 RSC 侧唯一的鉴权入口（phase0-design.md §11.3）。
 */
export async function requireOwner(): Promise<AuthenticatedOwner> {
  const owner = await getOptionalOwner();
  if (owner === null) {
    redirect("/login");
  }
  return owner;
}

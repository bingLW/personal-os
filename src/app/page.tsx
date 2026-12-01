import { redirect } from "next/navigation";
import { getOptionalOwner } from "@/server/auth/current-owner";
import { authService } from "@/server/services/auth-service";

/** 依赖数据库状态与会话，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

/**
 * 根路径：按状态分流。
 *
 * - 未初始化 → `/setup`
 * - 已初始化但未登录 → `/login`
 * - 已登录 → `/dashboard`
 */
export default async function RootPage() {
  if (await authService.isSetupRequired()) {
    redirect("/setup");
  }

  const owner = await getOptionalOwner();
  redirect(owner === null ? "/login" : "/dashboard");
}

import { notFound } from "next/navigation";
import { SetupForm } from "@/components/auth/SetupForm";
import { serverEnv } from "@/lib/env";
import { authService } from "@/server/services/auth-service";

/** 依赖数据库状态判定，禁止静态预渲染（构建期没有业务库）。 */
export const dynamic = "force-dynamic";

/**
 * 首次初始化页。
 *
 * 已初始化时返回 **404**（不是重定向）——setup 入口要"永久关闭"，
 * 让人以为它只是被藏起来是不行的（phase0-design.md §5.2）。
 */
export default async function SetupPage() {
  const setupRequired = await authService.isSetupRequired();
  if (!setupRequired) {
    notFound();
  }

  return <SetupForm defaultTimezone={serverEnv.DEFAULT_TIMEZONE} />;
}

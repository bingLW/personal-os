import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { getOptionalOwner } from "@/server/auth/current-owner";
import { authService } from "@/server/services/auth-service";

/** 依赖数据库状态与会话，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // 还没初始化过 → 去初始化，避免用户卡在一个永远登录不进去的页面
  if (await authService.isSetupRequired()) {
    redirect("/setup");
  }

  // 已登录 → 直接进应用
  const owner = await getOptionalOwner();
  if (owner !== null) {
    redirect("/dashboard");
  }

  return <LoginForm />;
}

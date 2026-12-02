import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { createOwnerContext } from "@/server/services/context";
import { dashboardService } from "@/server/services/dashboard-service";

/**
 * GET /api/dashboard/today — 今日总览数据（phase1-design.md §2 / §3.7）。
 *
 * 与首页 RSC 共用同一个 service 与同一份时区上下文，接口与页面不会出现两套口径。
 * 空库返回空数组 + `counts` 全 0，**不返回任何评分/完成率字段**。
 */
export const GET = withOwner(async ({ owner }) => {
  const today = await dashboardService.getToday(createOwnerContext(owner.timezone));
  return ok(today);
});

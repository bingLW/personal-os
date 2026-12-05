import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { weeklyReviewQuerySchema } from "@/modules/review/schemas";
import { createOwnerContext } from "@/server/services/context";
import { weeklyReviewService } from "@/server/services/weekly-review-service";

/**
 * GET /api/reviews/weekly/facts?weekStartLocalDate=YYYY-MM-DD
 *
 * 周事实统计（只数数）：任务完成 / 逾期、里程碑达成、RAID 新增与关闭、
 * 日志条数、训练次数与总时长、学习总时长。
 *
 * 周区间由 `localWeekRange(weekStart, owner.timeZone, owner.weekStartsOn)` 给出，
 * 半开区间 `[周首日 00:00, 周首日+7 天 00:00)`。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = weeklyReviewQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const ctx = createOwnerContext(owner.timezone);
  const weekStartLocalDate =
    query.weekStartLocalDate ??
    weeklyReviewService.currentWeekStart(ctx, { weekStartsOn: owner.weekStartsOn });
  return ok(
    await weeklyReviewService.facts(weekStartLocalDate, ctx, {
      weekStartsOn: owner.weekStartsOn,
    }),
  );
});

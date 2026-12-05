import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { dailyReviewQuerySchema } from "@/modules/review/schemas";
import { createOwnerContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";

/**
 * GET /api/reviews/daily/facts?localDate=YYYY-MM-DD
 *
 * 事实统计（只数数）：当日完成任务 / 新建任务 / 逾期任务、工作日志条数、
 * 训练次数与总时长、学习总分钟数、快速记录条数。
 *
 * "当日"由 owner 时区的 `localDayRange` 半开区间决定，不是 UTC 切日。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = dailyReviewQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const ctx = createOwnerContext(owner.timezone);
  const localDate = query.localDate ?? dailyReviewService.todayLocalDate(ctx);
  return ok(await dailyReviewService.facts(localDate, ctx));
});

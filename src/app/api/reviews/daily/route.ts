import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { dailyReviewQuerySchema, saveDailyReviewSchema } from "@/modules/review/schemas";
import { createOwnerContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";

/**
 * GET /api/reviews/daily?localDate=YYYY-MM-DD
 *
 * 响应 `{ data: { localDate, review } }`：`review` 为 `null` 表示这一天还没写过
 * （页面显示空表单 + 事实摘要）。`localDate` 回填的是**服务端解析后**的日期——
 * 没传参数时是 owner 时区的"今天"，客户端不要自己算。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = dailyReviewQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const ctx = createOwnerContext(owner.timezone);
  const localDate = query.localDate ?? dailyReviewService.todayLocalDate(ctx);
  const review = await dailyReviewService.get(localDate, ctx);
  return ok({ localDate, review });
});

/**
 * PUT /api/reviews/daily — 按 `localDate` upsert。
 *
 * 文本三态：不传 = 不改、`""` = 主动清空、其它 = 覆盖。
 * 同日多次保存仍只有 1 行；`aiDraft` 恒为 `null`。
 */
export const PUT = withOwner(async ({ req, owner }) => {
  const input = saveDailyReviewSchema.parse(await readJsonBody(req));
  return ok(await dailyReviewService.upsert(input, createOwnerContext(owner.timezone)));
});

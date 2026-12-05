import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { saveWeeklyReviewSchema, weeklyReviewQuerySchema } from "@/modules/review/schemas";
import { createOwnerContext } from "@/server/services/context";
import { weeklyReviewService } from "@/server/services/weekly-review-service";

/**
 * GET /api/reviews/weekly?weekStartLocalDate=YYYY-MM-DD
 *
 * 响应 `{ data: { weekStartLocalDate, review } }`。
 * `weekStartLocalDate` 缺省时按 owner 的 `weekStartsOn` 算本周首日
 * （0=周日 / 1=周一，与 Phase 1 任务视图 `view=week` 同源）。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = weeklyReviewQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const ctx = createOwnerContext(owner.timezone);
  const weekStartLocalDate =
    query.weekStartLocalDate ??
    weeklyReviewService.currentWeekStart(ctx, { weekStartsOn: owner.weekStartsOn });
  const review = await weeklyReviewService.get(weekStartLocalDate, ctx);
  return ok({ weekStartLocalDate, review });
});

/**
 * PUT /api/reviews/weekly — 保存周复盘。
 *
 * `factsJson` 由**服务端重算**后写入：客户端传的数字只作对照，伪造值不入库。
 * `weekStartLocalDate` 不是周首日 → 400 字段错误（不静默纠正）。
 */
export const PUT = withOwner(async ({ req, owner }) => {
  const input = saveWeeklyReviewSchema.parse(await readJsonBody(req));
  return ok(
    await weeklyReviewService.upsert(input, createOwnerContext(owner.timezone), {
      weekStartsOn: owner.weekStartsOn,
    }),
  );
});

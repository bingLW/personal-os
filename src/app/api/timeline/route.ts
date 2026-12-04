import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { listTimelineQuerySchema } from "@/modules/timeline/schemas";
import { createOwnerContext } from "@/server/services/context";
import { timelineService } from "@/server/services/timeline-service";

/**
 * GET /api/timeline — 六类流水实时聚合（phase2-design.md §3.3 / T29）。
 *
 * 查询参数：`fromLocalDate` / `toLocalDate` / `types=TASK,WORKOUT` / `page` / `pageSize`（天数，≤31）。
 * 响应：`{ data: { days: [{ localDate, items }] }, meta: { page, pageSize, totalDays,
 * totalPages, fromLocalDate, toLocalDate, windowFromLocalDate, windowToLocalDate,
 * truncatedTypes, truncatedWindowCounts } }`。
 *
 * `truncatedWindowCounts` 是被截断类型在**当前页窗口内**（`windowFromLocalDate..windowToLocalDate`）
 * 的精确总条数（`{ TASK: 260 }`），未截断的类型不出现。注意口径：它**不是**
 * `fromLocalDate..toLocalDate` 的总数 —— 查 30 天而 `pageSize=14` 时，这里只统计最近 14 天。
 * T30 可以据此显示「仅显示最近 200 条，共 260 条」。
 *
 * `windowFromLocalDate` / `windowToLocalDate` 在**越界页**（`page > totalPages`，或窗口整个
 * 落在 `fromLocalDate` 之前）是 `null`：那一页没有窗口，不要读成区间端点。正常页保证
 * `windowFromLocalDate <= windowToLocalDate` 且两者都落在 `fromLocalDate..toLocalDate` 内，
 * 所以文案里的括号区间在遇到 `null` 时就该整段省掉。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listTimelineQuerySchema.parse(
    searchParamsToObject(req.nextUrl.searchParams),
  );
  const result = await timelineService.list(query, createOwnerContext(owner.timezone));
  return ok({ days: result.days }, { meta: result.meta });
});

import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createWorkLogSchema,
  listWorkLogsQuerySchema,
} from "@/modules/work/schemas/work-log";
import { createOwnerContext } from "@/server/services/context";
import { workLogService } from "@/server/services/work-log-service";

/** GET /api/work-logs — 按 owner 时区日期范围 / 项目 / 分类 / 关键词筛选。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listWorkLogsQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await workLogService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/work-logs — 创建日志（no DELETE 端点）。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createWorkLogSchema.parse(await readJsonBody(req));
  const created = await workLogService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});

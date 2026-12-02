import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createMilestoneSchema,
  listMilestonesQuerySchema,
} from "@/modules/work/schemas/milestone";
import { createOwnerContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";

/** GET /api/milestones — 列表（项目 / 状态筛选 + 分页）。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listMilestonesQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await milestoneService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/milestones — 创建；归档项目返回 409 CONFLICT。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createMilestoneSchema.parse(await readJsonBody(req));
  const created = await milestoneService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});

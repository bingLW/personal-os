import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createRaidSchema, listRaidQuerySchema } from "@/modules/work/schemas/raid";
import { createOwnerContext } from "@/server/services/context";
import { raidService } from "@/server/services/raid-service";

/** GET /api/raid — 类型 / 状态 / 严重度 / 项目 / 关键词筛选 + 分页。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listRaidQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await raidService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/raid — 非 RISK 传 likelihood / override → 400。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createRaidSchema.parse(await readJsonBody(req));
  const created = await raidService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});

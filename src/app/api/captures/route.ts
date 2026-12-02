import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  createCaptureSchema,
  listCapturesQuerySchema,
} from "@/modules/capture/schemas";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createOwnerContext } from "@/server/services/context";
import { captureService } from "@/server/services/capture-service";

/** GET /api/captures — 收件箱列表（领域 / 状态 / 关键词 + 分页）。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listCapturesQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await captureService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/**
 * POST /api/captures — 幂等新建。
 * 新记录 201；命中同一 clientCaptureId 的既有记录返回 200 + created:false。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createCaptureSchema.parse(await readJsonBody(req));
  const result = await captureService.create(input, createOwnerContext(owner.timezone));
  return ok(result, { status: result.created ? 201 : 200 });
});

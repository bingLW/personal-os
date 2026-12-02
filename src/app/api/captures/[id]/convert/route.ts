import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  captureIdParamSchema,
  convertCaptureSchema,
} from "@/modules/capture/schemas";
import { createOwnerContext } from "@/server/services/context";
import { conversionService } from "@/server/services/conversion-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/captures/{id}/convert — 手工确认转换（§2 / §3.6 / 冲突 C7）。
 *
 * 成功 201（新建了目标实体）；已转换 → 409 `CONFLICT`；记录不存在 → 404。
 * `payload` 的字段级错误沿用 zod 的 `fieldErrors`，键名就是各领域字段名
 * （`title` / `content` / `projectId` …），前端直接按字段展示，不自行编造文案。
 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = captureIdParamSchema.parse(await ctx.params);
  const body = convertCaptureSchema.parse(await readJsonBody(req));
  const result = await conversionService.convert(
    { ...body, captureId: id },
    createOwnerContext(owner.timezone),
  );
  return ok(result, { status: 201 });
});

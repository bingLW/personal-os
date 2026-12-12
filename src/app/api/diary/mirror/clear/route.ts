import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { diaryClearMirrorInputSchema } from "@/modules/diary/schemas";
import { createDiarySyncService } from "@/server/diary/sync-service";
import { createOwnerContext } from "@/server/services/context";

/** POST /api/diary/mirror/clear — 清空本地镜像与分析记录；不影响 Memos 原文。 */
export const POST = withOwner(async ({ req, owner }) => {
  diaryClearMirrorInputSchema.parse(await readJsonBody(req));
  const service = createDiarySyncService();
  const result = await service.clearMirror(createOwnerContext(owner.timezone));
  return ok(result);
});

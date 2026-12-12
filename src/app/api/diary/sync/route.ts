import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { diarySyncInputSchema } from "@/modules/diary/schemas";
import { createDiarySyncService } from "@/server/diary/sync-service";
import { createOwnerContext } from "@/server/services/context";

/** POST /api/diary/sync — 增量同步；全量必须带 `confirmFullSync: true`。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = diarySyncInputSchema.parse(await readJsonBody(req));
  const service = createDiarySyncService();
  const result = await service.sync(input.mode, createOwnerContext(owner.timezone));
  return ok(result);
});

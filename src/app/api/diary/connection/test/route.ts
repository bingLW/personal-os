import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { createDiarySyncService } from "@/server/diary/sync-service";

/** POST /api/diary/connection/test — 用服务端 PAT 调 Memos `/auth/me`，不落库。 */
export const POST = withOwner(async () => {
  const service = createDiarySyncService();
  const result = await service.testConnection();
  return ok(result);
});

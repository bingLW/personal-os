import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { createOwnerContext } from "@/server/services/context";
import { createDiaryQueryService } from "@/server/diary/query-service";

/** GET /api/diary/status — 同步状态、镜像数量与 AI 开关（不返回任何正文）。 */
export const GET = withOwner(async ({ owner }) => {
  const service = createDiaryQueryService();
  const status = await service.getStatus(createOwnerContext(owner.timezone));
  return ok(status);
});

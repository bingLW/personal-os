import { withOwner } from "@/lib/api/handler";
import { readJsonBodyWithLimit } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { MAX_IMPORT_BYTES, importApplyBodySchema } from "@/modules/import/schema";
import { createOwnerContext } from "@/server/services/context";
import { importService } from "@/server/services/import-service";

/**
 * POST /api/import — `{ payload, confirm: true }`。
 * 仅空业务库可导入；单事务写入，失败整体回滚。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const body = await readJsonBodyWithLimit(req, MAX_IMPORT_BYTES, "导入文件不能超过 10 MB");
  const parsed = importApplyBodySchema.parse(body);
  const result = await importService.apply(parsed.payload, createOwnerContext(owner.timezone));
  return ok(result);
});

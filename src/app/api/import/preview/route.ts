import { withOwner } from "@/lib/api/handler";
import { readJsonBodyWithLimit } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { MAX_IMPORT_BYTES } from "@/modules/import/schema";
import { createOwnerContext } from "@/server/services/context";
import { importService } from "@/server/services/import-service";

/**
 * POST /api/import/preview — 只校验、不写库。
 * 请求体就是导出的 JSON 原文（content-type: application/json）。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = await readJsonBodyWithLimit(req, MAX_IMPORT_BYTES, "导入文件不能超过 10 MB");
  const result = await importService.preview(input, createOwnerContext(owner.timezone));
  return ok(result);
});

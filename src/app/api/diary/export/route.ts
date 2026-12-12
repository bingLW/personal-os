import { withOwner } from "@/lib/api/handler";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { diaryExportQuerySchema } from "@/modules/diary/schemas";
import { createDiaryExportService } from "@/server/diary/export-service";
import { createOwnerContext } from "@/server/services/context";

/** GET /api/diary/export?format=md|jsonl — Owner 下载全部未删除日记。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = diaryExportQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const service = createDiaryExportService();
  const file = await service.export(query.format, createOwnerContext(owner.timezone));
  return new Response(new Uint8Array(file.body), {
    status: 200,
    headers: {
      "content-type": file.contentType,
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});

import { withOwner } from "@/lib/api/handler";
import { exportQuerySchema } from "@/modules/export/schema";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createOwnerContext } from "@/server/services/context";
import {
  buildCsvExport,
  buildJsonExport,
  buildMarkdownExport,
  exportFileStamp,
} from "@/server/services/export-service";

/**
 * GET /api/export?format=json|csv|markdown[&dataset=...]
 *
 * 下载类响应不走 `ok()` 包络：JSON 必须是导入可直接读取的原文，
 * CSV/Markdown 需要 `content-disposition` 与 `no-store`。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = exportQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const ctx = createOwnerContext(owner.timezone);
  const stamp = exportFileStamp(ctx.now, ctx.timeZone);

  if (query.format === "json") {
    const payload = await buildJsonExport(owner.id, ctx);
    return new Response(JSON.stringify(payload), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="personal-os-export-${stamp}.json"`,
        "cache-control": "no-store",
      },
    });
  }

  if (query.format === "markdown") {
    const file = await buildMarkdownExport(ctx);
    return new Response(file.content, {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${file.filename}"`,
        "cache-control": "no-store",
      },
    });
  }

  // schema 已保证 CSV 必带 dataset。
  const dataset = query.dataset;
  if (dataset === undefined) {
    throw new Error("exportQuerySchema 应保证 CSV 带 dataset");
  }
  const file = await buildCsvExport(dataset, ctx);
  return new Response(file.content, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "no-store",
    },
  });
});

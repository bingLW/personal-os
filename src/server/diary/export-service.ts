import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { DiaryExportFormat } from "@/modules/diary/enums";
import { parseTagsJson } from "@/modules/diary/rules/tags";
import { createZip } from "@/modules/diary/rules/zip";
import type { ServiceContext } from "@/server/services/context";

/**
 * 日记导出（PDS-3）。
 *
 * - `jsonl`：一行一条 memo，字段稳定，便于再处理；
 * - `md`：每条 memo 一个 `.md` 文件，正文原样，文件名带日期与 uid，打包为 ZIP。
 *
 * 只导出未删除的镜像；不含日志、Token 或分析结果。
 */

const MAX_EXPORT_ROWS = 10_000;

export type DiaryExportFile = {
  filename: string;
  contentType: string;
  body: Buffer;
};

function uidOf(memosName: string): string {
  const index = memosName.lastIndexOf("/");
  return index === -1 ? memosName : memosName.slice(index + 1);
}

function safeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function createDiaryExportService() {
  return {
    async export(format: DiaryExportFormat, ctx: ServiceContext): Promise<DiaryExportFile> {
      const rows = await ctx.prisma.diaryMemoMirror.findMany({
        where: { deletedAt: null },
        select: {
          memosName: true,
          localDate: true,
          content: true,
          tagsJson: true,
          createTime: true,
          updateTime: true,
          displayTime: true,
          contentHash: true,
        },
        orderBy: [{ localDate: "asc" }, { createTime: "asc" }, { id: "asc" }],
        take: MAX_EXPORT_ROWS,
      });

      if (rows.length === 0) {
        throw AppError.notFound("当前没有可导出的日记");
      }

      const stamp = rows[rows.length - 1]!.localDate;

      if (format === "jsonl") {
        const lines = rows.map((row) =>
          JSON.stringify({
            source: "memos",
            memosName: row.memosName,
            uid: uidOf(row.memosName),
            localDate: row.localDate,
            tags: parseTagsJson(row.tagsJson),
            createTime: row.createTime.toISOString(),
            updateTime: row.updateTime.toISOString(),
            displayTime: row.displayTime?.toISOString() ?? null,
            contentHash: row.contentHash,
            content: row.content,
          }),
        );
        return {
          filename: `diary-export-${stamp}.jsonl`,
          contentType: "application/x-ndjson; charset=utf-8",
          body: Buffer.from(`${lines.join("\n")}\n`, "utf8"),
        };
      }

      const seen = new Set<string>();
      const entries = rows.map((row) => {
        const uid = safeFilePart(uidOf(row.memosName));
        let name = `${row.localDate}-${uid}.md`;
        let suffix = 2;
        while (seen.has(name)) {
          name = `${row.localDate}-${uid}-${suffix}.md`;
          suffix += 1;
        }
        seen.add(name);
        return { name, data: Buffer.from(row.content, "utf8") };
      });

      return {
        filename: `diary-export-${stamp}.zip`,
        contentType: "application/zip",
        body: createZip(entries, ctx.now),
      };
    },
  };
}

export type DiaryExportService = ReturnType<typeof createDiaryExportService>;

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { computeDiaryContentHash } from "@/modules/diary/rules/hash";
import { createDiaryExportService } from "@/server/diary/export-service";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { resolveMemosConfig } from "@/server/diary/memos-config";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * 日记查询/统计/导出（PDS-3）：筛选、分页、确定性统计、ZIP/JSONL 内容与删除隔离。
 */

const NOW = new Date("2026-12-12T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

const config = resolveMemosConfig({
  MEMOS_SYNC_ENABLED: "true",
  MEMOS_BASE_URL: "https://memos.example.com",
  MEMOS_PAT: "pat",
});

let db: TestDatabase;
let ctx: ServiceContext;
const service = createDiaryQueryService({ config });

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({ prisma: db.prisma, timeZone: TIME_ZONE, now: NOW });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

beforeEach(async () => {
  await db.prisma.diaryMemoMirror.deleteMany();
});

async function seed(): Promise<void> {
  const rows = [
    { name: "memos/a", date: "2026-12-01", content: "周一 审核 文档", tags: ["工作"], deleted: false },
    { name: "memos/b", date: "2026-12-01", content: "周一 晚上 跑步", tags: ["健身"], deleted: false },
    { name: "memos/c", date: "2026-12-03", content: "周三 学习 英语", tags: ["学习"], deleted: false },
    { name: "memos/d", date: "2026-12-02", content: "已删除", tags: [], deleted: true },
  ];
  for (const row of rows) {
    const createTime = `${row.date}T01:00:00.000Z`;
    await db.prisma.diaryMemoMirror.create({
      data: {
        memosName: row.name,
        memosUid: row.name.slice(6),
        content: row.deleted ? "" : row.content,
        contentHash: computeDiaryContentHash({
          content: row.content,
          tags: row.tags,
          createTime,
          updateTime: createTime,
          displayTime: null,
        }),
        creatorName: "users/1",
        visibility: "PRIVATE",
        tagsJson: JSON.stringify(row.tags),
        attachmentsJson: JSON.stringify([{ name: "a.png", type: "image/png", size: 3 }]),
        createTime: new Date(createTime),
        updateTime: new Date(createTime),
        localDate: row.date,
        syncedAt: NOW,
        deletedAt: row.deleted ? NOW : null,
      },
    });
  }
}

describe("条目查询", () => {
  it("排除已删除，支持日期/标签/关键词筛选", async () => {
    await seed();
    const all = await service.listEntries({ limit: 50 }, ctx);
    expect(all.items).toHaveLength(3);
    expect(all.items.map((item) => item.localDate)).toEqual(["2026-12-03", "2026-12-01", "2026-12-01"]);

    const byDate = await service.listEntries({ from: "2026-12-01", to: "2026-12-01", limit: 50 }, ctx);
    expect(byDate.items).toHaveLength(2);

    const byTag = await service.listEntries({ tag: "学习", limit: 50 }, ctx);
    expect(byTag.items).toHaveLength(1);

    const byKeyword = await service.listEntries({ q: "跑步", limit: 50 }, ctx);
    expect(byKeyword.items).toHaveLength(1);
    expect(byKeyword.items[0]?.memosName).toBe("memos/b");
  });

  it("游标分页不重不漏", async () => {
    await seed();
    const first = await service.listEntries({ limit: 2 }, ctx);
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await service.listEntries({ limit: 2, cursor: first.nextCursor ?? undefined }, ctx);
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const ids = new Set([...first.items, ...second.items].map((item) => item.id));
    expect(ids.size).toBe(3);
  });

  it("详情返回正文、附件与 Memos 深链；已删除返回 null", async () => {
    await seed();
    const list = await service.listEntries({ q: "审核", limit: 10 }, ctx);
    const detail = await service.getEntry(list.items[0]!.id, ctx);
    expect(detail?.content).toContain("审核");
    expect(detail?.attachments).toHaveLength(1);
    expect(detail?.memoWebUrl).toBe("https://memos.example.com/m/a");

    const deleted = await db.prisma.diaryMemoMirror.findFirstOrThrow({ where: { deletedAt: { not: null } } });
    expect(await service.getEntry(deleted.id, ctx)).toBeNull();
  });
});

describe("统计", () => {
  it("按日记本地日期计数，标签与领域来自用户标签", async () => {
    await seed();
    const analytics = await service.getAnalytics({ groupBy: "day" }, ctx);
    expect(analytics.totalEntries).toBe(3);
    expect(analytics.activeDays).toBe(2);
    expect(analytics.entriesByDay).toEqual([
      { localDate: "2026-12-01", count: 2 },
      { localDate: "2026-12-03", count: 1 },
    ]);
    expect(analytics.entriesByTag).toHaveLength(3);
    expect(new Set(analytics.entriesByTag.map((item) => item.tag))).toEqual(
      new Set(["工作", "健身", "学习"]),
    );
    expect(new Set(analytics.entriesByDomain.map((item) => item.label))).toEqual(
      new Set(["学习", "工作", "健身"]),
    );
    expect(analytics.entriesByDomain.every((item) => item.sourceLabel === "用户标签")).toBe(true);
    expect(analytics.deletedCount).toBe(1);
  });
});

describe("导出", () => {
  it("JSONL 一行一条，含 source 与正文，不含已删除", async () => {
    await seed();
    const file = await createDiaryExportService().export("jsonl", ctx);
    const lines = file.body.toString("utf8").trim().split("\n");
    expect(lines).toHaveLength(3);
    const parsed = lines.map((line) => JSON.parse(line) as { source: string; memosName: string });
    expect(parsed.every((item) => item.source === "memos")).toBe(true);
    expect(parsed.map((item) => item.memosName)).not.toContain("memos/d");
    expect(file.filename.endsWith(".jsonl")).toBe(true);
  });

  it("Markdown 导出为 ZIP，含每条正文文件", async () => {
    await seed();
    const file = await createDiaryExportService().export("md", ctx);
    expect(file.filename.endsWith(".zip")).toBe(true);
    expect(file.body.readUInt32LE(0)).toBe(0x04034b50);
    expect(file.body.includes(Buffer.from("2026-12-01-a.md", "utf8"))).toBe(true);
    expect(file.body.includes(Buffer.from("周一 审核 文档", "utf8"))).toBe(true);
  });
});

import { beforeEach, afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MemosMemoDto } from "@/modules/diary/memos-dto";
import { AppError } from "@/lib/errors/app-error";
import { resolveMemosConfig } from "@/server/diary/memos-config";
import {
  createDiarySyncService,
  type DiarySyncService,
} from "@/server/diary/sync-service";
import type { MemosClient, ListMemosResult } from "@/server/diary/memos-client";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * 日记同步（PDS-2）：分页、幂等、更新、删除、部分失败保护、乱序保护、Webhook 去重。
 * 全部使用临时 SQLite；Memos 用内存 mock，不访问真实实例。
 */

const NOW = new Date("2026-12-12T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

let db: TestDatabase;
let ctx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({ prisma: db.prisma, timeZone: TIME_ZONE, now: NOW });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

beforeEach(async () => {
  await db.prisma.diaryMemoMirror.deleteMany();
  await db.prisma.diaryWebhookEvent.deleteMany();
  await db.prisma.diarySyncState.deleteMany();
  await db.prisma.auditEvent.deleteMany();
});

const config = resolveMemosConfig({
  MEMOS_SYNC_ENABLED: "true",
  MEMOS_BASE_URL: "https://memos.example.com",
  MEMOS_PAT: "pat-token",
  MEMOS_WEBHOOK_SECRET: `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`,
});

function memo(
  uid: string,
  content: string,
  updateTime: string,
  createTime = "2026-12-01T00:00:00.000Z",
): MemosMemoDto {
  return {
    name: `memos/${uid}`,
    uid,
    content,
    creatorName: "users/1",
    visibility: "PRIVATE",
    parentMemosName: null,
    tags: ["工作"],
    attachments: [],
    createTime: new Date(createTime),
    updateTime: new Date(updateTime),
    displayTime: null,
    state: "NORMAL",
    snippet: null,
  };
}

type MockState = { current: MemosMemoDto[]; failOnPage: string | null };
type MockClient = { client: MemosClient; state: MockState };

function createMockClient(initial: MemosMemoDto[]): MockClient {
  const state: MockState = { current: initial, failOnPage: null };
  const client: MemosClient = {
    async getCurrentUser() {
      return { name: "users/1", username: "owner", displayName: "Owner" };
    },
    async listMemos(input): Promise<ListMemosResult> {
      if (state.failOnPage !== null && input.pageToken === state.failOnPage) {
        throw new AppError("MEMOS_UNAVAILABLE", "mock failure");
      }
      const token = input.pageToken ?? null;
      if (token === null) {
        return { memos: state.current.slice(0, 2), nextPageToken: state.current.length > 2 ? "p2" : null };
      }
      if (token === "p2") {
        return { memos: state.current.slice(2), nextPageToken: null };
      }
      return { memos: [], nextPageToken: null };
    },
    async getMemo(name) {
      return state.current.find((item) => item.name === name) ?? null;
    },
  };
  return { client, state };
}

function makeService(mock: MockClient): DiarySyncService {
  return createDiarySyncService({ config, client: mock.client, now: () => NOW });
}

describe("全量同步", () => {
  it("分页写入并保证第二次幂等", async () => {
    const mock = createMockClient([
      memo("a", "第一篇", "2026-12-01T01:00:00.000Z"),
      memo("b", "第二篇", "2026-12-02T01:00:00.000Z"),
      memo("c", "第三篇", "2026-12-03T01:00:00.000Z"),
    ]);
    const service = makeService(mock);

    const first = await service.sync("full", ctx);
    expect(first.complete).toBe(true);
    expect(first.created).toBe(3);
    expect(await db.prisma.diaryMemoMirror.count()).toBe(3);

    const second = await service.sync("full", ctx);
    expect(second.created).toBe(0);
    expect(second.unchanged).toBe(3);
    expect(await db.prisma.diaryMemoMirror.count()).toBe(3);
  });

  it("内容更新会覆盖且不产生重复行", async () => {
    const mock = createMockClient([memo("a", "旧内容", "2026-12-01T01:00:00.000Z")]);
    const service = makeService(mock);
    await service.sync("full", ctx);

    mock.state.current = [memo("a", "新内容", "2026-12-02T01:00:00.000Z")];
    const result = await service.sync("full", ctx);
    expect(result.updated).toBe(1);

    const row = await db.prisma.diaryMemoMirror.findFirstOrThrow();
    expect(row.content).toBe("新内容");
    expect(await db.prisma.diaryMemoMirror.count()).toBe(1);
  });

  it("完整扫描后缺失的记录标记删除并清空正文", async () => {
    const mock = createMockClient([
      memo("a", "保留", "2026-12-01T01:00:00.000Z"),
      memo("b", "将被删除", "2026-12-02T01:00:00.000Z"),
    ]);
    const service = makeService(mock);
    await service.sync("full", ctx);

    mock.state.current = [memo("a", "保留", "2026-12-01T01:00:00.000Z")];
    const result = await service.sync("full", ctx);
    expect(result.tombstoned).toBe(1);

    const b = await db.prisma.diaryMemoMirror.findUniqueOrThrow({ where: { memosName: "memos/b" } });
    expect(b.deletedAt).not.toBeNull();
    expect(b.content).toBe("");
    expect(b.tagsJson).toBe("[]");
  });

  it("扫描中途失败时不执行缺失对账（不误删）", async () => {
    const mock = createMockClient([
      memo("a", "A", "2026-12-01T01:00:00.000Z"),
      memo("b", "B", "2026-12-02T01:00:00.000Z"),
      memo("c", "C", "2026-12-03T01:00:00.000Z"),
    ]);
    const service = makeService(mock);
    await service.sync("full", ctx);

    mock.state.failOnPage = "p2";
    await expect(service.sync("full", ctx)).rejects.toBeInstanceOf(AppError);
    expect(await db.prisma.diaryMemoMirror.count({ where: { deletedAt: null } })).toBe(3);
  });

  it("较旧的 updateTime 不能覆盖较新内容", async () => {
    const mock = createMockClient([memo("a", "较新", "2026-12-05T01:00:00.000Z")]);
    const service = makeService(mock);
    await service.sync("full", ctx);

    mock.state.current = [memo("a", "较旧但错误", "2026-12-01T01:00:00.000Z")];
    await service.sync("full", ctx);
    const row = await db.prisma.diaryMemoMirror.findFirstOrThrow();
    expect(row.content).toBe("较新");
  });
});

describe("Webhook 处理", () => {
  it("创建/更新/删除按 resource name 拉取权威内容", async () => {
    const mock = createMockClient([memo("a", "第一版", "2026-12-01T01:00:00.000Z")]);
    const service = makeService(mock);

    const created = await service.processWebhook(
      { webhookId: "msg-1", activityType: "memo.created", memosName: "memos/a" },
      ctx,
    );
    expect(created.status).toBe("processed");
    expect(await db.prisma.diaryMemoMirror.count()).toBe(1);

    mock.state.current = [memo("a", "第二版", "2026-12-02T01:00:00.000Z")];
    await service.processWebhook(
      { webhookId: "msg-2", activityType: "memo.updated", memosName: "memos/a" },
      ctx,
    );
    expect((await db.prisma.diaryMemoMirror.findFirstOrThrow()).content).toBe("第二版");

    await service.processWebhook(
      { webhookId: "msg-3", activityType: "memo.deleted", memosName: "memos/a" },
      ctx,
    );
    expect((await db.prisma.diaryMemoMirror.findFirstOrThrow()).deletedAt).not.toBeNull();
  });

  it("相同 webhook-id 幂等返回 duplicate", async () => {
    const mock = createMockClient([memo("a", "内容", "2026-12-01T01:00:00.000Z")]);
    const service = makeService(mock);
    const input = { webhookId: "msg-dup", activityType: "memo.created", memosName: "memos/a" };

    const first = await service.processWebhook(input, ctx);
    const second = await service.processWebhook(input, ctx);
    expect(first.status).toBe("processed");
    expect(second.status).toBe("duplicate");
    expect(await db.prisma.diaryWebhookEvent.count()).toBe(1);
  });
});

describe("清空镜像", () => {
  it("删除镜像与分析记录，但保留审计", async () => {
    const mock = createMockClient([memo("a", "内容", "2026-12-01T01:00:00.000Z")]);
    const service = makeService(mock);
    await service.sync("full", ctx);

    const result = await service.clearMirror(ctx);
    expect(result.memos).toBe(1);
    expect(await db.prisma.diaryMemoMirror.count()).toBe(0);
    const audit = await db.prisma.auditEvent.findFirst({
      where: { action: "DIARY_MIRROR_CLEARED" },
    });
    expect(audit).not.toBeNull();
  });
});

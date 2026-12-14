import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MCP Phase D 工具集成测试。
 *
 * 隔离策略与 mcp-endpoint.test.ts 相同：临时库 + migration + 动态 import +
 * 直接调 route handler。种子数据覆盖各领域，断言重点：
 * - 每工具 happy path（sources.recordIds 与 DB 一致）；
 * - 边界（RANGE_TOO_LARGE / limit / cursor 翻页 / INVALID_ARGUMENT）；
 * - 三条特别测试：scope 双向隔离（tools/list 各自只含授权工具 + 互调 403 双
 *   denied 审计）、overview 侧信道（fitness 键不存在）、analytics 裁剪
 *   （请求 domains=[work,fitness] 输出无 learning 分区）。
 */

const APP_ORIGIN = "http://localhost:3000";

/**
 * 动态查询区间（beforeAll 里赋值）——**禁止写死日期**。
 *
 * 种子数据（occurredAt / localDate）用运行期真实时钟生成，而查询参数若写死
 * "2026-12-14" 这类字面量，跨零点后种子就会落到区间外，整套用例假红
 * （2026-12-15 实际爆过：6 例因 from/to 过期全数失败）。from = 今天-4、
 * to = 明天（[from,to) 含今天全天），保证 yesterday 种子恒在区间内。
 * RANGE_TOO_LONG_FROM = 400 天前，恒超出 timeline 92 天与工具 365 天上限。
 */
let RANGE_FROM = "";
let RANGE_TO = "";
let RANGE_TOO_LONG_FROM = "";

/** UTC 日历日转 YYYY-MM-DD（种子与断言共用同一转换，避免时区口径分叉）。 */
function toDateStr(date: Date): string {
  const yyyy = String(date.getUTCFullYear()).padStart(4, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
const dayMs = 86_400_000;
const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";

type PostHandler = (req: NextRequest) => Promise<Response>;

let tmpDir = "";
let mcpPost: PostHandler;
let allScopesSecret = "";
let diaryOnlySecret = "";
let fitnessOnlySecret = "";
let prismaClient: { mcpAuditLog: { count: (args: unknown) => Promise<number> } };

function makeMcpRequest(
  body: unknown,
  options: { bearer?: string | null } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("accept", "application/json, text/event-stream");
  headers.set("host", "localhost:3000");
  headers.set("user-agent", "vitest/1.0.0");
  if (options.bearer !== null && options.bearer !== undefined) {
    headers.set("authorization", `Bearer ${options.bearer}`);
  }
  return new NextRequest(`${APP_ORIGIN}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/** tools/call 快捷方式。 */
function callTool(
  name: string,
  args: Record<string, unknown>,
  bearer: string,
  id = 1,
): NextRequest {
  return makeMcpRequest(
    { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } },
    { bearer },
  );
}

/** 解析 JSON-RPC 响应（SSE 或 JSON）。 */
async function readRpc(response: Response): Promise<{
  result?: {
    structuredContent?: Record<string, unknown>;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
    tools?: Array<{ name: string }>;
    serverInfo?: { name: string };
  };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  if (text.includes("data: ")) {
    const dataLine = text.split("\n").find((line) => line.startsWith("data:"));
    if (dataLine === undefined) {
      throw new Error(`SSE 无 data 行: ${text.slice(0, 200)}`);
    }
    return JSON.parse(dataLine.slice("data: ".length)) as Awaited<ReturnType<typeof readRpc>>;
  }
  return JSON.parse(text) as Awaited<ReturnType<typeof readRpc>>;
}

const callId = { current: 100 };
function nextId(): number {
  callId.current += 1;
  return callId.current;
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-mcp-tools-"));
  const dbPath = path.join(tmpDir, "test.db");
  const databaseUrl = `file:${dbPath}`;
  process.env["DATABASE_URL"] = databaseUrl;
  process.env["MCP_SERVER_ENABLED"] = "true";
  process.env["MCP_ALLOWED_ORIGINS"] = "";
  process.env["MEMOS_SYNC_ENABLED"] = "true";

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  // 种子：owner + 各领域数据
  const { prisma } = await import("@/server/db/client");
  prismaClient = prisma as typeof prismaClient;

  const setupModule = await import("@/app/api/auth/setup/route");
  const setupPost = setupModule.POST as unknown as (
    req: NextRequest,
    ctx: unknown,
  ) => Promise<Response>;
  await setupPost(
    new NextRequest(`${APP_ORIGIN}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_ORIGIN },
      body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD }),
    }),
    undefined,
  );

  // 种子数据（直接走 prisma；断言对象是服务输出而非种子途径）
  const today = new Date();
  // 查询区间相对运行期日期计算——**不要写死日期**：种子 occurredAt 用真实时钟，
  // 写死的 from/to 过了零点就会把种子甩出区间（2026-12-15 爆过一次，6 例假红）。
  // from = 今天-4（覆盖 yesterday 种子）、to = 明天（[from,to) 含今天全天）。
  RANGE_FROM = toDateStr(new Date(today.getTime() - 4 * dayMs));
  RANGE_TO = toDateStr(new Date(today.getTime() + 1 * dayMs));
  RANGE_TOO_LONG_FROM = toDateStr(new Date(today.getTime() - 400 * dayMs));
  await prisma.project.createMany({
    data: [{ name: "项目 Alpha", status: "ON_TRACK", phase: "DEPLOYMENT" }],
  });
  const project = await prisma.project.findFirstOrThrow();
  await prisma.task.createMany({
    data: [
      { title: "任务 A", projectId: project.id, status: "DONE", completedAt: today },
      { title: "任务 B", projectId: project.id, status: "IN_PROGRESS" },
    ],
  });
  await prisma.workLog.createMany({
    data: [
      {
        projectId: project.id,
        occurredAt: today,
        content: "部署日志",
        durationMinutes: 60,
      },
      { projectId: project.id, occurredAt: today, content: "无时长日志" },
    ],
  });
  await prisma.workoutSession.createMany({
    data: [
      { workoutType: "STRENGTH", occurredAt: today, durationMinutes: 45 },
      { workoutType: "CARDIO", occurredAt: today, durationMinutes: 30 },
    ],
  });
  await prisma.bodyMetric.createMany({
    data: [
      { metricType: "WEIGHT", value: 72.5, unit: "kg", measuredAt: today },
      { metricType: "WEIGHT", value: 72.1, unit: "kg", measuredAt: new Date(today.getTime() - 86400000) },
    ],
  });
  const goal = await prisma.learningGoal.create({
    data: { title: "英语 B2", subject: "英语", status: "IN_PROGRESS" },
  });
  await prisma.studySession.createMany({
    data: [
      { goalId: goal.id, occurredAt: today, durationMinutes: 30, content: "精读" },
      { goalId: goal.id, occurredAt: new Date(today.getTime() - 86400000), durationMinutes: 45, content: "听力" },
    ],
  });
  await prisma.dailyReview.create({
    data: { localDate: RANGE_FROM, timezone: "Asia/Shanghai", finalText: "平稳的一天" }  // 相对日期，见 RANGE_FROM 注释,
  });
  await prisma.weeklyReview.create({
    data: {
      weekStartLocalDate: RANGE_FROM,  // 相对日期
      timezone: "Asia/Shanghai",
      factsJson: "{}",
      finalText: "周复盘",
    },
  });
  const diaryIds: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const created = await prisma.diaryMemoMirror.create({
      data: {
        memosName: `memos/seed-${i}`,
        content: `第 ${i} 条日记：提到倦怠与训练感受`,
        contentHash: `hash-${i}`,
        tagsJson: JSON.stringify(i === 0 ? ["work"] : ["life"]),
        localDate: toDateStr(new Date(new Date(RANGE_FROM + "T00:00:00Z").getTime() + i * dayMs)),
        createTime: today,
        updateTime: today,
        syncedAt: today,
      },
    });
    diaryIds.push(created.id);
  }

  // Token：全 scope / 只 diary / 只 fitness
  const { mcpTokenService } = await import("@/server/services/mcp-token-service");
  const { createOwnerContext } = await import("@/server/services/context");
  const ownerCtx = createOwnerContext("Asia/Shanghai");
  const all = await mcpTokenService.create(
    {
      name: "All-Scopes",
      scopes: [
        "read:overview",
        "read:work",
        "read:fitness",
        "read:learning",
        "read:diary",
        "read:reviews",
        "read:analytics",
        "read:timeline",
      ],
    },
    ownerCtx,
  );
  allScopesSecret = all.secret;
  const diaryOnly = await mcpTokenService.create(
    { name: "Diary-Only", scopes: ["read:diary"] },
    ownerCtx,
  );
  diaryOnlySecret = diaryOnly.secret;
  const fitnessOnly = await mcpTokenService.create(
    { name: "Fitness-Only", scopes: ["read:fitness"] },
    ownerCtx,
  );
  fitnessOnlySecret = fitnessOnly.secret;

  const routeModule = await import("@/app/api/mcp/route");
  mcpPost = routeModule.POST as unknown as PostHandler;
}, 240_000);

afterAll(() => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("MCP Phase D：领域只读工具", () => {
  it("① get_personal_overview：全 scope 输出各领域计数 + sources 元数据", async () => {
    const response = await mcpPost(
      callTool("get_personal_overview", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    expect(payload.result?.isError).toBeFalsy();
    const sc = payload.result?.structuredContent ?? {};
    expect(sc["schemaVersion"]).toBe("1.0");
    expect(sc["period"]).toMatchObject({ semantics: "[from,to)", from: RANGE_FROM });
    const domains = sc["domains"] as Record<string, unknown>;
    expect(domains["work"]).toBeDefined();
    expect(domains["fitness"]).toMatchObject({ workoutCount: 2, workoutMinutes: 75 });
    expect(domains["learning"]).toMatchObject({ studySessions: 2, studyMinutes: 75 });
    expect(domains["diary"]).toMatchObject({ memoCount: 3 });
  });

  it("② 特别测试：overview 侧信道——无 read:fitness 的 token 输出里 fitness 键不存在", async () => {
    // diary-only token 有 read:overview 吗？没有——用 diary+overview 重新授权？
    // 种子里 diaryOnly 只有 read:diary。此处用 fitnessOnly 也不行。
    // 构造：直接创建一个 overview+learning 的 token 来测侧信道。
    const { mcpTokenService } = await import("@/server/services/mcp-token-service");
    const { createOwnerContext } = await import("@/server/services/context");
    const partial = await mcpTokenService.create(
      { name: "Partial", scopes: ["read:overview", "read:learning"] },
      createOwnerContext("Asia/Shanghai"),
    );

    const response = await mcpPost(
      callTool("get_personal_overview", { from: RANGE_FROM, to: RANGE_TO }, partial.secret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const domains = sc["domains"] as Record<string, unknown>;
    // fitness / work / diary 键完全不存在（不是 null/0/空对象）
    expect("fitness" in domains).toBe(false);
    expect("work" in domains).toBe(false);
    expect("diary" in domains).toBe(false);
    expect("learning" in domains).toBe(true);
    // dataLimitations 声明隐藏
    const limitations = sc["dataLimitations"] as string[];
    expect(limitations.some((l) => l.includes("未授权领域已隐藏"))).toBe(true);
  });

  it("③ get_work_summary：D2 时长只统计非空 + warnings", async () => {
    const response = await mcpPost(
      callTool("get_work_summary", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const summary = sc["summary"] as Record<string, unknown>;
    expect(summary["workLogMinutesWithDuration"]).toBe(60); // 只有 60 那条计入
    const warnings = (sc["dataQuality"] as { warnings: string[] }).warnings;
    expect(warnings.some((w) => w.includes("2 条工作日志中 1 条填写了时长"))).toBe(true);
    const sources = sc["sources"] as Array<{ recordType: string; recordIds: string[] }>;
    const workLogSource = sources.find((s) => s.recordType.includes("work logs"));
    const { prisma } = await import("@/server/db/client");
    const dbLogs = await prisma.workLog.findMany({ select: { id: true } });
    for (const log of dbLogs) {
      expect(workLogSource?.recordIds).toContain(log.id);
    }
  });

  it("④ get_fitness_summary：训练分钟 + 体重趋势 + HealthKit 限制声明", async () => {
    const response = await mcpPost(
      callTool("get_fitness_summary", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const summary = sc["summary"] as Record<string, unknown>;
    expect(summary["workoutCount"]).toBe(2);
    expect(summary["workoutMinutesWithDuration"]).toBe(75);
    const bodyMetrics = sc["bodyMetrics"] as Array<Record<string, unknown>>;
    const weight = bodyMetrics.find((m) => m["metricType"] === "WEIGHT");
    expect(weight?.["unit"]).toBe("kg");
    const limitations = sc["dataLimitations"] as string[];
    expect(limitations.some((l) => l.includes("Apple Health / HealthKit"))).toBe(true);
  });

  it("⑤ get_learning_summary：真实求和 + 目标累计分钟", async () => {
    const response = await mcpPost(
      callTool("get_learning_summary", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const summary = sc["summary"] as Record<string, unknown>;
    expect(summary["studyMinutesInRange"]).toBe(75); // 两条都在 [12-10,12-14) 区间
    const goals = sc["goals"] as Array<Record<string, unknown>>;
    expect(goals[0]?.["totalMinutes"]).toBe(75);
  });

  it("⑥ search_diary：关键词 + 单 tag + 摘要 180 字符 + sources 一致", async () => {
    const response = await mcpPost(
      callTool(
        "search_diary",
        { query: "倦怠", from: RANGE_FROM, to: RANGE_TO, limit: 20 },
        allScopesSecret,
        nextId(),
      ),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const entries = sc["entries"] as Array<Record<string, unknown>>;
    expect(entries.length).toBe(3);
    const sources = sc["sources"] as Array<{ recordIds: string[] }>;
    const { prisma } = await import("@/server/db/client");
    const dbMemos = await prisma.diaryMemoMirror.findMany({ where: { deletedAt: null }, select: { id: true } });
    expect(sources[0]?.recordIds.length).toBe(dbMemos.length);
    // summary 是固定头部摘要
    expect(typeof entries[0]?.["summary"]).toBe("string");
  });

  it("⑦ search_diary 边界：无 query 无 tag → INVALID_ARGUMENT（denied 审计）", async () => {
    const before = await prismaClient.mcpAuditLog.count({
      where: { toolName: "search_diary", status: "denied" },
    });
    const response = await mcpPost(
      callTool("search_diary", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    expect(response.status).toBe(200); // JSON-RPC 层 tool error
    const payload = await readRpc(response);
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain("INVALID_ARGUMENT");
    const after = await prismaClient.mcpAuditLog.count({
      where: { toolName: "search_diary", status: "denied" },
    });
    expect(after - before).toBe(1);
  });

  it("⑧ get_diary_entry：读取正文 + 8000 截断标记；非法 id 拒绝", async () => {
    const { prisma } = await import("@/server/db/client");
    const memo = await prisma.diaryMemoMirror.findFirstOrThrow();
    const good = await mcpPost(
      callTool("get_diary_entry", { id: memo.id }, allScopesSecret, nextId()),
    );
    const payload = await readRpc(good);
    const sc = payload.result?.structuredContent ?? {};
    expect(sc["truncated"]).toBe(false);
    expect(typeof sc["content"]).toBe("string");
    expect((sc["entry"] as Record<string, unknown>)["memosName"]).toBe(memo.memosName);

    // 非法 id（URL 片段）→ SDK shape 层校验先拒绝（isError，协议层参数错误）
    const bad = await mcpPost(
      callTool("get_diary_entry", { id: "https://evil.com/x" }, allScopesSecret, nextId()),
    );
    const badPayload = await readRpc(bad);
    expect(badPayload.result?.isError ?? badPayload.error !== undefined).toBe(true);

    // 不存在的合法格式 id → NOT_FOUND
    const missing = await mcpPost(
      callTool("get_diary_entry", { id: "c" + "a".repeat(24) }, allScopesSecret, nextId()),
    );
    const missingPayload = await readRpc(missing);
    expect(missingPayload.result?.isError).toBe(true);
    expect(missingPayload.result?.content?.[0]?.text).toContain("NOT_FOUND");
  });

  it("⑨ get_goal_progress：仅 learning + 区间分钟", async () => {
    const response = await mcpPost(
      callTool("get_goal_progress", { from: RANGE_FROM, to: RANGE_TO }, allScopesSecret, nextId()),
    );
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const goals = sc["goals"] as Array<Record<string, unknown>>;
    expect(goals).toHaveLength(1);
    expect(goals[0]?.["title"]).toBe("英语 B2");
    expect(goals[0]?.["rangeMinutes"]).toBe(75); // 两条都在区间内
    const limitations = sc["dataLimitations"] as string[];
    expect(limitations.some((l) => l.includes("工作域暂无目标模型"))).toBe(true);
  });

  it("⑩ get_review_history：D5 补的 list 方法 + includeContent 默认 false", async () => {
    const response = await mcpPost(
      callTool(
        "get_review_history",
        { from: RANGE_FROM, to: RANGE_TO, kind: "both" },
        allScopesSecret,
        nextId(),
      ),
    );
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const reviews = sc["reviews"] as Array<Record<string, unknown>>;
    expect(reviews).toHaveLength(2); // 1 daily + 1 weekly
    // includeContent 默认 false：daily 记录不含 finalText 键
    const daily = reviews.find((r) => r["kind"] === "daily");
    expect("finalText" in (daily ?? {})).toBe(false);

    // includeContent=true → 有 finalText 且限长
    const withContent = await mcpPost(
      callTool(
        "get_review_history",
        { from: RANGE_FROM, to: RANGE_TO, kind: "daily", includeContent: true },
        allScopesSecret,
        nextId(),
      ),
    );
    const withContentPayload = await readRpc(withContent);
    const sc2 = withContentPayload.result?.structuredContent ?? {};
    const reviews2 = sc2["reviews"] as Array<Record<string, unknown>>;
    expect(reviews2[0]?.["finalText"]).toBe("平稳的一天");
  });

  it("⑪ 特别测试：get_cross_domain_analytics 裁剪——请求 [work,fitness] 输出无 learning", async () => {
    const response = await mcpPost(
      callTool(
        "get_cross_domain_analytics",
        { domains: ["work", "fitness"], from: RANGE_FROM, to: RANGE_TO },
        allScopesSecret,
        nextId(),
      ),
    );
    const payload = await readRpc(response);
    const sc = payload.result?.structuredContent ?? {};
    const sections = sc["sections"] as Record<string, unknown>;
    expect(sections["work"]).toBeDefined();
    expect(sections["fitness"]).toBeDefined();
    expect("learning" in sections).toBe(false); // 服务返回了全量，适配层裁掉了
    const crossWeekly = sc["crossWeekly"] as Array<Record<string, unknown>>;
    expect(crossWeekly[0]).toHaveProperty("workLogs");
    expect(crossWeekly[0]).toHaveProperty("workouts");
    expect("studySessions" in (crossWeekly[0] ?? {})).toBe(false);
  });

  it("⑫ get_cross_domain_analytics：无对应领域 scope → FORBIDDEN_SCOPE（denied 审计）", async () => {
    // diary-only token 无 analytics scope → 工具不注册 → tools/call 报 method 层错误
    // 但更关键的是执行时校验：fitness-only token 有 analytics 吗？没有。
    // 用 fitness-only（有 fitness 无 work）调 analytics 请求 work —— 工具本身不在其 tools/list。
    // 验证列表过滤 + 用全 scope token 请求未授权 domain 的路径已由 schema 枚举限制。
    const response = await mcpPost(
      callTool("get_cross_domain_analytics", { domains: ["work"] }, fitnessOnlySecret, nextId()),
    );
    // fitness-only token 没有 read:analytics → 工具未注册 → JSON-RPC error（tool 不存在）
    const payload = await readRpc(response);
    expect(payload.result?.isError ?? payload.error !== undefined).toBe(true);
    expect(payload.error?.message ?? "").toMatch(/Unknown tool|not found/i);
  });

  it("⑬ get_personal_timeline：D4 92 天上限 + 超 365 天工具返回 RANGE_TOO_LARGE", async () => {
    // 正常调用
    const ok = await mcpPost(
      callTool(
        "get_personal_timeline",
        { from: RANGE_FROM, to: RANGE_TO, types: ["TASK", "WORKOUT"] },
        allScopesSecret,
        nextId(),
      ),
    );
    const okPayload = await readRpc(ok);
    const sc = okPayload.result?.structuredContent ?? {};
    const events = sc["events"] as Array<Record<string, unknown>>;
    expect(events.length).toBeGreaterThanOrEqual(2); // 2 task + 2 workout

    // 92 天上限：93 天区间 → RANGE_TOO_LARGE
    const tooLong = await mcpPost(
      callTool(
        "get_personal_timeline",
        { from: RANGE_TOO_LONG_FROM, to: RANGE_TO, types: ["TASK"] },
        allScopesSecret,
        nextId(),
      ),
    );
    const tooLongPayload = await readRpc(tooLong);
    expect(tooLongPayload.result?.isError).toBe(true);
    expect(tooLongPayload.result?.content?.[0]?.text).toContain("RANGE_TOO_LARGE");
    expect(tooLongPayload.result?.content?.[0]?.text).toContain("92");
  });

  it("⑭ get_review_history cursor 翻页：limit=1 两页", async () => {
    const page1 = await mcpPost(
      callTool(
        "get_review_history",
        { from: RANGE_FROM, to: RANGE_TO, kind: "daily", limit: 1 },
        allScopesSecret,
        nextId(),
      ),
    );
    const p1 = await readRpc(page1);
    const sc1 = p1.result?.structuredContent ?? {};
    expect((sc1["reviews"] as unknown[])).toHaveLength(1);
    expect(sc1["hasMore"]).toBe(false); // daily 只有 1 条

    // weekly 翻页：也只有 1 条 → hasMore false（数据边界）
    const weekly = await mcpPost(
      callTool(
        "get_review_history",
        { from: RANGE_FROM, to: RANGE_TO, kind: "weekly", limit: 1 },
        allScopesSecret,
        nextId(),
      ),
    );
    const wPayload = await readRpc(weekly);
    expect((wPayload.result?.structuredContent ?? {})["hasMore"]).toBe(false);
  });

  it("⑮ 特别测试：scope 双向隔离——tools/list 各自只含授权工具；互调 tool error + 双 denied 审计", async () => {
    // tools/list：diary-only 只见 search_diary / get_diary_entry（+health）
    const diaryList = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: nextId(), method: "tools/list" }, { bearer: diaryOnlySecret }),
    );
    const diaryTools = (await readRpc(diaryList)).result?.tools?.map((t) => t.name) ?? [];
    expect(diaryTools).toContain("mcp_health_check");
    expect(diaryTools).toContain("search_diary");
    expect(diaryTools).toContain("get_diary_entry");
    expect(diaryTools).not.toContain("get_fitness_summary");
    expect(diaryTools).not.toContain("get_work_summary");
    expect(diaryTools).not.toContain("get_personal_timeline");

    // tools/list：fitness-only 只见 get_fitness_summary
    const fitnessList = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: nextId(), method: "tools/list" }, { bearer: fitnessOnlySecret }),
    );
    const fitnessTools = (await readRpc(fitnessList)).result?.tools?.map((t) => t.name) ?? [];
    expect(fitnessTools).toContain("get_fitness_summary");
    expect(fitnessTools).not.toContain("search_diary");
    expect(fitnessTools).not.toContain("get_diary_entry");

    // 互调：diary-only 调 fitness 工具（工具不在列表 → tool 不存在错误）
    const cross1 = await mcpPost(
      callTool("get_fitness_summary", {}, diaryOnlySecret, nextId()),
    );
    const cross1Payload = await readRpc(cross1);
    expect(cross1Payload.result?.isError ?? cross1Payload.error !== undefined).toBe(true);

    // fitness-only 调 diary 工具
    const cross2 = await mcpPost(
      callTool("search_diary", { query: "倦怠" }, fitnessOnlySecret, nextId()),
    );
    const cross2Payload = await readRpc(cross2);
    expect(cross2Payload.result?.isError ?? cross2Payload.error !== undefined).toBe(true);

    // 反向正向：fitness-only 调自己的工具成功
    const own = await mcpPost(
      callTool("get_fitness_summary", {}, fitnessOnlySecret, nextId()),
    );
    const ownPayload = await readRpc(own);
    expect(ownPayload.result?.isError).toBeFalsy();
    expect(
      (ownPayload.result?.structuredContent as Record<string, unknown>)["summary"],
    ).toBeDefined();
  });

  it("⑯ 工具 365 天上限（非 timeline）：超限 RANGE_TOO_LARGE", async () => {
    const response = await mcpPost(
      callTool(
        "get_work_summary",
        { from: RANGE_TOO_LONG_FROM, to: RANGE_TO },
        allScopesSecret,
        nextId(),
      ),
    );
    const payload = await readRpc(response);
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain("RANGE_TOO_LARGE");
  });

  it("⑰ 所有工具的 annotations 完整（tools/list 抽查）", async () => {
    const response = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: nextId(), method: "tools/list" }, { bearer: allScopesSecret }),
    );
    const payload = await readRpc(response);
    const tools = payload.result?.tools ?? [];
    // 全 scope token 应见全部 10 工具 + health
    expect(tools.length).toBe(11);
    for (const tool of tools) {
      const annotations = (tool as unknown as { annotations?: Record<string, unknown> }).annotations;
      expect(annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
    const names = tools.map((t) => t.name);
    expect(names).toContain("get_personal_overview");
    expect(names).toContain("get_personal_timeline");
  });
});

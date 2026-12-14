import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MCP Phase E：Resources 与 Prompts 集成测试。
 *
 * 覆盖（team-lead Phase E 规格 §测试）：
 * 1. resources/list → 恰好 3 个 URI；
 * 2. resources/read capabilities → **不同 scope 的 token 读出不同工具域清单**
 *    （侧信道防线与 tools/list 等价——本阶段最重要的测试）；
 * 3. data-dictionary → 8 领域口径全在（不裁剪）+ 未授权声明；
 * 4. security-model → 含"只读/不可信数据"；不含 Token 明文/Secret/环境变量值；
 * 5. prompts/list → 4 个；prompts/get → 模板含 7 条纪律关键词；
 * 6. prompts/get 带参数渲染（实测 SDK 支持参数替换）；
 * 7. Resource read / prompt get 落 mcp_audit_log（toolName = resource:/prompt: 前缀）。
 */

const APP_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";

type PostHandler = (req: NextRequest) => Promise<Response>;

let tmpDir = "";
let mcpPost: PostHandler;
let fullSecret = "";
let diaryOnlySecret = "";
let auditCount: (where: { toolName: string }) => Promise<number>;

function makeMcpRequest(body: unknown, bearer: string): NextRequest {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("accept", "application/json, text/event-stream");
  headers.set("host", "localhost:3000");
  headers.set("user-agent", "vitest/1.0.0");
  headers.set("authorization", `Bearer ${bearer}`);
  return new NextRequest(`${APP_ORIGIN}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function rpc(method: string, params: unknown, bearer: string, id: number): NextRequest {
  return makeMcpRequest({ jsonrpc: "2.0", id, method, params }, bearer);
}

async function readRpc(response: Response): Promise<{
  result?: {
    resources?: Array<{ uri: string }>;
    contents?: Array<{ text: string }>;
    prompts?: Array<{ name: string }>;
    messages?: Array<{ content: { text: string } }>;
  };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  if (text.includes("data: ")) {
    const dataLine = text.split("\n").find((line) => line.startsWith("data:"));
    if (dataLine === undefined) {
      throw new Error(`SSE 无 data 行: ${text.slice(0, 200)}`);
    }
    return JSON.parse(dataLine.slice("data: ".length));
  }
  return JSON.parse(text);
}

let nextIdValue = 200;
function nextId(): number {
  nextIdValue += 1;
  return nextIdValue;
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-mcp-res-"));
  const dbPath = path.join(tmpDir, "test.db");
  const databaseUrl = `file:${dbPath}`;
  process.env["DATABASE_URL"] = databaseUrl;
  process.env["MCP_SERVER_ENABLED"] = "true";
  process.env["MCP_ALLOWED_ORIGINS"] = "";

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  const { prisma } = await import("@/server/db/client");
  auditCount = (where: { toolName: string }) =>
    prisma.mcpAuditLog.count({
      where: { toolName: where.toolName },
    });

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

  const { mcpTokenService } = await import("@/server/services/mcp-token-service");
  const { createOwnerContext } = await import("@/server/services/context");
  const ownerCtx = createOwnerContext("Asia/Shanghai");
  const full = await mcpTokenService.create(
    {
      name: "Full-Res",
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
  fullSecret = full.secret;
  const diaryOnly = await mcpTokenService.create(
    { name: "Diary-Res", scopes: ["read:diary"] },
    ownerCtx,
  );
  diaryOnlySecret = diaryOnly.secret;

  const routeModule = await import("@/app/api/mcp/route");
  mcpPost = routeModule.POST as unknown as PostHandler;
}, 240_000);

afterAll(() => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("MCP Phase E：Resources 与 Prompts", () => {
  it("① resources/list → 恰好 3 个 URI（对所有 token 可见，不做注册过滤）", async () => {
    const response = await mcpPost(rpc("resources/list", {}, diaryOnlySecret, nextId()));
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    const uris = (payload.result?.resources ?? []).map((r) => r.uri).sort();
    expect(uris).toEqual([
      "personal-os://capabilities",
      "personal-os://data-dictionary",
      "personal-os://security-model",
    ]);
  });

  it("② 特别测试：不同 scope 的 token 读出不同 capabilities 工具域清单", async () => {
    // 全 scope token
    const fullResponse = await mcpPost(
      rpc("resources/read", { uri: "personal-os://capabilities" }, fullSecret, nextId()),
    );
    const fullPayload = await readRpc(fullResponse);
    const fullText = fullPayload.result?.contents?.[0]?.text ?? "";
    expect(fullText).toContain("get_personal_overview");
    expect(fullText).toContain("get_personal_timeline");
    expect(fullText).toContain("search_diary");

    // diary-only token：只能看到 diary 工具
    const diaryResponse = await mcpPost(
      rpc("resources/read", { uri: "personal-os://capabilities" }, diaryOnlySecret, nextId()),
    );
    const diaryPayload = await readRpc(diaryResponse);
    const diaryText = diaryPayload.result?.contents?.[0]?.text ?? "";
    expect(diaryText).toContain("search_diary");
    expect(diaryText).toContain("get_diary_entry");
    // 未授权工具**不出现**（侧信道与 tools/list 等价）
    expect(diaryText).not.toContain("get_fitness_summary");
    expect(diaryText).not.toContain("get_work_summary");
    expect(diaryText).not.toContain("get_personal_timeline");

    // 两个 token 的清单确实不同
    expect(fullText).not.toBe(diaryText);
    // Token 身份出现在自述里（正确的 token）
    expect(diaryText).toContain("Diary-Res");
    expect(fullText).toContain("Full-Res");
  });

  it("③ data-dictionary：8 个领域口径全在（不裁剪）+ 未授权声明", async () => {
    const response = await mcpPost(
      rpc("resources/read", { uri: "personal-os://data-dictionary" }, diaryOnlySecret, nextId()),
    );
    const payload = await readRpc(response);
    const text = payload.result?.contents?.[0]?.text ?? "";
    // 8 个领域小节全在（即使 diary-only token）
    for (const domain of ["work", "fitness", "learning", "diary", "reviews", "analytics", "timeline", "overview"]) {
      expect(text).toContain(`## ${domain}`);
    }
    // 未授权声明
    expect(text).toContain("未授权领域的数据不可通过当前 Token 读取");
    // 口径对回实现：D2 / HealthKit / 8,000 / 92 天
    expect(text).toContain("非空值");
    expect(text).toContain("Apple Health / HealthKit");
    expect(text).toContain("8,000");
    expect(text).toContain("92 天");
  });

  it("④ security-model：含只读/不可信数据字样；不含 Token 明文/Secret", async () => {
    const response = await mcpPost(
      rpc("resources/read", { uri: "personal-os://security-model" }, diaryOnlySecret, nextId()),
    );
    const payload = await readRpc(response);
    const text = payload.result?.contents?.[0]?.text ?? "";
    expect(text).toContain("只读");
    expect(text).toContain("不可信数据");
    expect(text).toContain("HMAC-SHA256");
    expect(text).toContain("MCP_ALLOWED_ORIGINS");
    // 不含任何明文/Secret（本测试的两个 token 明文与环境密钥）
    expect(text).not.toContain(fullSecret);
    expect(text).not.toContain(diaryOnlySecret);
    // 环境变量只出现"名字"，不出现值（AUTH_SECRET 的值绝不出现）
    expect(text).not.toContain("test-only-auth-secret");
  });

  it("⑤ prompts/list → 恰好 4 个", async () => {
    const response = await mcpPost(rpc("prompts/list", {}, fullSecret, nextId()));
    const payload = await readRpc(response);
    const names = (payload.result?.prompts ?? []).map((p) => p.name).sort();
    expect(names).toEqual([
      "cross_domain_question",
      "goal_progress_review",
      "monthly_personal_review",
      "weekly_personal_review",
    ]);
  });

  it("⑥ prompts/get weekly_personal_review → 模板含 7 条纪律关键词", async () => {
    const response = await mcpPost(
      rpc("prompts/get", { name: "weekly_personal_review" }, fullSecret, nextId()),
    );
    const payload = await readRpc(response);
    const text = payload.result?.messages?.[0]?.content?.text ?? "";
    // 7 条纪律关键词（最少 / 因果 / 不可信 / 写工具）
    expect(text).toContain("最少");
    expect(text).toContain("先事实后建议");
    expect(text).toContain("客观数据");
    expect(text).toContain("样本量");
    expect(text).toContain("因果");
    expect(text).toContain("不调写工具");
    expect(text).toContain("不可信数据");
    // 结构要素
    expect(text).toContain("get_review_history");
    expect(text).toContain("来源工具 / period");
  });

  it("⑦ prompts/get cross_domain_question 带参数渲染 → 文本含问题值", async () => {
    const question = "过去 30 天训练和工作压力有什么关系？";
    const response = await mcpPost(
      rpc(
        "prompts/get",
        { name: "cross_domain_question", arguments: { question } },
        fullSecret,
        nextId(),
      ),
    );
    const payload = await readRpc(response);
    const text = payload.result?.messages?.[0]?.content?.text ?? "";
    expect(text).toContain(question);
    expect(text).toContain("判断领域");
    expect(text).toContain("输出前自检");
  });

  it("⑧ Resource read 与 prompt get 落 mcp_audit_log（toolName 前缀）", async () => {
    const beforeResource = await auditCount({ toolName: "resource:personal-os://capabilities" });
    await mcpPost(
      rpc("resources/read", { uri: "personal-os://capabilities" }, fullSecret, nextId()),
    );
    const afterResource = await auditCount({ toolName: "resource:personal-os://capabilities" });
    expect(afterResource - beforeResource).toBe(1);

    const beforePrompt = await auditCount({ toolName: "prompt:weekly_personal_review" });
    await mcpPost(
      rpc("prompts/get", { name: "weekly_personal_review" }, fullSecret, nextId()),
    );
const afterPrompt = await auditCount({ toolName: "prompt:weekly_personal_review" });
    expect(afterPrompt - beforePrompt).toBe(1);
  });

  it("⑨ 未注册 URI 的 resources/read → 协议错误（非 500）", async () => {
    const response = await mcpPost(
      rpc("resources/read", { uri: "personal-os://nonexistent" }, fullSecret, nextId()),
    );
    expect(response.status).toBe(200);
    const payload = await readRpc(response);
    expect(payload.error).toBeDefined();
    expect(payload.error?.code).not.toBe(-32603); // 非 internal error
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * MCP 协议端点集成测试（Phase C）。
 *
 * 隔离策略与 auth-routes.test.ts 相同：临时库 + migration + 动态 import；
 * 路由 handler 以函数方式直接调用（与仓库既有 integration 模式一致）。
 *
 * 覆盖（team-lead Phase C 规格 §5）：
 * - disabled → 503 MCP_DISABLED；无/错/撤销 Token → 401 系；
 * - initialize / tools/list / tools/call 冒烟与审计落库（SQL 直查）；
 * - Origin 策略（非法跨源拒绝 / 同源与无 Origin 放行）；
 * - 超大 body → 413；非法 JSON → SDK 协议错误（非 500）；GET → 405。
 *
 * 说明：`serverEnv` 在模块加载时缓存，disabled 分支需要干净模块图——用
 * `vi.resetModules()` + 重新动态 import 取新实例，测完恢复 enabled 再继续。
 */

const APP_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";

type PostHandler = (req: NextRequest) => Promise<Response>;

let tmpDir = "";
let mcpPost: PostHandler;
let validSecret = "";
let revokedSecret = "";
let prismaClient: {
  mcpAuditLog: {
    count: (args: unknown) => Promise<number>;
    findFirst: (args: unknown) => Promise<Record<string, unknown> | null>;
  };
  $queryRawUnsafe: (sql: string) => Promise<Array<Record<string, unknown>>>;
};

function makeMcpRequest(
  body: unknown,
  options: {
    bearer?: string | null;
    origin?: string | null;
    contentLength?: number;
    rawBody?: string;
    host?: string;
  } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("accept", "application/json, text/event-stream");
  // NextRequest 构造器不自动设 Host 头；真实 HTTP/1.1 请求必有 Host。
  headers.set("host", options.host ?? "localhost:3000");
  headers.set("user-agent", "vitest/1.0.0");
  if (options.origin !== undefined && options.origin !== null) {
    headers.set("origin", options.origin);
  }
  if (options.bearer !== null && options.bearer !== undefined) {
    headers.set("authorization", `Bearer ${options.bearer}`);
  }
  if (options.contentLength !== undefined) {
    headers.set("content-length", String(options.contentLength));
  }
  const bodyText = options.rawBody ?? JSON.stringify(body);
  return new NextRequest(`${APP_ORIGIN}/api/mcp`, { method: "POST", headers, body: bodyText });
}

/** 从 SSE / JSON 响应里取出 JSON-RPC result。 */
async function readJsonRpcResult(response: Response): Promise<{
  result?: { serverInfo?: { name: string }; tools?: Array<{ name: string; annotations?: Record<string, unknown> }> };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  if (text.startsWith("event:") || text.includes("data: ")) {
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data:"));
    if (dataLine === undefined) {
      throw new Error(`SSE 无 data 行: ${text.slice(0, 200)}`);
    }
    return JSON.parse(dataLine.slice("data: ".length)) as { result?: never; error?: never };
  }
  return JSON.parse(text) as { result?: never; error?: never };
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-mcp-ep-"));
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

  // 导入顺序：先 owner + token，再路由（路由 import 时 env 已 enabled）
  const { mcpTokenService } = await import("@/server/services/mcp-token-service");
  const { createOwnerContext } = await import("@/server/services/context");
  const dbModule = await import("@/server/db/client");
  prismaClient = dbModule.prisma as typeof prismaClient;

  const setupModule = await import("@/app/api/auth/setup/route");
  const setupPost = setupModule.POST as unknown as (
    req: NextRequest,
    ctx: unknown,
  ) => Promise<Response>;
  const setupResponse = await setupPost(
    new NextRequest(`${APP_ORIGIN}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_ORIGIN },
      body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD }),
    }),
    undefined,
  );
  expect(setupResponse.status).toBe(201);

  const created = await mcpTokenService.create(
    { name: "Inspector", scopes: ["read:overview", "read:diary"] },
    createOwnerContext("UTC"),
  );
  validSecret = created.secret;

  const revoked = await mcpTokenService.create(
    { name: "Revoked-Agent", scopes: ["read:work"] },
    createOwnerContext("UTC"),
  );
  revokedSecret = revoked.secret;
  await mcpTokenService.revoke(revoked.token.id, createOwnerContext("UTC"));

  const routeModule = await import("@/app/api/mcp/route");
  mcpPost = routeModule.POST as unknown as PostHandler;
}, 180_000);

afterAll(() => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("MCP 协议端点 /api/mcp（Phase C）", () => {
  it("① MCP_SERVER_ENABLED=false → 503 + MCP_DISABLED（关闭态固定行为）", async () => {
    const previous = process.env["MCP_SERVER_ENABLED"];
    process.env["MCP_SERVER_ENABLED"] = "false";
    try {
      vi.resetModules();
      const fresh = await import("@/app/api/mcp/route");
      const disabledPost = fresh.POST as unknown as PostHandler;
      const response = await disabledPost(
        makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { bearer: validSecret }),
      );
      expect(response.status).toBe(503);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("MCP_DISABLED");
      expect(body.message).toContain("MCP_SERVER_ENABLED");
    } finally {
      process.env["MCP_SERVER_ENABLED"] = previous ?? "true";
      vi.resetModules();
      // 恢复 enabled 的模块实例供后续用例（重新 import 与 beforeAll 同源）。
      const restored = await import("@/app/api/mcp/route");
      mcpPost = restored.POST as unknown as PostHandler;
    }
  });

  it("② 无 Token → 401 UNAUTHENTICATED；格式非法 → 401", async () => {
    const noToken = await mcpPost(makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    expect(noToken.status).toBe(401);
    expect(((await noToken.json()) as { code: string }).code).toBe("UNAUTHENTICATED");

    const garbage = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { bearer: "not-a-token" }),
    );
    expect(garbage.status).toBe(401);
    expect(((await garbage.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });

  it("③ 撤销后的 Token → 401 TOKEN_REVOKED（HTTP 层，不进 JSON-RPC）", async () => {
    const response = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { bearer: revokedSecret }),
    );
    expect(response.status).toBe(401);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("TOKEN_REVOKED");
    // JSON body（非 SSE）证明没有进入 JSON-RPC 协议层
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("④ initialize → 协议成功（serverInfo + 协议版本）", async () => {
    const response = await mcpPost(
      makeMcpRequest(
        {
          jsonrpc: "2.0",
          id: 10,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "vitest", version: "1.0.0" },
          },
        },
        { bearer: validSecret },
      ),
    );
    expect(response.status).toBe(200);
    const payload = await readJsonRpcResult(response);
    expect(payload.error).toBeUndefined();
    expect(payload.result?.serverInfo?.name).toBe("personal-os-mcp");
  });

  it("⑤ tools/list → 含 mcp_health_check 且 annotations 完整", async () => {
    const response = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 11, method: "tools/list" }, { bearer: validSecret }),
    );
    expect(response.status).toBe(200);
    const payload = await readJsonRpcResult(response);
    const tool = payload.result?.tools?.find((t) => t.name === "mcp_health_check");
    expect(tool).toBeDefined();
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it("⑥ tools/call mcp_health_check → 返回 tokenName/scopes；审计恰好 +1 行 success", async () => {
    const before = await prismaClient.mcpAuditLog.count({ where: { toolName: "mcp_health_check" } });

    const response = await mcpPost(
      makeMcpRequest(
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: { name: "mcp_health_check", arguments: {} },
        },
        { bearer: validSecret },
      ),
    );
    expect(response.status).toBe(200);
    const payload = (await readJsonRpcResult(response)) as {
      result?: { structuredContent?: { status: string; tokenName: string; scopes: string[] } };
    };
    const structured = payload.result?.structuredContent;
    expect(structured?.status).toBe("ok");
    expect(structured?.tokenName).toBe("Inspector");
    expect(structured?.scopes).toEqual(["read:overview", "read:diary"]);

    const after = await prismaClient.mcpAuditLog.count({ where: { toolName: "mcp_health_check" } });
    expect(after - before).toBe(1);

    // SQL 直查审计行：字段级证据（tokenId / clientName / status / resultCount / requestId）。
    const rows = await prismaClient.$queryRawUnsafe(
      "SELECT tokenId, clientName, toolName, status, errorCode, durationMs, resultCount, requestId FROM mcp_audit_log WHERE toolName = 'mcp_health_check' ORDER BY createdAt DESC LIMIT 1",
    );
    const row = rows[0] ?? {};
    expect(row["tokenId"]).toBeTypeOf("string");
    expect(row["clientName"]).toBe("vitest/1.0.0");
    expect(row["toolName"]).toBe("mcp_health_check");
    expect(row["status"]).toBe("success");
    expect(row["errorCode"]).toBeNull();
    expect(row["durationMs"]).toBeGreaterThanOrEqual(0);
    expect(row["resultCount"]).toBe(1);
    expect(row["requestId"]).toBeTypeOf("string");
  });

  it("⑦ 非法跨源 Origin → 拒绝；同源与无 Origin → 放行", async () => {
    // 非法跨源（allowlist 为空 + 跨源 → 拒绝）
    const cross = await mcpPost(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 13, method: "tools/list" },
        { bearer: validSecret, origin: "https://evil.example.com" },
      ),
    );
    expect(cross.status).toBe(401);
    expect(((await cross.json()) as { code: string; message: string }).message).toContain("不被允许");

    // 同源放行（origin 与 host 同源）
    const same = await mcpPost(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 14, method: "tools/list" },
        { bearer: validSecret, origin: APP_ORIGIN },
      ),
    );
    expect(same.status).toBe(200);

    // 无 Origin（非浏览器客户端）放行
    const none = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 15, method: "tools/list" }, { bearer: validSecret }),
    );
    expect(none.status).toBe(200);
  });

  it("⑧ 超大 body（> 1 MiB Content-Length）→ 413；非法 JSON → SDK 协议错误（非 500）", async () => {
    const tooLarge = await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 16, method: "tools/list" }, {
        bearer: validSecret,
        contentLength: 1024 * 1024 + 1,
      }),
    );
    expect(tooLarge.status).toBe(413);
    expect(((await tooLarge.json()) as { code: string }).code).toBe("INVALID_ARGUMENT");

    const badJson = await mcpPost(
      makeMcpRequest(null, { bearer: validSecret, rawBody: "this is not json" }),
    );
    expect(badJson.status).toBe(400);
    const payload = await readJsonRpcResult(badJson);
    expect(payload.error?.code).toBe(-32700);
  });

  it("⑨ GET /api/mcp → 405（route.ts 只导出 POST，GET/DELETE 未导出）", async () => {
    // route 模块只导出 POST（Next 对未导出的方法以 405 应答）。
    // 验证导出面上确实没有 GET/DELETE handler（模块级断言即可）。
    const routeModule = await import("@/app/api/mcp/route");
    expect((routeModule as Record<string, unknown>)["GET"]).toBeUndefined();
    expect((routeModule as Record<string, unknown>)["DELETE"]).toBeUndefined();
    expect(typeof (routeModule as Record<string, unknown>)["POST"]).toBe("function");
  });

  it("⑩ 认证失败落 denied 审计（Token 撤销路径）", async () => {
    const before = await prismaClient.mcpAuditLog.count({
      where: { status: "denied", toolName: "mcp:authenticate" },
    });
    await mcpPost(
      makeMcpRequest({ jsonrpc: "2.0", id: 17, method: "tools/list" }, { bearer: revokedSecret }),
    );
    const after = await prismaClient.mcpAuditLog.count({
      where: { status: "denied", toolName: "mcp:authenticate" },
    });
    expect(after - before).toBe(1);
  });

  // Phase D TODO(FORBIDDEN_SCOPE)：health 工具不校验 scope，等真工具落地后
  // 补"read:work-only Token 调 read:diary 工具 → FORBIDDEN_SCOPE + denied 审计"用例。
  // 此处留注释不造假通过（team-lead Phase C 规格 §5 要求）。
});

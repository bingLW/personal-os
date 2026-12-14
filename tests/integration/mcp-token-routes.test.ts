import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MCP Token 管理路由层集成测试（Phase B）。
 *
 * 隔离策略与 auth-routes.test.ts 相同：临时库 + migration + 动态 import。
 * 断言重点（PRD §16.2）：
 * - 创建后库里只有 hash，无明文；
 * - 明文只出现在创建响应一次，列表 DTO 无敏感字段；
 * - 撤销后 authenticate 立即失败（TOKEN_REVOKED）；
 * - 过期 token 失败（TOKEN_EXPIRED）；
 * - 未登录访问管理路由 401。
 */

const APP_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";

type RouteHandler = (req: NextRequest, ctx: unknown) => Promise<Response>;

let tmpDir = "";
let tokensGet: RouteHandler;
let tokensPost: RouteHandler;
let tokenDelete: RouteHandler;
let ownerSession = "";

function makeRequest(
  method: string,
  pathname: string,
  options: { body?: unknown; cookie?: string; params?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  headers.set("origin", APP_ORIGIN);
  if (options.cookie !== undefined) {
    headers.set("cookie", `pos_session=${options.cookie}`);
  }
  return new NextRequest(`${APP_ORIGIN}${pathname}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

function extractSessionToken(response: Response): string {
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  const sessionCookie = setCookies.find((value) => value.startsWith("pos_session="));
  if (sessionCookie === undefined) {
    throw new Error("响应中没有 pos_session Cookie");
  }
  const raw = sessionCookie.split(";")[0] ?? "";
  return raw.slice("pos_session=".length);
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-mcp-it-"));
  const dbPath = path.join(tmpDir, "test.db");
  const databaseUrl = `file:${dbPath}`;
  process.env["DATABASE_URL"] = databaseUrl;

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  const listModule = await import("@/app/api/settings/mcp-tokens/route");
  const deleteModule = await import("@/app/api/settings/mcp-tokens/[id]/route");
  const setupModule = await import("@/app/api/auth/setup/route");
  tokensGet = listModule.GET as unknown as RouteHandler;
  tokensPost = listModule.POST as unknown as RouteHandler;
  tokenDelete = deleteModule.DELETE as unknown as RouteHandler;

  const setupPost = setupModule.POST as unknown as RouteHandler;
  const setupResponse = await setupPost(
    makeRequest("POST", "/api/auth/setup", {
      body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    }),
    undefined,
  );
  ownerSession = extractSessionToken(setupResponse);
}, 180_000);

afterAll(() => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("MCP Token 管理路由（Phase B）", () => {
  let createdId = "";
  let createdSecret = "";

  it("① 未登录访问 → 401", async () => {
    const get = await tokensGet(makeRequest("GET", "/api/settings/mcp-tokens"), undefined);
    expect(get.status).toBe(401);

    const post = await tokensPost(
      makeRequest("POST", "/api/settings/mcp-tokens", {
        body: { name: "x", scopes: ["read:diary"] },
      }),
      undefined,
    );
    expect(post.status).toBe(401);

    const del = await tokenDelete(
      makeRequest("DELETE", "/api/settings/mcp-tokens/some-id"),
      { params: Promise.resolve({ id: "some-id" }) },
    );
    expect(del.status).toBe(401);
  });

  it("② 非法入参 → 400 VALIDATION_FAILED（fieldErrors）", async () => {
    const response = await tokensPost(
      makeRequest("POST", "/api/settings/mcp-tokens", {
        body: { name: "", scopes: [] },
        cookie: ownerSession,
      }),
      undefined,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string; details?: { fieldErrors?: Record<string, string[]> } };
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(body.details?.fieldErrors).toBeDefined();
  });

  it("③ 创建 → 201 + secret 一次性返回 + 库里只有 hash", async () => {
    const response = await tokensPost(
      makeRequest("POST", "/api/settings/mcp-tokens", {
        body: { name: "OpenClaw-Mac", scopes: ["read:diary", "read:fitness"] },
        cookie: ownerSession,
      }),
      undefined,
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      data: { token: { id: string; tokenPrefix: string; status: string }; secret: string };
    };
    createdId = body.data.token.id;
    createdSecret = body.data.secret;

    expect(createdSecret).toHaveLength(51);
    expect(createdSecret.startsWith("pos_mcp_")).toBe(true);
    expect(body.data.token.tokenPrefix).toHaveLength(12);
    expect(body.data.token.status).toBe("active");

    // 库里绝不存明文：用临时库文件全文搜索 secret
    const dbBytes = fs.readFileSync(path.join(tmpDir, "test.db"));
    const secretIndex = dbBytes.indexOf(Buffer.from(createdSecret, "utf8"));
    expect(secretIndex).toBe(-1);
  });

  it("④ 列表 DTO 无敏感字段", async () => {
    const response = await tokensGet(
      makeRequest("GET", "/api/settings/mcp-tokens", { cookie: ownerSession }),
      undefined,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { tokens: Array<Record<string, unknown>> };
    };
    expect(body.data.tokens).toHaveLength(1);
    const token = body.data.tokens[0] ?? {};
    expect(token["id"]).toBe(createdId);
    expect(token["name"]).toBe("OpenClaw-Mac");
    expect("secret" in token).toBe(false);
    expect("tokenHash" in token).toBe(false);
    expect(JSON.stringify(token)).not.toContain(createdSecret);
  });

  it("⑤ authenticate：合法 secret 成功且更新 lastUsedAt；篡改字符失败", async () => {
    const { mcpTokenService } = await import("@/server/services/mcp-token-service");
    const { createOwnerContext } = await import("@/server/services/context");

    const good = await mcpTokenService.authenticate(createdSecret, createOwnerContext("UTC"));
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.principal.tokenId).toBe(createdId);
      expect(good.principal.scopes).toEqual(["read:diary", "read:fitness"]);
    }

    // lastUsedAt 已写入
    const { prisma } = await import("@/server/db/client");
    const row = await prisma.mcpApiToken.findUnique({ where: { id: createdId } });
    expect(row?.lastUsedAt).not.toBeNull();

    // 篡改一个字符 → UNAUTHENTICATED
    const tampered = `${createdSecret.slice(0, -1)}X`;
    const bad = await mcpTokenService.authenticate(tampered, createOwnerContext("UTC"));
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe("UNAUTHENTICATED");
    }
  });

  it("⑥ 过期 token → TOKEN_EXPIRED", async () => {
    const { mcpTokenService } = await import("@/server/services/mcp-token-service");
    const { createOwnerContext } = await import("@/server/services/context");
    const { prisma } = await import("@/server/db/client");

    const created = await mcpTokenService.create(
      { name: "Expiring", scopes: ["read:work"], expiresAt: new Date(Date.now() + 1000) },
      createOwnerContext("UTC"),
    );
    // 把过期时间改到过去（模拟已过期）
    await prisma.mcpApiToken.update({
      where: { id: created.token.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const result = await mcpTokenService.authenticate(created.secret, createOwnerContext("UTC"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TOKEN_EXPIRED");
    }
  });

  it("⑦ 撤销 → 立即 TOKEN_REVOKED；重复撤销 409；不存在 404", async () => {
    const { mcpTokenService } = await import("@/server/services/mcp-token-service");
    const { createOwnerContext } = await import("@/server/services/context");

    // 撤销前先通过路由验证管理面正常（动态路由的 ctx 带 params Promise）
    const revokeResponse = await tokenDelete(
      makeRequest("DELETE", `/api/settings/mcp-tokens/${createdId}`, { cookie: ownerSession }),
      { params: Promise.resolve({ id: createdId }) },
    );
    expect(revokeResponse.status).toBe(200);

    // 撤销后 authenticate 立即失败
    const result = await mcpTokenService.authenticate(createdSecret, createOwnerContext("UTC"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TOKEN_REVOKED");
    }

    // 重复撤销 → 409 CONFLICT
    const again = await tokenDelete(
      makeRequest("DELETE", `/api/settings/mcp-tokens/${createdId}`, { cookie: ownerSession }),
      { params: Promise.resolve({ id: createdId }) },
    );
    expect(again.status).toBe(409);

    // 不存在 → 404
    const missing = await tokenDelete(
      makeRequest("DELETE", "/api/settings/mcp-tokens/no-such-id", { cookie: ownerSession }),
      { params: Promise.resolve({ id: "no-such-id" }) },
    );
    expect(missing.status).toBe(404);
  });

  it("⑧ 过去时间 expiresAt → 400（服务层校验）", async () => {
    const response = await tokensPost(
      makeRequest("POST", "/api/settings/mcp-tokens", {
        body: {
          name: "Past",
          scopes: ["read:overview"],
          expiresAt: new Date(Date.now() - 3600_000).toISOString(),
        },
        cookie: ownerSession,
      }),
      undefined,
    );
    expect(response.status).toBe(400);
  });
});

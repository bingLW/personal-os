import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 认证路由层集成测试（T05 验收 9 条断言）。
 *
 * 隔离策略：在 `os.tmpdir()` 建临时库并跑 migration；**任何断言都不碰开发库**。
 * 由于 `src/lib/env.ts` 在模块加载时读取 `DATABASE_URL`，本文件必须在
 * `beforeAll` 里先把 `process.env.DATABASE_URL` 指向临时库，再**动态 import** 应用模块。
 */

const APP_ORIGIN = "http://localhost:3000";
const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";
const NEW_PASSWORD = "an-even-longer-password-2";

/** 开发库路径（用于证明测试没有写它）。 */
const DEV_DB_PATH = path.join(os.homedir(), ".personal-os-data", "personal-os.db");

type RouteHandler = (req: NextRequest, ctx: unknown) => Promise<Response>;

let tmpDir = "";
let setupPost: RouteHandler;
let loginPost: RouteHandler;
let logoutPost: RouteHandler;
let sessionGet: RouteHandler;
let changePasswordPost: RouteHandler;
let devDbMtimeBefore: number | null = null;

/** 构造 NextRequest（默认带上同源 Origin）。 */
function makeRequest(
  method: string,
  pathname: string,
  options: {
    body?: unknown;
    cookie?: string;
    /** 传 null 表示显式不带 Origin */
    origin?: string | null;
    ip?: string;
  } = {},
): NextRequest {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const origin = options.origin === undefined ? APP_ORIGIN : options.origin;
  if (origin !== null) {
    headers.set("origin", origin);
  }
  if (options.cookie !== undefined) {
    headers.set("cookie", `pos_session=${options.cookie}`);
  }
  if (options.ip !== undefined) {
    headers.set("x-forwarded-for", options.ip);
  }

  return new NextRequest(`${APP_ORIGIN}${pathname}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

/** 从响应中取出 `pos_session` 的 Cookie 值。 */
function extractSessionToken(response: Response): string {
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];

  const sessionCookie = setCookies.find((value) => value.startsWith("pos_session="));
  if (sessionCookie === undefined) {
    throw new Error(`响应中没有 pos_session Cookie: ${JSON.stringify(setCookies)}`);
  }
  const raw = sessionCookie.split(";")[0] ?? "";
  return raw.slice("pos_session=".length);
}

function sessionSetCookieHeader(response: Response): string {
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  return setCookies.find((value) => value.startsWith("pos_session=")) ?? "";
}

beforeAll(async () => {
  // 1) 记录开发库 mtime（若存在），测试结束后比对
  if (fs.existsSync(DEV_DB_PATH)) {
    devDbMtimeBefore = fs.statSync(DEV_DB_PATH).mtimeMs;
  }

  // 2) 建临时库 + migration
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-it-"));
  const dbPath = path.join(tmpDir, "test.db");
  const databaseUrl = `file:${dbPath}`;
  process.env["DATABASE_URL"] = databaseUrl;

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  // 3) 现在才 import 应用模块，确保单例 Prisma 指向临时库
  const setupModule = await import("@/app/api/auth/setup/route");
  const loginModule = await import("@/app/api/auth/login/route");
  const logoutModule = await import("@/app/api/auth/logout/route");
  const sessionModule = await import("@/app/api/auth/session/route");
  const changePasswordModule = await import("@/app/api/auth/change-password/route");

  setupPost = setupModule.POST as unknown as RouteHandler;
  loginPost = loginModule.POST as unknown as RouteHandler;
  logoutPost = logoutModule.POST as unknown as RouteHandler;
  sessionGet = sessionModule.GET as unknown as RouteHandler;
  changePasswordPost = changePasswordModule.POST as unknown as RouteHandler;
}, 180_000);

afterAll(async () => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("认证路由层（setup / login / logout / session / change-password）", () => {
  let ownerSession = "";
  let secondSession = "";

  it("① POST /api/auth/setup → 201 且 Set-Cookie 含 HttpOnly / SameSite=Lax / Path=/", async () => {
    const response = await setupPost(
      makeRequest("POST", "/api/auth/setup", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
      }),
      undefined,
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { data: { owner: { email: string } } };
    expect(body.data.owner.email).toBe(OWNER_EMAIL);

    const cookieHeader = sessionSetCookieHeader(response);
    expect(cookieHeader).toContain("pos_session=");
    expect(cookieHeader).toContain("HttpOnly");
    expect(cookieHeader).toContain("SameSite=Lax");
    expect(cookieHeader).toContain("Path=/");
    // 本地 http 环境不加 Secure（APP_URL 非 https）
    expect(cookieHeader).not.toContain("Secure");

    ownerSession = extractSessionToken(response);
    expect(ownerSession).toHaveLength(43);
  });

  it("② 再次 setup → 409 SETUP_CLOSED", async () => {
    const response = await setupPost(
      makeRequest("POST", "/api/auth/setup", {
        body: { email: "other@example.com", password: "another-long-password" },
      }),
      undefined,
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("SETUP_CLOSED");
  });

  it("③ 错误密码 5 次 → 第 6 次 429 且带 Retry-After", async () => {
    const ip = "198.51.100.7";
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await loginPost(
        makeRequest("POST", "/api/auth/login", {
          body: { email: OWNER_EMAIL, password: `wrong-password-${attempt}` },
          ip,
        }),
        undefined,
      );
      expect(response.status, `第 ${attempt} 次失败应为 401`).toBe(401);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("UNAUTHENTICATED");
    }

    const locked = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
        ip,
      }),
      undefined,
    );

    expect(locked.status).toBe(429);
    const retryAfter = locked.headers.get("retry-after");
    expect(retryAfter).not.toBeNull();
    expect(Number(retryAfter)).toBeGreaterThan(0);
    const body = (await locked.json()) as { code: string };
    expect(body.code).toBe("RATE_LIMITED");
  });

  it("④ 正确密码 → 200 + Set-Cookie", async () => {
    const response = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
        ip: "198.51.100.1",
      }),
      undefined,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { owner: { email: string } } };
    expect(body.data.owner.email).toBe(OWNER_EMAIL);
    ownerSession = extractSessionToken(response);
    expect(ownerSession).toHaveLength(43);
  });

  it("⑤ GET /api/auth/session 带 Cookie → 200；不带 → 401", async () => {
    const authorized = await sessionGet(
      makeRequest("GET", "/api/auth/session", { cookie: ownerSession }),
      undefined,
    );
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { data: { owner: { email: string } } };
    expect(body.data.owner.email).toBe(OWNER_EMAIL);

    const anonymous = await sessionGet(makeRequest("GET", "/api/auth/session"), undefined);
    expect(anonymous.status).toBe(401);
    const anonymousBody = (await anonymous.json()) as { code: string };
    expect(anonymousBody.code).toBe("UNAUTHENTICATED");
  });

  it("⑥ 伪造 Origin 的 POST → 403 FORBIDDEN", async () => {
    const response = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
        origin: "https://evil.com",
        ip: "198.51.100.9",
      }),
      undefined,
    );

    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("FORBIDDEN");
  });

  it("⑦ change-password 成功后其它会话失效、当前会话仍有效", async () => {
    // 另开一个会话（模拟另一台设备）
    const other = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
        ip: "198.51.100.2",
      }),
      undefined,
    );
    expect(other.status).toBe(200);
    secondSession = extractSessionToken(other);

    const before = await sessionGet(
      makeRequest("GET", "/api/auth/session", { cookie: secondSession }),
      undefined,
    );
    expect(before.status).toBe(200);

    const changed = await changePasswordPost(
      makeRequest("POST", "/api/auth/change-password", {
        body: { currentPassword: OWNER_PASSWORD, newPassword: NEW_PASSWORD },
        cookie: ownerSession,
        ip: "198.51.100.1",
      }),
      undefined,
    );
    expect(changed.status).toBe(204);

    const otherAfter = await sessionGet(
      makeRequest("GET", "/api/auth/session", { cookie: secondSession }),
      undefined,
    );
    expect(otherAfter.status, "其它会话应被撤销").toBe(401);

    const currentAfter = await sessionGet(
      makeRequest("GET", "/api/auth/session", { cookie: ownerSession }),
      undefined,
    );
    expect(currentAfter.status, "当前会话应仍有效").toBe(200);
  });

  it("⑦-b 改密后旧密码登录失败、新密码登录成功", async () => {
    const withOld = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
        ip: "198.51.100.3",
      }),
      undefined,
    );
    expect(withOld.status).toBe(401);

    const withNew = await loginPost(
      makeRequest("POST", "/api/auth/login", {
        body: { email: OWNER_EMAIL, password: NEW_PASSWORD },
        ip: "198.51.100.4",
      }),
      undefined,
    );
    expect(withNew.status).toBe(200);
  });

  it("⑧ POST /api/auth/logout 后原 Cookie 访问 session → 401", async () => {
    const loggedOut = await logoutPost(
      makeRequest("POST", "/api/auth/logout", { cookie: ownerSession }),
      undefined,
    );
    expect(loggedOut.status).toBe(204);
    const cleared = sessionSetCookieHeader(loggedOut);
    expect(cleared).toContain("Max-Age=0");

    const afterLogout = await sessionGet(
      makeRequest("GET", "/api/auth/session", { cookie: ownerSession }),
      undefined,
    );
    expect(afterLogout.status).toBe(401);
  });

  it("⑨ 开发库未被触碰（证明用的是临时库）", () => {
    if (devDbMtimeBefore === null) {
      // 开发库不存在（未执行过 db:migrate），无需比对
      expect(fs.existsSync(DEV_DB_PATH)).toBe(false);
      return;
    }
    expect(fs.statSync(DEV_DB_PATH).mtimeMs).toBe(devDbMtimeBefore);
  });
});

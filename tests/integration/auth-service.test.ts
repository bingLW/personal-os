import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 服务层集成测试（T04 验收 ②：`createOwner` 两次，第二次抛 `SETUP_CLOSED`）。
 *
 * 不经过 HTTP，直接调用 `authService`，证明服务层自洽。
 */

let tmpDir = "";
let authServiceModule: typeof import("@/server/services/auth-service");

const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "a-very-long-password-1";

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-svc-"));
  const databaseUrl = `file:${path.join(tmpDir, "test.db")}`;
  process.env["DATABASE_URL"] = databaseUrl;

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  authServiceModule = await import("@/server/services/auth-service");
}, 180_000);

afterAll(() => {
  if (tmpDir !== "") {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("authService 服务层", () => {
  it("初始状态下 isSetupRequired() === true", async () => {
    await expect(authServiceModule.authService.isSetupRequired()).resolves.toBe(true);
  });

  it("createOwner 首次成功，返回可用会话 token", async () => {
    const result = await authServiceModule.authService.createOwner({
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
    });

    expect(result.owner.email).toBe(OWNER_EMAIL);
    expect(result.sessionToken).toHaveLength(43);
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());

    await expect(authServiceModule.authService.isSetupRequired()).resolves.toBe(false);
  });

  it("createOwner 第二次抛 SETUP_CLOSED", async () => {
    try {
      await authServiceModule.authService.createOwner({
        email: "second@example.com",
        password: "another-long-password",
      });
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      const code = (error as { code?: unknown }).code;
      expect(code).toBe("SETUP_CLOSED");
      const status = (error as { status?: unknown }).status;
      expect(status).toBe(409);
    }
  });

  it("validate() 能校验会话并返回 owner", async () => {
    const login = await authServiceModule.authService.login({
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      ip: "198.51.100.1",
    });

    const validated = await authServiceModule.authService.validate(login.sessionToken);
    expect(validated).not.toBeNull();
    expect(validated?.owner.email).toBe(OWNER_EMAIL);
    expect(validated?.sessionId).toBe(login.owner.sessionId);
  });

  it("validate() 对随机 token 返回 null", async () => {
    const validated = await authServiceModule.authService.validate("x".repeat(43));
    expect(validated).toBeNull();
  });

  it("密码策略在服务层生效（<12 字符被拒）", async () => {
    await expect(
      authServiceModule.authService.login({
        email: OWNER_EMAIL,
        password: "short",
        ip: "198.51.100.5",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

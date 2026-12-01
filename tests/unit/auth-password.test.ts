import { describe, expect, it } from "vitest";
import {
  ARGON2_OPTIONS,
  assertPasswordPolicy,
  hashPassword,
  verifyPassword,
} from "@/server/auth/password";
import { AppError } from "@/lib/errors/app-error";

const EMAIL = "owner@example.com";
const GOOD_PASSWORD = "correct-horse-battery-staple";

describe("Argon2id 密码哈希", () => {
  it("同一密码两次哈希结果不同（随机 salt），但都能校验通过", async () => {
    const first = await hashPassword(GOOD_PASSWORD);
    const second = await hashPassword(GOOD_PASSWORD);

    expect(first).not.toBe(second);
    expect(first.startsWith("$argon2id$")).toBe(true);
    expect(second.startsWith("$argon2id$")).toBe(true);

    await expect(verifyPassword(first, GOOD_PASSWORD)).resolves.toBe(true);
    await expect(verifyPassword(second, GOOD_PASSWORD)).resolves.toBe(true);
  });

  it("哈希串内嵌 OWASP 参数（m=19456,t=2,p=1）", async () => {
    const hashed = await hashPassword(GOOD_PASSWORD);
    expect(hashed).toContain("m=19456");
    expect(hashed).toContain("t=2");
    expect(hashed).toContain("p=1");
    expect(ARGON2_OPTIONS.memoryCost).toBe(19456);
    expect(ARGON2_OPTIONS.timeCost).toBe(2);
    expect(ARGON2_OPTIONS.parallelism).toBe(1);
  });

  it("错误密码返回 false", async () => {
    const hashed = await hashPassword(GOOD_PASSWORD);
    await expect(verifyPassword(hashed, "wrong-password-123456")).resolves.toBe(false);
  });

  it("损坏的哈希串返回 false 而不抛错", async () => {
    await expect(verifyPassword("not-a-phc-string", GOOD_PASSWORD)).resolves.toBe(false);
    await expect(verifyPassword("$argon2id$v=19$broken", GOOD_PASSWORD)).resolves.toBe(false);
    await expect(verifyPassword("", GOOD_PASSWORD)).resolves.toBe(false);
    await expect(verifyPassword("$argon2id$v=19$m=19456,t=2,p=1$abc$def", "")).resolves.toBe(false);
  });
});

describe("密码策略", () => {
  it("合规密码不抛错", () => {
    expect(() => assertPasswordPolicy(GOOD_PASSWORD, EMAIL)).not.toThrow();
    expect(() => assertPasswordPolicy("x".repeat(12), EMAIL)).not.toThrow();
    expect(() => assertPasswordPolicy("x".repeat(128), EMAIL)).not.toThrow();
  });

  it("少于 12 字符被拒绝（VALIDATION_FAILED）", () => {
    try {
      assertPasswordPolicy("short-11chr", EMAIL);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe("VALIDATION_FAILED");
      expect(appError.status).toBe(400);
      expect(JSON.stringify(appError.details)).toContain("至少 12 个字符");
    }
  });

  it("超过 128 字符被拒绝", () => {
    expect(() => assertPasswordPolicy("x".repeat(129), EMAIL)).toThrow(AppError);
  });

  it("全空白被拒绝", () => {
    expect(() => assertPasswordPolicy(" ".repeat(20), EMAIL)).toThrow(AppError);
  });

  it("密码与邮箱相同（忽略大小写）被拒绝", () => {
    expect(() => assertPasswordPolicy(EMAIL, EMAIL)).toThrow(AppError);
    expect(() => assertPasswordPolicy(EMAIL.toUpperCase(), EMAIL)).toThrow(AppError);
  });
});

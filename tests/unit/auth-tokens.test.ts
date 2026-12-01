import { describe, expect, it } from "vitest";
import {
  generateSessionToken,
  getClientIp,
  hashSessionToken,
  sha256Hex,
} from "@/server/auth/tokens";

describe("会话 token 生成", () => {
  it("长度为 43 字符（32 字节 base64url）", () => {
    const token = generateSessionToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("两次生成不相同（高熵随机）", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateSessionToken()));
    expect(tokens.size).toBe(50);
  });
});

describe("token 摘要", () => {
  it("hashSessionToken 稳定：同一 token 永远得到同一结果", () => {
    const token = "fixed-token-for-test";
    const first = hashSessionToken(token);
    const second = hashSessionToken(token);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashSessionToken 不可逆：不同 token 得到不同摘要，且摘要不含原文", () => {
    const a = hashSessionToken("token-a");
    const b = hashSessionToken("token-b");
    expect(a).not.toBe(b);
    expect(a).not.toContain("token-a");
    // HMAC 摘要与裸 SHA256 不同（证明用了密钥）
    expect(a).not.toBe(sha256Hex("token-a"));
  });

  it("sha256Hex 输出 64 位小写十六进制且稳定", () => {
    expect(sha256Hex("hello")).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
    expect(sha256Hex("owner@example.com")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("getClientIp", () => {
  it("取 x-forwarded-for 首段", () => {
    const req = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" },
    });
    expect(getClientIp(req)).toBe("203.0.113.7");
  });

  it("无 x-forwarded-for 时返回 local", () => {
    const req = new Request("http://localhost/");
    expect(getClientIp(req)).toBe("local");
  });

  it("x-forwarded-for 为空串时返回 local", () => {
    const req = new Request("http://localhost/", { headers: { "x-forwarded-for": "  " } });
    expect(getClientIp(req)).toBe("local");
  });
});

import { describe, expect, it } from "vitest";
import { serverEnv } from "@/lib/env";
import { MCP_ERROR_CODES, MCP_ERROR_STATUS, mcpError } from "@/modules/mcp/error-codes";
import { createMcpTokenInputSchema } from "@/modules/mcp/schemas";
import { MCP_SCOPES, parseScopes, parseScopesJson, serializeScopes } from "@/modules/mcp/scopes";
import {
  MCP_TOKEN_LENGTH,
  generateMcpToken,
  hashMcpToken,
  isPlausibleMcpToken,
  tokenPrefixOf,
} from "@/modules/mcp/token";

describe("MCP Token 生成与摘要", () => {
  it("生成格式：pos_mcp_ 前缀 + 43 字符 base64url，共 51 字符", () => {
    for (let i = 0; i < 20; i += 1) {
      const token = generateMcpToken();
      expect(token).toHaveLength(MCP_TOKEN_LENGTH);
      expect(token.startsWith("pos_mcp_")).toBe(true);
      expect(isPlausibleMcpToken(token)).toBe(true);
    }
  });

  it("两个 token 几乎不可能相同（100 次全互异）", () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generateMcpToken()));
    expect(tokens.size).toBe(100);
  });

  it("HMAC 可复现：同 key 同输入同输出；不同 key 不同输出", () => {
    const token = generateMcpToken();
    const hashA = hashMcpToken(token, "secret-a");
    expect(hashMcpToken(token, "secret-a")).toBe(hashA);
    expect(hashMcpToken(token, "secret-b")).not.toBe(hashA);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
  });

  it("prefix 提取：pos_mcp_ + 4 字符；非法输入回落到纯前缀", () => {
    const token = generateMcpToken();
    const prefix = tokenPrefixOf(token);
    expect(prefix).toHaveLength("pos_mcp_".length + 4);
    expect(token.startsWith(prefix)).toBe(true);
    // prefix 不足以还原完整 token
    expect(prefix).not.toBe(token);
    expect(tokenPrefixOf("not-a-mcp-token")).toBe("pos_mcp_");
  });

  it("形态校验拒绝错误长度 / 前缀 / 字符集", () => {
    expect(isPlausibleMcpToken("pos_mcp_short")).toBe(false);
    expect(isPlausibleMcpToken(`pos_mcp_${"a".repeat(42)}`)).toBe(false);
    expect(isPlausibleMcpToken(`pos_mcp_${"a".repeat(43)}`)).toBe(true);
    expect(isPlausibleMcp_token_invalidCharset()).toBe(false);
  });
});

/** base64url 不含 `+` `/` `=`：构造一个含 `+` 的伪 token。 */
function isPlausibleMcp_token_invalidCharset(): boolean {
  const randomPart = `${"a".repeat(41)}+`; // 43 字符但含非 base64url 字符
  return isPlausibleMcpToken(`pos_mcp_${randomPart}`);
}

describe("MCP Scope 解析", () => {
  it("8 个只读 scope，全部 read:* 前缀", () => {
    expect(MCP_SCOPES).toHaveLength(8);
    for (const scope of MCP_SCOPES) {
      expect(scope.startsWith("read:")).toBe(true);
    }
  });

  it("parseScopes 接受合法数组并去重保序", () => {
    const result = parseScopes(["read:diary", "read:work", "read:diary"]);
    expect(result).toEqual(["read:diary", "read:work"]);
  });

  it("parseScopes 拒绝空数组 / 非法值 / 非数组", () => {
    expect(parseScopes([])).toBeNull();
    expect(parseScopes(["read:admin"])).toBeNull();
    expect(parseScopes("read:work")).toBeNull();
    expect(parseScopes(null)).toBeNull();
  });

  it("parseScopesJson 处理 JSON 字符串，损坏 JSON 返回 null", () => {
    expect(parseScopesJson('["read:diary"]')).toEqual(["read:diary"]);
    expect(parseScopesJson("{broken")).toBeNull();
    expect(parseScopesJson("[]")).toBeNull();
  });

  it("serializeScopes 往返稳定且去重", () => {
    const json = serializeScopes(["read:work", "read:work", "read:fitness"]);
    expect(json).toBe('["read:work","read:fitness"]');
    expect(parseScopesJson(json)).toEqual(["read:work", "read:fitness"]);
  });
});

describe("MCP 错误码", () => {
  it("12 个错误码全部有 HTTP 状态与文案", () => {
    expect(MCP_ERROR_CODES).toHaveLength(12);
    for (const code of MCP_ERROR_CODES) {
      expect(MCP_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(mcpError(code).message.length).toBeGreaterThan(0);
    }
  });

  it("状态映射符合预期档位", () => {
    expect(MCP_ERROR_STATUS.UNAUTHENTICATED).toBe(401);
    expect(MCP_ERROR_STATUS.TOKEN_EXPIRED).toBe(401);
    expect(MCP_ERROR_STATUS.TOKEN_REVOKED).toBe(401);
    expect(MCP_ERROR_STATUS.FORBIDDEN_SCOPE).toBe(403);
    expect(MCP_ERROR_STATUS.RATE_LIMITED).toBe(429);
    expect(MCP_ERROR_STATUS.INTERNAL_ERROR).toBe(500);
  });
});

describe("createMcpTokenInputSchema", () => {
  const valid = { name: "OpenClaw-Mac", scopes: ["read:diary", "read:fitness"] };

  it("接受合法输入并把 expiresAt 转成 Date", () => {
    const result = createMcpTokenInputSchema.parse({
      ...valid,
      expiresAt: "2027-01-01T00:00:00.000Z",
    });
    expect(result.expiresAt).toBeInstanceOf(Date);
    expect(result.scopes).toEqual(["read:diary", "read:fitness"]);
  });

  it("拒绝空名 / 超长名 / 空 scopes / 非法 scope / 未知字段 / 坏日期", () => {
    expect(createMcpTokenInputSchema.safeParse({ ...valid, name: "" }).success).toBe(false);
    expect(
      createMcpTokenInputSchema.safeParse({ ...valid, name: "x".repeat(51) }).success,
    ).toBe(false);
    expect(createMcpTokenInputSchema.safeParse({ ...valid, scopes: [] }).success).toBe(false);
    expect(
      createMcpTokenInputSchema.safeParse({ ...valid, scopes: ["write:all"] }).success,
    ).toBe(false);
    expect(
      createMcpTokenInputSchema.safeParse({ ...valid, extra: 1 }).success,
    ).toBe(false);
    expect(
      createMcpTokenInputSchema.safeParse({ ...valid, expiresAt: "not-a-date" }).success,
    ).toBe(false);
  });

  it("name 前后空白被裁剪", () => {
    const result = createMcpTokenInputSchema.parse({ ...valid, name: "  WorkBuddy  " });
    expect(result.name).toBe("WorkBuddy");
  });
});

describe("AUTH_SECRET 可用性（hashMcpToken 依赖）", () => {
  it("测试环境提供合法 secret", () => {
    expect(serverEnv.AUTH_SECRET.length).toBeGreaterThanOrEqual(32);
  });
});

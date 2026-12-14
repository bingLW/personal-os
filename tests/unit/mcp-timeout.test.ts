import { describe, expect, it } from "vitest";
import { McpTimeoutError, withMcpTimeout } from "@/server/mcp/timeout";

/**
 * withMcpTimeout 单元测试（Phase F 规格 §6：超时确定性验证打 fake 慢 promise，
 * 不为测试改真实工具——集成层只验配置读取，超时语义在这里钉死）。
 */

describe("withMcpTimeout", () => {
  it("超时抛 McpTimeoutError 且带超时毫秒数", async () => {
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => resolve("late"), 50);
    });
    await expect(withMcpTimeout(() => slow, 10)).rejects.toThrow(McpTimeoutError);
    try {
      await withMcpTimeout(() => new Promise<string>(() => {}), 10);
    } catch (error) {
      const timeout = error as McpTimeoutError;
      expect(timeout.timeoutMs).toBe(10);
      expect(timeout.message).toContain("10");
    }
  });

  it("按时完成返回原值，不抛", async () => {
    const fast = Promise.resolve("done");
    await expect(withMcpTimeout(() => fast, 1000)).resolves.toBe("done");
  });

  it("底层 promise 被拒绝时透传原始错误（不是超时错误）", async () => {
    const failing = Promise.reject(new Error("service down"));
    await expect(withMcpTimeout(() => failing, 1000)).rejects.toThrow("service down");
  });

  it("超时后底层 promise 继续跑完也不影响结果（不取消底层）", async () => {
    let settled = false;
    const slow = new Promise<string>((resolve) => {
      setTimeout(() => {
        settled = true;
        resolve("late");
      }, 30);
    });
    await expect(withMcpTimeout(() => slow, 5)).rejects.toThrow(McpTimeoutError);
    // 底层未完成是允许的——withMcpTimeout 不取消底层查询（部署文档同语义）
    void settled;
  });
});

describe("McpTimeoutError 形态", () => {
  it("name 与 message 可识别，供审计与 JSON-RPC 层使用", () => {
    const error = new McpTimeoutError(15000);
    expect(error.name).toBe("McpTimeoutError");
    expect(error.message).toContain("15000");
  });
});

describe("audit 模块导出形态（防止误删导出的回归）", () => {
  it("writeMcpAudit / newMcpRequestId / extractMcpClientName 保持导出", async () => {
    const auditModule = await import("@/server/mcp/audit");
    expect(typeof auditModule.writeMcpAudit).toBe("function");
    expect(typeof auditModule.newMcpRequestId).toBe("function");
    expect(typeof auditModule.extractMcpClientName).toBe("function");
  });
});

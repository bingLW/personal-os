import { describe, expect, it } from "vitest";
import { resolveAiConfig, toAiStatus } from "@/server/ai/config";

const BASE = {
  AI_ENABLED: "true",
  AI_BASE_URL: "https://api.example.com/v1",
  AI_API_KEY: "sk-test-secret",
  AI_MODEL: "test-model",
  AI_TIMEOUT_MS: 20000,
};

describe("resolveAiConfig", () => {
  it("默认关闭：AI_ENABLED 缺省或非 true", () => {
    expect(resolveAiConfig({})).toEqual({ enabled: false, reason: "disabled" });
    expect(resolveAiConfig({ ...BASE, AI_ENABLED: "false" })).toEqual({
      enabled: false,
      reason: "disabled",
    });
  });

  it("开启但缺字段 → unconfigured 且列出变量名（不抛错）", () => {
    const config = resolveAiConfig({ AI_ENABLED: "true", AI_BASE_URL: "", AI_API_KEY: "  " });
    expect(config).toEqual({
      enabled: false,
      reason: "unconfigured",
      missing: ["AI_BASE_URL", "AI_API_KEY", "AI_MODEL"],
    });
  });

  it("合法 https 配置 → ready，末尾斜杠被去掉", () => {
    expect(resolveAiConfig({ ...BASE, AI_BASE_URL: "https://api.example.com/v1///" })).toEqual({
      enabled: true,
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-test-secret",
      model: "test-model",
      timeoutMs: 20000,
    });
  });

  it("http 仅放行 localhost / 127.0.0.1；其它 http 视为非法", () => {
    expect(resolveAiConfig({ ...BASE, AI_BASE_URL: "http://localhost:8080/v1" })).toMatchObject({
      enabled: true,
      baseUrl: "http://localhost:8080/v1",
    });
    expect(resolveAiConfig({ ...BASE, AI_BASE_URL: "http://127.0.0.1:8080/v1" })).toMatchObject({
      enabled: true,
    });
    expect(resolveAiConfig({ ...BASE, AI_BASE_URL: "http://api.example.com/v1" })).toMatchObject({
      enabled: false,
      reason: "invalid",
    });
  });

  it("非法 URL / 超时越界 → invalid", () => {
    expect(resolveAiConfig({ ...BASE, AI_BASE_URL: "not-a-url" })).toMatchObject({
      enabled: false,
      reason: "invalid",
    });
    expect(resolveAiConfig({ ...BASE, AI_TIMEOUT_MS: 999 })).toMatchObject({
      enabled: false,
      reason: "invalid",
    });
    expect(resolveAiConfig({ ...BASE, AI_TIMEOUT_MS: 120001 })).toMatchObject({
      enabled: false,
      reason: "invalid",
    });
    expect(resolveAiConfig({ ...BASE, AI_TIMEOUT_MS: "abc" })).toMatchObject({
      enabled: false,
      reason: "invalid",
    });
  });

  it("缺省超时使用 20000", () => {
    expect(resolveAiConfig({ ...BASE, AI_TIMEOUT_MS: "" })).toMatchObject({
      enabled: true,
      timeoutMs: 20000,
    });
  });
});

describe("toAiStatus", () => {
  it("ready 状态只暴露 host，不暴露 key", () => {
    const status = toAiStatus(resolveAiConfig(BASE));
    expect(status).toMatchObject({
      enabled: true,
      ready: true,
      model: "test-model",
      baseUrlHost: "api.example.com",
      timeoutMs: 20000,
    });
    expect(JSON.stringify(status)).not.toContain("sk-test-secret");
    expect(status).not.toHaveProperty("apiKey");
  });

  it("关闭 / 未配置 / 非法各自的公开状态", () => {
    expect(toAiStatus(resolveAiConfig({}))).toMatchObject({
      enabled: false,
      ready: false,
      reason: "disabled",
    });
    expect(
      toAiStatus(resolveAiConfig({ AI_ENABLED: "true", AI_MODEL: "m" })),
    ).toMatchObject({
      enabled: true,
      ready: false,
      reason: "unconfigured",
      missing: ["AI_BASE_URL", "AI_API_KEY"],
    });
    const invalid = toAiStatus(
      resolveAiConfig({ ...BASE, AI_BASE_URL: "http://api.example.com" }),
    );
    expect(invalid).toMatchObject({ enabled: true, ready: false, reason: "invalid" });
    expect(invalid.message).toContain("https://");
  });
});

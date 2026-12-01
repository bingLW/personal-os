import { describe, expect, it } from "vitest";

describe("工程脚手架", () => {
  it("vitest 可运行且基础断言可用", () => {
    expect(1 + 1).toBe(2);
  });

  it("Node 运行时版本满足 engines 要求（>= 22.13.0）", () => {
    const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
    expect(major).toBeGreaterThanOrEqual(22);
    if (major === 22) {
      expect(minor).toBeGreaterThanOrEqual(13);
    }
  });
});

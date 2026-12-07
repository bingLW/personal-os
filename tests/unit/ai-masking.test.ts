import { describe, expect, it } from "vitest";
import { MASK_TOKEN, maskObject, maskText } from "@/server/ai/masking";

describe("maskText", () => {
  it("邮箱 / 手机号 / 身份证 / IP 被替换并计数", () => {
    const result = maskText("联系 zhang.san@example.com，手机 13812345678，IP 192.168.1.10");
    expect(result.value).not.toContain("zhang.san@example.com");
    expect(result.value).not.toContain("13812345678");
    expect(result.value).not.toContain("192.168.1.10");
    expect(result.value).toContain(MASK_TOKEN);
    expect(result.maskedCount).toBe(3);
  });

  it("18 位身份证与 16–19 位卡号被替换", () => {
    const result = maskText("身份证 11010519491231002X，卡号 6222021234567890123");
    expect(result.value).not.toContain("11010519491231002X");
    expect(result.value).not.toContain("6222021234567890123");
    expect(result.maskedCount).toBe(2);
  });

  it("URL userinfo 与 key=value 敏感键被替换", () => {
    const result = maskText("仓库 https://user:pass@example.com/repo ，token=abc123");
    expect(result.value).not.toContain("user:pass");
    expect(result.value).not.toContain("abc123");
    expect(result.value).toContain(MASK_TOKEN);
    expect(result.maskedCount).toBe(2);
  });

  it("32 位以上长 token 被替换", () => {
    const token = "a".repeat(40);
    const result = maskText(`key ${token} end`);
    expect(result.value).not.toContain(token);
    expect(result.maskedCount).toBe(1);
  });

  it("普通中文与短数字不受影响", () => {
    const input = "今天完成了 3 个任务，复盘写完了，跑了 5 公里。";
    const result = maskText(input);
    expect(result.value).toBe(input);
    expect(result.maskedCount).toBe(0);
  });

  it("空字符串安全", () => {
    expect(maskText("")).toEqual({ value: "", maskedCount: 0 });
  });
});

describe("maskObject", () => {
  it("递归处理字符串并累计计数，保持对象结构", () => {
    const result = maskObject({
      note: "发到 a@b.com",
      count: 2,
      nested: { phone: "13900001111", list: ["ok", "13812345678"] },
    });
    expect(result.maskedCount).toBe(3);
    expect(result.value).toEqual({
      note: `发到 ${MASK_TOKEN}`,
      count: 2,
      nested: { phone: MASK_TOKEN, list: ["ok", MASK_TOKEN] },
    });
  });

  it("非字符串原始值原样返回", () => {
    expect(maskObject(42)).toEqual({ value: 42, maskedCount: 0 });
    expect(maskObject(null)).toEqual({ value: null, maskedCount: 0 });
    expect(maskObject(true)).toEqual({ value: true, maskedCount: 0 });
  });
});

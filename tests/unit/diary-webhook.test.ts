import { describe, expect, it } from "vitest";
import {
  classifyWebhookActivity,
  computeWebhookSignature,
  decodeWebhookSecret,
  parseWebhookPayload,
  verifyWebhookSignature,
  WEBHOOK_TOLERANCE_SECONDS,
} from "@/server/diary/webhook";

const SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
const NOW = 1_800_000_000;

function sign(body: string, id = "msg_1", timestamp = String(NOW)): string {
  const signature = computeWebhookSignature(SECRET, id, timestamp, body);
  if (signature === null) {
    throw new Error("signature failed");
  }
  return `v1,${signature}`;
}

describe("Memos Webhook 验签", () => {
  it("合法签名通过", () => {
    const body = JSON.stringify({ activityType: "memo.created", memo: { name: "memos/a" } });
    expect(
      verifyWebhookSignature({
        rawBody: body,
        webhookId: "msg_1",
        timestamp: String(NOW),
        signatureHeader: sign(body),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: true });
  });

  it("body 被篡改或签名错误都拒绝", () => {
    const body = '{"a":1}';
    expect(
      verifyWebhookSignature({
        rawBody: '{"a":2}',
        webhookId: "msg_1",
        timestamp: String(NOW),
        signatureHeader: sign(body),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: false, reason: "signature" });
    expect(
      verifyWebhookSignature({
        rawBody: body,
        webhookId: "msg_1",
        timestamp: String(NOW),
        signatureHeader: "v1,AAAA",
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: false, reason: "signature" });
  });

  it("时间戳超出容忍窗口拒绝", () => {
    const body = "{}";
    expect(
      verifyWebhookSignature({
        rawBody: body,
        webhookId: "msg_1",
        timestamp: String(NOW - WEBHOOK_TOLERANCE_SECONDS - 1),
        signatureHeader: sign(body, "msg_1", String(NOW - WEBHOOK_TOLERANCE_SECONDS - 1)),
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: false, reason: "timestamp" });
  });

  it("支持多个 v1 签名，只要有一个匹配即可", () => {
    const body = "{}";
    expect(
      verifyWebhookSignature({
        rawBody: body,
        webhookId: "msg_1",
        timestamp: String(NOW),
        signatureHeader: `v1,AAAA ${sign(body)} v2,BBBB`,
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: true });
  });

  it("缺少头或 secret 时拒绝", () => {
    expect(
      verifyWebhookSignature({
        rawBody: "{}",
        webhookId: null,
        timestamp: String(NOW),
        signatureHeader: "v1,AAAA",
        secret: SECRET,
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: false, reason: "signature" });
    expect(
      verifyWebhookSignature({
        rawBody: "{}",
        webhookId: "msg_1",
        timestamp: String(NOW),
        signatureHeader: "v1,AAAA",
        secret: "",
        nowSeconds: NOW,
      }),
    ).toEqual({ ok: false, reason: "signature" });
  });

  it("decodeWebhookSecret 兼容无前缀与空值", () => {
    expect(decodeWebhookSecret(SECRET)?.length).toBe(32);
    expect(decodeWebhookSecret(`whsec_`)).toBeNull();
    expect(decodeWebhookSecret("")).toBeNull();
  });
});

describe("Webhook 负载与分类", () => {
  it("解析 activityType 与 memo.name", () => {
    expect(
      parseWebhookPayload({ activityType: "memo.updated", memo: { name: "memos/a" } }),
    ).toEqual({ activityType: "memo.updated", memosName: "memos/a" });
    expect(parseWebhookPayload({ activityType: "memo.updated" })).toBeNull();
    expect(parseWebhookPayload(null)).toBeNull();
  });

  it("创建/更新/撤回映射 upsert，删除 delete，评论 ignore", () => {
    expect(classifyWebhookActivity("memo.created")).toBe("upsert");
    expect(classifyWebhookActivity("memo.updated")).toBe("upsert");
    expect(classifyWebhookActivity("memo.undeleted")).toBe("upsert");
    expect(classifyWebhookActivity("memo.deleted")).toBe("delete");
    expect(classifyWebhookActivity("memo.comment.created")).toBe("ignore");
    expect(classifyWebhookActivity("user.updated")).toBe("ignore");
  });
});

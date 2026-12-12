import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Standard Webhooks 验签（纯函数）。
 *
 * 签名原文：`webhook-id.webhook-timestamp.rawBody`；HMAC-SHA256 后 Base64。
 * secret 形如 `whsec_<base64>`，验证前去掉前缀并 Base64 解码。
 *
 * 必须先读原始 body bytes 再验签，禁止 parse 后重新 stringify。
 */

export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export type WebhookVerifyInput = {
  rawBody: Buffer | string;
  webhookId: string | null;
  timestamp: string | null;
  signatureHeader: string | null;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
};

export type WebhookVerifyResult =
  | { ok: true }
  | { ok: false; reason: "signature" | "timestamp" };

export function decodeWebhookSecret(secret: string): Buffer | null {
  const raw = secret.trim();
  if (raw === "") {
    return null;
  }
  const withoutPrefix = raw.startsWith("whsec_") ? raw.slice("whsec_".length) : raw;
  try {
    const key = Buffer.from(withoutPrefix, "base64");
    return key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

function extractV1Signatures(header: string): string[] {
  const parts = header.split(/\s+/).filter((part) => part !== "");
  const signatures: string[] = [];
  for (const part of parts) {
    const comma = part.indexOf(",");
    if (comma === -1) {
      continue;
    }
    const version = part.slice(0, comma);
    const value = part.slice(comma + 1);
    if (version === "v1" && value !== "") {
      signatures.push(value);
    }
  }
  return signatures;
}

export function computeWebhookSignature(
  secret: string,
  webhookId: string,
  timestamp: string,
  rawBody: Buffer | string,
): string | null {
  const key = decodeWebhookSecret(secret);
  if (key === null) {
    return null;
  }
  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  return createHmac("sha256", key)
    .update(Buffer.from(`${webhookId}.${timestamp}.`, "utf8"))
    .update(body)
    .digest("base64");
}

function constantTimeEqualBase64(left: string, right: string): boolean {
  let leftBuffer: Buffer;
  let rightBuffer: Buffer;
  try {
    leftBuffer = Buffer.from(left, "base64");
    rightBuffer = Buffer.from(right, "base64");
  } catch {
    return false;
  }
  if (leftBuffer.length === 0 || leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function verifyWebhookSignature(input: WebhookVerifyInput): WebhookVerifyResult {
  const { webhookId, timestamp, signatureHeader, rawBody, secret } = input;
  if (webhookId === null || timestamp === null || signatureHeader === null || secret === "") {
    return { ok: false, reason: "signature" };
  }

  const timestampSeconds = Number(timestamp);
  if (!Number.isInteger(timestampSeconds) || timestampSeconds <= 0) {
    return { ok: false, reason: "timestamp" };
  }
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;
  if (Math.abs(nowSeconds - timestampSeconds) > tolerance) {
    return { ok: false, reason: "timestamp" };
  }

  const expected = computeWebhookSignature(secret, webhookId, timestamp, rawBody);
  if (expected === null) {
    return { ok: false, reason: "signature" };
  }

  const candidates = extractV1Signatures(signatureHeader);
  const matched = candidates.some((candidate) => constantTimeEqualBase64(candidate, expected));
  return matched ? { ok: true } : { ok: false, reason: "signature" };
}

export type WebhookPayload = {
  activityType: string;
  memosName: string;
};

export function parseWebhookPayload(value: unknown): WebhookPayload | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const object = value as Record<string, unknown>;
  const activityType = typeof object.activityType === "string" ? object.activityType : null;
  const memo = typeof object.memo === "object" && object.memo !== null
    ? (object.memo as Record<string, unknown>)
    : null;
  const memosName = memo !== null && typeof memo.name === "string" ? memo.name : null;
  if (activityType === null || memosName === null || memosName.trim() === "") {
    return null;
  }
  return { activityType, memosName };
}

export type WebhookAction = "upsert" | "delete" | "ignore";

export function classifyWebhookActivity(activityType: string): WebhookAction {
  const normalized = activityType.toLowerCase();
  if (!normalized.startsWith("memo.")) {
    return "ignore";
  }
  if (normalized.includes("comment")) {
    return "ignore";
  }
  // 用后缀精确匹配，避免 memo.undeleted（恢复）被 includes("deleted") 误判为删除。
  if (normalized.endsWith(".deleted") || normalized.endsWith(".delete")) {
    return "delete";
  }
  if (
    normalized.endsWith(".created") ||
    normalized.endsWith(".updated") ||
    normalized.endsWith(".undeleted")
  ) {
    return "upsert";
  }
  return "ignore";
}

import { AppError } from "@/lib/errors/app-error";
import { createRouteHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { serverEnv } from "@/lib/env";
import {
  createServiceContext,
} from "@/server/services/context";
import { memosConfigFromEnv } from "@/server/diary/memos-config";
import { createDiarySyncService } from "@/server/diary/sync-service";
import {
  parseWebhookPayload,
  verifyWebhookSignature,
} from "@/server/diary/webhook";

/**
 * POST /api/diary/webhook/memos — 接收 Memos Webhook。
 *
 * 安全约束：
 * - 不走 Cookie 会话，只认 Standard Webhooks HMAC；
 * - 必须先读原始 body 再验签，禁止 parse 后重新序列化；
 * - 验签失败 401、时间戳过期 400；重复事件按幂等返回 2xx。
 */
export const POST = createRouteHandler(async (req) => {
  const config = memosConfigFromEnv();
  if (!config.webhookConfigured) {
    throw new AppError("MEMOS_UNCONFIGURED", "Memos Webhook 密钥未配置");
  }

  const rawBody = Buffer.from(await req.arrayBuffer());
  const webhookId = req.headers.get("webhook-id");
  const verified = verifyWebhookSignature({
    rawBody,
    webhookId,
    timestamp: req.headers.get("webhook-timestamp"),
    signatureHeader: req.headers.get("webhook-signature"),
    secret: config.webhookSecret,
  });
  if (!verified.ok) {
    if (verified.reason === "timestamp") {
      throw new AppError("WEBHOOK_TIMESTAMP_EXPIRED", "Webhook 时间戳已过期");
    }
    throw new AppError("WEBHOOK_SIGNATURE_INVALID", "Webhook 签名校验失败");
  }
  if (webhookId === null) {
    throw new AppError("WEBHOOK_SIGNATURE_INVALID", "Webhook 缺少 webhook-id");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody.toString("utf8")) as unknown;
  } catch {
    throw AppError.validation("Webhook 负载必须是合法 JSON");
  }
  const payload = parseWebhookPayload(parsed);
  if (payload === null) {
    throw AppError.validation("Webhook 负载缺少 activityType 或 memo.name");
  }

  const service = createDiarySyncService({ config });
  const context = createServiceContext({
    timeZone: serverEnv.DEFAULT_TIMEZONE,
    actor: "SYSTEM",
  });
  const result = await service.processWebhook(
    {
      webhookId,
      activityType: payload.activityType,
      memosName: payload.memosName,
    },
    context,
  );
  return ok(result);
});

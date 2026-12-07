import "server-only";
import type { z } from "zod";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors/app-error";
import {
  CAPTURE_SUGGESTION_KIND,
  DAILY_REVIEW_DRAFT_MAX,
  REVIEW_DRAFT_MAX,
  captureSuggestionPayloadSchema,
  reviewDraftPayloadSchema,
  riskResponseSchema,
  type AiGenerateInput,
  type AiPreviewInput,
  type AiPurpose,
  type CaptureSuggestionDto,
  type RiskSuggestion,
} from "@/modules/ai/schemas";
import type { ServiceContext } from "@/server/services/context";
import { weeklyReviewService } from "@/server/services/weekly-review-service";
import { buildContext, type BuiltContext } from "./context";
import { resolveAiConfig, type AiConfig } from "./config";
import {
  createOpenAiCompatibleProvider,
  type AiProvider,
} from "./provider";
import {
  buildPrompt,
  sanitizeCaptureSuggestion,
  stripCodeFence,
} from "./prompts";

/**
 * AI 用例编排（Phase 4 §2）。
 *
 * 两阶段：`preview` 只构建/脱敏上下文并算 hash；`generate` 必须收到同一 hash。
 * 模型输出只写入 `suggestionJson` / `aiDraft` 或作为响应返回，**不写任何业务事实**。
 */

export type AiServiceDeps = {
  config?: AiConfig;
  provider?: AiProvider;
};

export type AiWeeklyOptions = { weekStartsOn?: number };

export type AiPreviewResult = {
  purpose: AiPurpose;
  context: unknown;
  contextHash: string;
  maskedCount: number;
  model: string;
  excluded: readonly string[];
};

export type AiGenerateResult =
  | { purpose: "capture-classify"; captureId: string; suggestion: CaptureSuggestionDto }
  | { purpose: "daily-review-draft"; localDate: string; aiDraft: string }
  | { purpose: "weekly-review-draft"; weekStartLocalDate: string; aiDraft: string }
  | {
      purpose: "risk-prompts";
      risks: RiskSuggestion[];
      dropped: number;
      generatedAt: string;
      factCount: number;
    };

function configFromEnv(): AiConfig {
  return resolveAiConfig({
    AI_ENABLED: serverEnv.AI_ENABLED,
    AI_BASE_URL: serverEnv.AI_BASE_URL,
    AI_API_KEY: serverEnv.AI_API_KEY,
    AI_MODEL: serverEnv.AI_MODEL,
    AI_TIMEOUT_MS: serverEnv.AI_TIMEOUT_MS,
  });
}

function assertReady(config: AiConfig): asserts config is Extract<AiConfig, { enabled: true }> {
  if (config.enabled) {
    return;
  }
  if (config.reason === "disabled") {
    throw AppError.aiUnavailable("AI 未启用", { reason: "disabled" });
  }
  if (config.reason === "unconfigured") {
    throw AppError.aiUnavailable("AI 未配置完整", {
      reason: "unconfigured",
      missing: config.missing,
    });
  }
  throw AppError.aiUnavailable("AI 配置不合法", {
    reason: "invalid",
    message: config.message,
  });
}

function parseModelJson(text: string): unknown {
  try {
    return JSON.parse(stripCodeFence(text)) as unknown;
  } catch {
    throw AppError.aiOutputInvalid("AI 返回内容不是合法 JSON");
  }
}

/** 模型输出不符合 schema → 502（不是客户端的 400）。 */
function parseModelOutput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw AppError.aiOutputInvalid("AI 返回结构与要求不符");
  }
  return result.data;
}

function auditAfterJson(kind: AiPurpose, model: string, durationMs: number): string {
  return JSON.stringify({ kind, model, durationMs });
}

export function createAiService(deps: AiServiceDeps = {}) {
  function resolveConfig(): AiConfig {
    return deps.config ?? configFromEnv();
  }

  function resolveProvider(config: Extract<AiConfig, { enabled: true }>): AiProvider {
    return deps.provider ?? createOpenAiCompatibleProvider(config);
  }

  async function preview(
    input: AiPreviewInput,
    ctx: ServiceContext,
    options: AiWeeklyOptions = {},
  ): Promise<AiPreviewResult> {
    const config = resolveConfig();
    assertReady(config);

    const built = await buildContext(input, ctx, options);
    return {
      purpose: input.purpose,
      context: built.payload,
      contextHash: built.contextHash,
      maskedCount: built.maskedCount,
      model: config.model,
      excluded: built.excluded,
    };
  }

  /** 生成统一流程：重建上下文 → 校验 hash → 调用 Provider → 解析 + schema。 */
  async function requestOutput(
    input: AiGenerateInput,
    ctx: ServiceContext,
    options: AiWeeklyOptions & { signal?: AbortSignal },
  ): Promise<{ built: BuiltContext; text: string; model: string; durationMs: number }> {
    const config = resolveConfig();
    assertReady(config);

    const built = await buildContext(input, ctx, options);
    if (built.contextHash !== input.contextHash) {
      throw AppError.conflict("上下文已变化，请重新预览后再生成");
    }

    const provider = resolveProvider(config);
    const prompt = buildPrompt(input.purpose, built.payload);
    const startedAt = Date.now();
    const result = await provider.complete(
      prompt,
      options.signal ?? new AbortController().signal,
    );
    return {
      built,
      text: result.text,
      model: config.model,
      durationMs: Date.now() - startedAt,
    };
  }

  async function generate(
    input: AiGenerateInput,
    ctx: ServiceContext,
    options: AiWeeklyOptions & { signal?: AbortSignal } = {},
  ): Promise<AiGenerateResult> {
    const { built, text, model, durationMs } = await requestOutput(input, ctx, options);
    const parsed = parseModelJson(text);

    switch (input.purpose) {
      case "capture-classify": {
        const payload = parseModelOutput(captureSuggestionPayloadSchema, parsed);
        const suggestionPayload = sanitizeCaptureSuggestion(payload, built.candidateProjectIds);
        const suggestion: CaptureSuggestionDto = {
          kind: CAPTURE_SUGGESTION_KIND,
          ...suggestionPayload,
          generatedAt: ctx.now.toISOString(),
          model,
        };

        const updated = await ctx.prisma.quickCapture.updateMany({
          where: { id: input.captureId },
          data: { suggestionJson: JSON.stringify(suggestion) },
        });
        if (updated.count === 0) {
          throw AppError.notFound("快速记录不存在");
        }

        await ctx.recordAudit({
          action: "AI_SUGGESTION_GENERATED",
          entityType: "QuickCapture",
          entityId: input.captureId,
          actor: "AI_PROPOSAL",
          afterJson: auditAfterJson(input.purpose, model, durationMs),
        });

        return { purpose: input.purpose, captureId: input.captureId, suggestion };
      }

      case "daily-review-draft": {
        const payload = parseModelOutput(reviewDraftPayloadSchema, parsed);
        if (payload.draft.length > DAILY_REVIEW_DRAFT_MAX) {
          throw AppError.aiOutputInvalid(
            `AI 草稿超过 ${DAILY_REVIEW_DRAFT_MAX} 字，请重试`,
          );
        }

        const saved = await ctx.prisma.dailyReview.upsert({
          where: { localDate: input.localDate },
          create: {
            localDate: input.localDate,
            timezone: ctx.timeZone,
            aiDraft: payload.draft,
          },
          update: { aiDraft: payload.draft },
        });

        await ctx.recordAudit({
          action: "AI_DRAFT_GENERATED",
          entityType: "DailyReview",
          entityId: saved.id,
          actor: "AI_PROPOSAL",
          afterJson: auditAfterJson(input.purpose, model, durationMs),
        });

        return { purpose: input.purpose, localDate: input.localDate, aiDraft: payload.draft };
      }

      case "weekly-review-draft": {
        const payload = parseModelOutput(reviewDraftPayloadSchema, parsed);
        if (payload.draft.length > REVIEW_DRAFT_MAX) {
          throw AppError.aiOutputInvalid(`AI 草稿超过 ${REVIEW_DRAFT_MAX} 字，请重试`);
        }

        const facts = await weeklyReviewService.facts(input.weekStartLocalDate, ctx, options);
        const saved = await ctx.prisma.weeklyReview.upsert({
          where: { weekStartLocalDate: input.weekStartLocalDate },
          create: {
            weekStartLocalDate: input.weekStartLocalDate,
            timezone: ctx.timeZone,
            factsJson: JSON.stringify(facts),
            aiDraft: payload.draft,
          },
          update: { factsJson: JSON.stringify(facts), aiDraft: payload.draft },
        });

        await ctx.recordAudit({
          action: "AI_DRAFT_GENERATED",
          entityType: "WeeklyReview",
          entityId: saved.id,
          actor: "AI_PROPOSAL",
          afterJson: auditAfterJson(input.purpose, model, durationMs),
        });

        return {
          purpose: input.purpose,
          weekStartLocalDate: input.weekStartLocalDate,
          aiDraft: payload.draft,
        };
      }

      case "risk-prompts": {
        const payload = parseModelOutput(riskResponseSchema, parsed);
        const validIds = new Set(built.factIds);
        const kept = payload.risks.filter((risk) =>
          risk.factRefs.every((ref) => validIds.has(ref)),
        );
        if (payload.risks.length > 0 && kept.length === 0) {
          throw AppError.aiOutputInvalid("AI 风险提示未引用有效事实，请重试");
        }

        await ctx.recordAudit({
          action: "AI_RISKS_GENERATED",
          entityType: "RiskPrompt",
          entityId: built.contextHash.slice(0, 16),
          actor: "AI_PROPOSAL",
          afterJson: auditAfterJson(input.purpose, model, durationMs),
        });

        return {
          purpose: input.purpose,
          risks: kept,
          dropped: payload.risks.length - kept.length,
          generatedAt: ctx.now.toISOString(),
          factCount: built.factIds.length,
        };
      }
    }
  }

  return { preview, generate };
}

export type AiService = ReturnType<typeof createAiService>;

export const aiService = createAiService();

import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { CAPTURE_DOMAINS, type CaptureDomain } from "@/modules/work/enums";

/**
 * Phase 4 AI 请求 / 输出 schema（P4-D6）。
 *
 * 输出一律 `.strict()`：模型多给字段即失败，避免"看似成功、实际夹带"。
 * 输入预览/生成共享同一组 purpose 与目标字段，生成额外要求 `confirm` 与 `contextHash`。
 */

export const AI_PURPOSES = [
  "capture-classify",
  "daily-review-draft",
  "weekly-review-draft",
  "risk-prompts",
] as const;
export type AiPurpose = (typeof AI_PURPOSES)[number];

export const AI_PURPOSE_LABELS: Record<AiPurpose, string> = {
  "capture-classify": "快速记录分类建议",
  "daily-review-draft": "日复盘草稿",
  "weekly-review-draft": "周复盘草稿",
  "risk-prompts": "风险提示",
};

const contextHashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "contextHash 不合法，请重新预览");

/** 预览请求：按 purpose 区分目标。 */
export const aiPreviewInputSchema = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("capture-classify"), captureId: z.string().min(1) }).strict(),
  z.object({ purpose: z.literal("daily-review-draft"), localDate: localDateSchema }).strict(),
  z
    .object({ purpose: z.literal("weekly-review-draft"), weekStartLocalDate: localDateSchema })
    .strict(),
  z.object({ purpose: z.literal("risk-prompts") }).strict(),
]);
export type AiPreviewInput = z.infer<typeof aiPreviewInputSchema>;

/** 生成请求：必须带同一份上下文的 hash 与显式确认。 */
export const aiGenerateInputSchema = z.discriminatedUnion("purpose", [
  z
    .object({
      purpose: z.literal("capture-classify"),
      captureId: z.string().min(1),
      contextHash: contextHashSchema,
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("daily-review-draft"),
      localDate: localDateSchema,
      contextHash: contextHashSchema,
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("weekly-review-draft"),
      weekStartLocalDate: localDateSchema,
      contextHash: contextHashSchema,
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      purpose: z.literal("risk-prompts"),
      contextHash: contextHashSchema,
      confirm: z.literal(true),
    })
    .strict(),
]);
export type AiGenerateInput = z.infer<typeof aiGenerateInputSchema>;

// ---------------------------------------------------------------------------
// 输出：快速记录分类建议
// ---------------------------------------------------------------------------

export const CAPTURE_SUGGESTION_KIND = "capture-classification" as const;

export const CAPTURE_SUGGESTION_CONFIDENCE = ["low", "medium", "high"] as const;
export type CaptureSuggestionConfidence = (typeof CAPTURE_SUGGESTION_CONFIDENCE)[number];

export const captureSuggestionPayloadSchema = z
  .object({
    suggestedDomain: z.enum(CAPTURE_DOMAINS),
    suggestedEntryType: z.string().trim().max(80).nullable(),
    suggestedProjectId: z.string().min(1).nullable(),
    rationale: z.string().trim().min(1).max(300),
    confidence: z.enum(CAPTURE_SUGGESTION_CONFIDENCE),
  })
  .strict();
export type CaptureSuggestionPayload = z.infer<typeof captureSuggestionPayloadSchema>;

/** DTO：建议 + 生成元信息；与 `domain` / `status` 等事实字段并列但物理分离。 */
export type CaptureSuggestionDto = CaptureSuggestionPayload & {
  kind: typeof CAPTURE_SUGGESTION_KIND;
  generatedAt: string;
  model: string;
};

const captureSuggestionStoreSchema = z.object({
  kind: z.literal(CAPTURE_SUGGESTION_KIND),
  suggestedDomain: z.enum(CAPTURE_DOMAINS),
  suggestedEntryType: z.string().trim().max(80).nullable(),
  suggestedProjectId: z.string().min(1).nullable(),
  rationale: z.string().trim().min(1).max(300),
  confidence: z.enum(CAPTURE_SUGGESTION_CONFIDENCE),
  generatedAt: z.string(),
  model: z.string(),
});

/** 解析 `suggestionJson`；损坏 / 旧格式 → `null`（页面退化为无建议，不 500）。 */
export function parseCaptureSuggestion(raw: string | null | undefined): CaptureSuggestionDto | null {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  const parsed = captureSuggestionStoreSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  return {
    ...parsed.data,
    suggestedDomain: parsed.data.suggestedDomain as CaptureDomain,
  };
}

// ---------------------------------------------------------------------------
// 输出：复盘草稿
// ---------------------------------------------------------------------------

export const REVIEW_DRAFT_MAX = 8000;
export const DAILY_REVIEW_DRAFT_MAX = 4000;

export const reviewDraftPayloadSchema = z
  .object({ draft: z.string().trim().min(1).max(REVIEW_DRAFT_MAX) })
  .strict();
export type ReviewDraftPayload = z.infer<typeof reviewDraftPayloadSchema>;

// ---------------------------------------------------------------------------
// 输出：风险提示
// ---------------------------------------------------------------------------

export const RISK_SEVERITIES = ["low", "medium", "high"] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

export const riskSuggestionSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    detail: z.string().trim().min(1).max(500),
    severity: z.enum(RISK_SEVERITIES),
    factRefs: z.array(z.string().min(1).max(64)).min(1).max(10),
  })
  .strict();
export type RiskSuggestion = z.infer<typeof riskSuggestionSchema>;

export const riskResponseSchema = z
  .object({ risks: z.array(riskSuggestionSchema).max(5) })
  .strict();
export type RiskResponse = z.infer<typeof riskResponseSchema>;

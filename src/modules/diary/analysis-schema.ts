import { z } from "zod";
import {
  DIARY_CONFIDENCES,
  DIARY_EFFORTS,
  DIARY_OBSERVATION_KINDS,
  DIARY_OUTPUT_DOMAINS,
} from "./enums";

/**
 * AI 日记分析的输出契约（模型必须返回严格 JSON）。
 *
 * 不包含评分 / 人格 / 诊断字段——这类字段即使模型返回也会被 schema 丢弃。
 * `evidenceRefs` 只做形状校验，是否属于本次上下文由 analysis-service 二次过滤。
 */

const shortText = (max: number) => z.string().trim().min(1).max(max);

const evidenceRefs = z.array(z.string().trim().min(1).max(200)).max(30);

export const diaryAnalysisSectionSchema = z
  .object({
    domain: z.enum(DIARY_OUTPUT_DOMAINS),
    summary: shortText(800),
    evidenceRefs,
  })
  .strict();

export const diaryAnalysisObservationSchema = z
  .object({
    claim: shortText(300),
    kind: z.enum(DIARY_OBSERVATION_KINDS),
    confidence: z.enum(DIARY_CONFIDENCES),
    evidenceRefs,
    limitations: z.string().trim().max(300).default(""),
  })
  .strict();

export const diaryAnalysisOpenLoopSchema = z
  .object({
    item: shortText(300),
    evidenceRefs,
  })
  .strict();

export const diaryAnalysisSuggestionSchema = z
  .object({
    action: shortText(300),
    rationale: shortText(500),
    evidenceRefs,
    effort: z.enum(DIARY_EFFORTS),
  })
  .strict();

export const diaryAnalysisModelOutputSchema = z
  .object({
    title: shortText(120),
    executiveSummary: shortText(2000),
    sections: z.array(diaryAnalysisSectionSchema).max(8),
    observations: z.array(diaryAnalysisObservationSchema).max(20),
    openLoops: z.array(diaryAnalysisOpenLoopSchema).max(20),
    suggestions: z.array(diaryAnalysisSuggestionSchema).max(12),
  })
  .strict();

export type DiaryAnalysisModelOutput = z.infer<typeof diaryAnalysisModelOutputSchema>;

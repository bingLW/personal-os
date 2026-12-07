import type { AiPurpose, CaptureSuggestionDto, RiskSuggestion } from "./schemas";

/** 预览接口响应（客户端形状；与 `aiService.preview` 返回值一致）。 */
export type AiPreviewResponse = {
  purpose: AiPurpose;
  context: unknown;
  contextHash: string;
  maskedCount: number;
  model: string;
  excluded: string[];
};

export type CaptureSuggestionResponse = {
  purpose: "capture-classify";
  captureId: string;
  suggestion: CaptureSuggestionDto;
};

export type ReviewDraftResponse = {
  purpose: "daily-review-draft" | "weekly-review-draft";
  aiDraft: string;
} & ({ localDate: string } | { weekStartLocalDate: string });

export type RiskPromptsResponse = {
  purpose: "risk-prompts";
  risks: RiskSuggestion[];
  dropped: number;
  generatedAt: string;
  factCount: number;
};

export type AiGenerateResponse =
  | CaptureSuggestionResponse
  | ReviewDraftResponse
  | RiskPromptsResponse;

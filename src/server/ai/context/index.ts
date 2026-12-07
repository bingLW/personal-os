import "server-only";
import type { AiPreviewInput } from "@/modules/ai/schemas";
import type { ServiceContext } from "@/server/services/context";
import type { WeeklyReviewOptions } from "@/server/services/weekly-review-service";
import type { BuiltContext } from "./common";
import { buildCaptureContext } from "./capture-context";
import { buildDailyReviewContext } from "./daily-review-context";
import { buildRiskContext } from "./risk-context";
import { buildWeeklyReviewContext } from "./weekly-review-context";

export type { BuiltContext } from "./common";

export async function buildContext(
  input: AiPreviewInput,
  ctx: ServiceContext,
  options: WeeklyReviewOptions = {},
): Promise<BuiltContext> {
  switch (input.purpose) {
    case "capture-classify":
      return buildCaptureContext(input.captureId, ctx);
    case "daily-review-draft":
      return buildDailyReviewContext(input.localDate, ctx);
    case "weekly-review-draft":
      return buildWeeklyReviewContext(input.weekStartLocalDate, ctx, options);
    case "risk-prompts":
      return buildRiskContext(ctx);
  }
}

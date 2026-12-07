import "server-only";
import type { ServiceContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";
import { finalizeContext, type BuiltContext } from "./common";

/**
 * 日复盘草稿上下文（Phase 4 §2.1）。
 *
 * 事实统计直接复用 `dailyReviewService.facts`（只数数），用户已写的四个框脱敏后发送。
 * `finalText`（成稿）与 `aiDraft`（旧 AI 稿）**不发送**：草稿只能基于当天事实与用户素材。
 */

const EXCLUDED = [
  "owner.email",
  "owner.passwordHash",
  "session",
  "auditEvent",
  "aiDraft",
  "finalText",
  "otherDays",
  "otherPeopleRecords",
] as const;

export async function buildDailyReviewContext(
  localDate: string,
  ctx: ServiceContext,
): Promise<BuiltContext> {
  const [facts, review] = await Promise.all([
    dailyReviewService.facts(localDate, ctx),
    ctx.prisma.dailyReview.findUnique({
      where: { localDate },
      select: {
        highlights: true,
        unfinished: true,
        reasons: true,
        personalNote: true,
      },
    }),
  ]);

  const payload = {
    localDate,
    timeZone: ctx.timeZone,
    facts,
    userNotes: {
      highlights: review?.highlights ?? null,
      unfinished: review?.unfinished ?? null,
      reasons: review?.reasons ?? null,
      personalNote: review?.personalNote ?? null,
    },
  };

  return finalizeContext(payload, EXCLUDED);
}

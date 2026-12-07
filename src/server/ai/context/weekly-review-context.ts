import "server-only";
import type { ServiceContext } from "@/server/services/context";
import {
  weeklyReviewService,
  type WeeklyReviewOptions,
} from "@/server/services/weekly-review-service";
import { finalizeContext, type BuiltContext } from "./common";

/**
 * 周复盘草稿上下文（Phase 4 §2.1）。
 *
 * 事实快照由服务端按 owner 的 `weekStartsOn` 重算；用户已写的 `finalText` 脱敏后发送
 * （这是"在用户已有总结上整理"的素材）。`factsJson` 原文与 `aiDraft` 不发送。
 */

const EXCLUDED = [
  "owner.email",
  "owner.passwordHash",
  "session",
  "auditEvent",
  "aiDraft",
  "factsJson.raw",
  "otherWeeks",
  "otherPeopleRecords",
] as const;

export async function buildWeeklyReviewContext(
  weekStartLocalDate: string,
  ctx: ServiceContext,
  options: WeeklyReviewOptions,
): Promise<BuiltContext> {
  const [facts, review] = await Promise.all([
    weeklyReviewService.facts(weekStartLocalDate, ctx, options),
    ctx.prisma.weeklyReview.findUnique({
      where: { weekStartLocalDate },
      select: { finalText: true },
    }),
  ]);

  const payload = {
    weekStartLocalDate: facts.weekStartLocalDate,
    weekEndLocalDate: facts.weekEndLocalDate,
    timeZone: ctx.timeZone,
    facts,
    userFinalText: review?.finalText ?? null,
  };

  return finalizeContext(payload, EXCLUDED);
}

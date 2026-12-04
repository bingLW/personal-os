import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { localDayRange } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toStudySessionDto, type StudySessionDto } from "@/modules/learning/dto";
import type {
  CreateStudySessionInput,
  ListStudySessionsQuery,
  UpdateStudySessionInput,
} from "@/modules/learning/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import {
  studySessionRepository,
  type StudySessionPatchData,
} from "@/server/repositories/study-session-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * StudySession 服务（phase2-design.md §3.2 / T27）。
 *
 * - 日期只收 `YYYY-MM-DD`，用 `endOfLocalDayUtc` 落到当日末刻（owner 时区）。
 * - `goalId` 指向不存在的目标时，把数据库 P2003 翻译成
 *   `400 VALIDATION_FAILED` + `details.fieldErrors.goalId`（沿用 T22 的做法），不是 500。
 * - 学习记录**不写审计**（流水数据，§5）；硬删除。
 */
export type {
  CreateStudySessionInput,
  ListStudySessionsQuery,
  StudySessionDto,
  UpdateStudySessionInput,
};

/** Prisma 错误码（鸭子类型）。 */
function prismaErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/** P2003 或驱动层外键文案，两者都算外键约束失败。 */
function isForeignKeyViolation(error: unknown): boolean {
  if (prismaErrorCode(error) === "P2003") {
    return true;
  }
  return error instanceof Error && /foreign key constraint/i.test(error.message);
}

/**
 * `goalId` 外键失败 → 400 字段校验错误。
 * 返回 `null` 表示不是外键错误，调用方原样抛出。
 */
function mapGoalForeignKeyError(error: unknown): AppError | null {
  if (!isForeignKeyViolation(error)) {
    return null;
  }
  const message = "关联的学习目标不存在";
  return AppError.validation(message, {
    field: "goalId",
    fieldErrors: { goalId: [message] },
  });
}

export const studySessionService = {
  async create(
    input: CreateStudySessionInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<StudySessionDto> {
    try {
      const created = await studySessionRepository.create(
        {
          occurredAt: endOfLocalDayUtc(input.occurredLocalDate, ctx.timeZone),
          durationMinutes: input.durationMinutes,
          content: input.content,
          ...(input.goalId === undefined ? {} : { goalId: input.goalId }),
          ...(input.resource === undefined ? {} : { resource: input.resource }),
          ...(input.completionNote === undefined
            ? {}
            : { completionNote: input.completionNote }),
        },
        ctx.prisma,
      );
      return toStudySessionDto(created, ctx.timeZone);
    } catch (error) {
      const mapped = mapGoalForeignKeyError(error);
      if (mapped !== null) {
        throw mapped;
      }
      throw error;
    }
  },

  /** 列表：目标 / 日期区间 + 分页，按 occurredAt 倒序。 */
  async list(
    query: ListStudySessionsQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<StudySessionDto>> {
    const conditions: Prisma.StudySessionWhereInput[] = [];
    if (query.goalId !== undefined) {
      conditions.push({ goalId: query.goalId });
    }

    // 日期区间走 localDayRange 半开区间（左闭右开）。
    if (query.fromLocalDate !== undefined || query.toLocalDate !== undefined) {
      const range: { occurredAt?: { gte?: Date; lt?: Date } } = {};
      if (query.fromLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          gte: localDayRange(query.fromLocalDate, ctx.timeZone).startUtc,
        };
      }
      if (query.toLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          lt: localDayRange(query.toLocalDate, ctx.timeZone).endUtcExclusive,
        };
      }
      conditions.push(range);
    }

    const page = await studySessionRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((row) => toStudySessionDto(row, ctx.timeZone)),
      meta: page.meta,
    };
  },

  async update(
    id: string,
    patch: UpdateStudySessionInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<StudySessionDto> {
    const current = await studySessionRepository.findById(id, ctx.prisma);
    if (current === null) {
      throw AppError.notFound("学习记录不存在");
    }

    const data: StudySessionPatchData = {};
    if (patch.goalId !== undefined) data.goalId = patch.goalId;
    if (patch.occurredLocalDate !== undefined) {
      data.occurredAt = endOfLocalDayUtc(patch.occurredLocalDate, ctx.timeZone);
    }
    if (patch.durationMinutes !== undefined) data.durationMinutes = patch.durationMinutes;
    if (patch.content !== undefined) data.content = patch.content;
    if (patch.resource !== undefined) data.resource = patch.resource;
    if (patch.completionNote !== undefined) data.completionNote = patch.completionNote;

    try {
      const updated = await studySessionRepository.update(id, data, ctx.prisma);
      return toStudySessionDto(updated, ctx.timeZone);
    } catch (error) {
      const mapped = mapGoalForeignKeyError(error);
      if (mapped !== null) {
        throw mapped;
      }
      throw error;
    }
  },

  /** 硬删除一条学习记录；不存在 → 404。 */
  async remove(
    id: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ id: string }> {
    const current = await studySessionRepository.findById(id, ctx.prisma);
    if (current === null) {
      throw AppError.notFound("学习记录不存在");
    }
    await studySessionRepository.delete(id, ctx.prisma);
    return { id };
  },
};

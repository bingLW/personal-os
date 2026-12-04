import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { pageOffset, type PageMeta } from "@/lib/pagination";
import type { ServiceContext } from "@/server/services/context";
import type { LearningDb } from "./learning-goal-repository";

/**
 * StudySession 数据访问层（phase2-design.md §3.2 / T27）。
 *
 * - 显式列字段 + 目标标题（一次 join，避免列表再逐个查目标名）。
 * - `goalId` 可空（`onDelete: SetNull`），所以目标被删除时历史记录仍保留、只是失去归属。
 */
const STUDY_SESSION_SELECT = {
  id: true,
  goalId: true,
  occurredAt: true,
  durationMinutes: true,
  content: true,
  resource: true,
  completionNote: true,
  createdAt: true,
  updatedAt: true,
  goal: { select: { title: true } },
} as const satisfies Prisma.StudySessionSelect;

export type StudySessionRow = Prisma.StudySessionGetPayload<{
  select: typeof STUDY_SESSION_SELECT;
}>;

export type StudySessionCreateData = {
  goalId?: string;
  occurredAt: Date;
  durationMinutes: number;
  content: string;
  resource?: string;
  completionNote?: string;
};

export type StudySessionPatchData = {
  goalId?: string | null;
  occurredAt?: Date;
  durationMinutes?: number;
  content?: string;
  resource?: string;
  completionNote?: string;
};

export const studySessionRepository = {
  async findPage(
    where: Prisma.StudySessionWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<{ items: StudySessionRow[]; meta: PageMeta }> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.studySession.findMany({
        where,
        select: STUDY_SESSION_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.studySession.count({ where }),
    ]);
    return {
      items: rows,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  },

  async findById(id: string, db: LearningDb): Promise<StudySessionRow | null> {
    return db.studySession.findUnique({ where: { id }, select: STUDY_SESSION_SELECT });
  },

  async create(data: StudySessionCreateData, db: LearningDb): Promise<StudySessionRow> {
    return db.studySession.create({
      data: {
        occurredAt: data.occurredAt,
        durationMinutes: data.durationMinutes,
        content: data.content,
        ...(data.goalId === undefined ? {} : { goalId: data.goalId }),
        ...(data.resource === undefined ? {} : { resource: data.resource }),
        ...(data.completionNote === undefined ? {} : { completionNote: data.completionNote }),
      },
      select: STUDY_SESSION_SELECT,
    });
  },

  async update(
    id: string,
    data: StudySessionPatchData,
    db: LearningDb,
  ): Promise<StudySessionRow> {
    return db.studySession.update({
      where: { id },
      data: {
        ...(data.goalId === undefined ? {} : { goalId: data.goalId }),
        ...(data.occurredAt === undefined ? {} : { occurredAt: data.occurredAt }),
        ...(data.durationMinutes === undefined ? {} : { durationMinutes: data.durationMinutes }),
        ...(data.content === undefined ? {} : { content: data.content }),
        ...(data.resource === undefined ? {} : { resource: data.resource }),
        ...(data.completionNote === undefined ? {} : { completionNote: data.completionNote }),
      },
      select: STUDY_SESSION_SELECT,
    });
  },

  async delete(id: string, db: LearningDb): Promise<{ id: string }> {
    return db.studySession.delete({ where: { id }, select: { id: true } });
  },
};

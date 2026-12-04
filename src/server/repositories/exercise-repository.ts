import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { pageOffset, type PageMeta } from "@/lib/pagination";
import { isUniqueConstraintError } from "@/modules/fitness/rules/workout";
import type { ServiceContext } from "@/server/services/context";
import type { FitnessDb } from "./workout-repository";

/**
 * Exercise 动作库数据访问层（phase2-design.md §3.1 / T25）。
 *
 * `name` 有唯一索引：单条新增强制走 `create`（冲突由服务层翻译成 409）；
 * 训练里的「只给 actionName」则走 `upsertByName`（存在即复用，不覆盖分类）。
 */
const EXERCISE_SELECT = {
  id: true,
  name: true,
  category: true,
  isCustom: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ExerciseSelect;

export type ExerciseRow = Prisma.ExerciseGetPayload<{ select: typeof EXERCISE_SELECT }>;

export type ExerciseWriteData = {
  name: string;
  category?: string;
};

export const exerciseRepository = {
  async findPage(
    where: Prisma.ExerciseWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<{ items: ExerciseRow[]; meta: PageMeta }> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.exercise.findMany({
        where,
        select: EXERCISE_SELECT,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.exercise.count({ where }),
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

  async findById(id: string, db: FitnessDb): Promise<ExerciseRow | null> {
    return db.exercise.findUnique({ where: { id }, select: EXERCISE_SELECT });
  },

  async findByName(name: string, db: FitnessDb): Promise<ExerciseRow | null> {
    return db.exercise.findUnique({ where: { name }, select: EXERCISE_SELECT });
  },

  async create(input: ExerciseWriteData, db: FitnessDb): Promise<ExerciseRow> {
    return db.exercise.create({
      data: {
        name: input.name,
        isCustom: true,
        ...(input.category === undefined ? {} : { category: input.category }),
      },
      select: EXERCISE_SELECT,
    });
  },

  /**
   * 按名称 upsert 动作库（训练录入「只给动作名」时使用）。
   *
   * 已存在（无论是否为用户自建）就复用同一 `exerciseId`，**不覆盖**其分类；
   * 并发下由 `name` 唯一索引兜底：捕获 P2002 后回查既有记录。
   */
  async upsertByName(name: string, db: FitnessDb): Promise<ExerciseRow> {
    const existing = await db.exercise.findUnique({ where: { name }, select: EXERCISE_SELECT });
    if (existing !== null) {
      return existing;
    }
    try {
      return await db.exercise.create({
        data: { name, isCustom: true },
        select: EXERCISE_SELECT,
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      const raced = await db.exercise.findUnique({ where: { name }, select: EXERCISE_SELECT });
      if (raced === null) {
        throw error;
      }
      return raced;
    }
  },
};

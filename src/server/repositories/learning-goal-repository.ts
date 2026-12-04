import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { pageOffset, type PageMeta } from "@/lib/pagination";
import type { ServiceContext } from "@/server/services/context";

/**
 * LearningGoal 数据访问层（phase2-design.md §3.2 / T27）。
 *
 * 累计统计刻意避免 N+1：
 * - `findPage` / `findById` 用 `_count` 一次拿学习记录条数；
 * - 时长之和用**一次 `groupBy`**（列表）或**一次 `aggregate`**（详情）算，
 *   绝不逐条拉取 `study_session` 行。
 */

/** 仓储可用的 Prisma 客户端：全局单例或事务客户端。 */
export type LearningDb = PrismaClient | Prisma.TransactionClient;

const GOAL_SELECT = {
  id: true,
  title: true,
  subject: true,
  description: true,
  status: true,
  startAt: true,
  targetAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { studySessions: true } },
} as const satisfies Prisma.LearningGoalSelect;

export type LearningGoalRow = Prisma.LearningGoalGetPayload<{ select: typeof GOAL_SELECT }>;

export type LearningGoalWriteData = {
  title: string;
  subject: string;
  description: string | null;
  startAt: Date | null;
  targetAt: Date | null;
};

export type LearningGoalPatchData = {
  title?: string;
  subject?: string;
  description?: string;
  startAt?: Date;
  targetAt?: Date;
};

export type GoalMinutes = { studyCount: number; totalMinutes: number };

export const learningGoalRepository = {
  async findPage(
    where: Prisma.LearningGoalWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<{ items: LearningGoalRow[]; meta: PageMeta }> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.learningGoal.findMany({
        where,
        select: GOAL_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.learningGoal.count({ where }),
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

  async findById(id: string, db: LearningDb): Promise<LearningGoalRow | null> {
    return db.learningGoal.findUnique({ where: { id }, select: GOAL_SELECT });
  },

  /** 一次 groupBy 拿到一页目标各自的时长总和（避免逐目标查询）。 */
  async sumMinutesByGoal(
    goalIds: readonly string[],
    db: LearningDb,
  ): Promise<Map<string, number>> {
    if (goalIds.length === 0) {
      return new Map();
    }
    const rows = await db.studySession.groupBy({
      by: ["goalId"],
      where: { goalId: { in: [...goalIds] } },
      _sum: { durationMinutes: true },
    });

    const result = new Map<string, number>();
    for (const row of rows) {
      if (row.goalId !== null) {
        result.set(row.goalId, row._sum.durationMinutes ?? 0);
      }
    }
    return result;
  },

  /** 单个目标的条数与时长（一次 aggregate）。 */
  async getStats(goalId: string, db: LearningDb): Promise<GoalMinutes> {
    const stats = await db.studySession.aggregate({
      where: { goalId },
      _sum: { durationMinutes: true },
      _count: { _all: true },
    });
    return {
      studyCount: stats._count._all,
      totalMinutes: stats._sum.durationMinutes ?? 0,
    };
  },

  async create(data: LearningGoalWriteData, db: LearningDb): Promise<LearningGoalRow> {
    return db.learningGoal.create({
      data: {
        title: data.title,
        subject: data.subject,
        description: data.description,
        startAt: data.startAt,
        targetAt: data.targetAt,
      },
      select: GOAL_SELECT,
    });
  },

  async update(id: string, data: LearningGoalPatchData, db: LearningDb): Promise<LearningGoalRow> {
    return db.learningGoal.update({
      where: { id },
      data: {
        ...(data.title === undefined ? {} : { title: data.title }),
        ...(data.subject === undefined ? {} : { subject: data.subject }),
        ...(data.description === undefined ? {} : { description: data.description }),
        ...(data.startAt === undefined ? {} : { startAt: data.startAt }),
        ...(data.targetAt === undefined ? {} : { targetAt: data.targetAt }),
      },
      select: GOAL_SELECT,
    });
  },

  /** 状态写入只由服务层的状态机把关后调用。 */
  async updateStatus(id: string, status: string, db: LearningDb): Promise<LearningGoalRow> {
    return db.learningGoal.update({
      where: { id },
      data: { status },
      select: GOAL_SELECT,
    });
  },
};

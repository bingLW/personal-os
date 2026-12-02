import "server-only";
import type { Prisma, WorkLog } from "@/generated/prisma/client";
import { pageOffset, type Paginated } from "@/lib/pagination";
import type { CreateWorkLogInput, UpdateWorkLogInput } from "@/modules/work/schemas/work-log";
import type { ServiceContext } from "@/server/services/context";

/** WorkLog 数据访问层：显式列字段，无规则、无删除。 */
const WORK_LOG_SELECT = {
  id: true,
  projectId: true,
  content: true,
  category: true,
  occurredAt: true,
  outcome: true,
  blocker: true,
  nextAction: true,
  durationMinutes: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WorkLogSelect;

export const workLogRepository = {
  async findPage(
    where: Prisma.WorkLogWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<Paginated<WorkLog>> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.workLog.findMany({
        where,
        select: WORK_LOG_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.workLog.count({ where }),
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

  async findById(id: string, ctx: ServiceContext) {
    return ctx.prisma.workLog.findUnique({ where: { id }, select: WORK_LOG_SELECT });
  },

  async create(input: CreateWorkLogInput, ctx: ServiceContext) {
    return ctx.prisma.workLog.create({
      data: {
        content: input.content,
        occurredAt: input.occurredAt ?? ctx.now,
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        ...(input.category === undefined ? {} : { category: input.category }),
        ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
        ...(input.blocker === undefined ? {} : { blocker: input.blocker }),
        ...(input.nextAction === undefined ? {} : { nextAction: input.nextAction }),
        ...(input.durationMinutes === undefined ? {} : { durationMinutes: input.durationMinutes }),
      },
      select: WORK_LOG_SELECT,
    });
  },

  /** 不写 sourceCaptureId：来源 Capture 的 rawText 只读。 */
  async update(id: string, patch: UpdateWorkLogInput, ctx: ServiceContext) {
    return ctx.prisma.workLog.update({
      where: { id },
      data: {
        ...(patch.content === undefined ? {} : { content: patch.content }),
        ...(patch.occurredAt === undefined ? {} : { occurredAt: patch.occurredAt }),
        ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
        ...(patch.category === undefined ? {} : { category: patch.category }),
        ...(patch.outcome === undefined ? {} : { outcome: patch.outcome }),
        ...(patch.blocker === undefined ? {} : { blocker: patch.blocker }),
        ...(patch.nextAction === undefined ? {} : { nextAction: patch.nextAction }),
        ...(patch.durationMinutes === undefined ? {} : { durationMinutes: patch.durationMinutes }),
      },
      select: WORK_LOG_SELECT,
    });
  },
};

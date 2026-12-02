import "server-only";
import type { Milestone, Prisma } from "@/generated/prisma/client";
import { pageOffset, type Paginated } from "@/lib/pagination";
import type {
  CreateMilestoneInput,
  UpdateMilestoneInput,
} from "@/modules/work/schemas/milestone";
import type { ServiceContext } from "@/server/services/context";

/** Milestone 数据访问层：显式白名单 select，不含规则。 */
const MILESTONE_SELECT = {
  id: true,
  projectId: true,
  name: true,
  description: true,
  plannedAt: true,
  forecastAt: true,
  completedAt: true,
  status: true,
  acceptanceCriteria: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.MilestoneSelect;

export const milestoneRepository = {
  async findPage(
    where: Prisma.MilestoneWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<Paginated<Milestone>> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.milestone.findMany({
        where,
        select: MILESTONE_SELECT,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.milestone.count({ where }),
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
    return ctx.prisma.milestone.findUnique({ where: { id }, select: MILESTONE_SELECT });
  },

  async create(input: CreateMilestoneInput, ctx: ServiceContext) {
    return ctx.prisma.milestone.create({
      data: {
        projectId: input.projectId,
        name: input.name,
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.plannedAt === undefined ? {} : { plannedAt: input.plannedAt }),
        ...(input.forecastAt === undefined ? {} : { forecastAt: input.forecastAt }),
        ...(input.completedAt === undefined ? {} : { completedAt: input.completedAt }),
        ...(input.status === undefined ? {} : { status: input.status }),
        ...(input.acceptanceCriteria === undefined ? {} : { acceptanceCriteria: input.acceptanceCriteria }),
      },
      select: MILESTONE_SELECT,
    });
  },

  /** 只写 patch 里出现的字段；绝不把 forecast 同步到 planned。 */
  async update(id: string, patch: UpdateMilestoneInput, ctx: ServiceContext) {
    return ctx.prisma.milestone.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.description === undefined ? {} : { description: patch.description }),
        ...(patch.plannedAt === undefined ? {} : { plannedAt: patch.plannedAt }),
        ...(patch.forecastAt === undefined ? {} : { forecastAt: patch.forecastAt }),
        ...(patch.acceptanceCriteria === undefined ? {} : { acceptanceCriteria: patch.acceptanceCriteria }),
      },
      select: MILESTONE_SELECT,
    });
  },

  /** complete 只写这两个字段。 */
  async complete(id: string, completedAt: Date, ctx: ServiceContext) {
    return ctx.prisma.milestone.update({
      where: { id },
      data: { completedAt, status: "ACHIEVED" },
      select: MILESTONE_SELECT,
    });
  },
};

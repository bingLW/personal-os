import "server-only";
import type { Prisma, Task } from "@/generated/prisma/client";
import { pageOffset, type Paginated } from "@/lib/pagination";
import type { CreateTaskInput, UpdateTaskInput } from "@/modules/work/schemas/task";
import type { TransitionStatusInput } from "@/modules/work/schemas/task";
import type { ServiceContext } from "@/server/services/context";

/** Task 数据访问层：只做 Prisma 查询与显式白名单 select，不含业务规则。 */

const TASK_SELECT = {
  id: true,
  projectId: true,
  parentTaskId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  assigneeLabel: true,
  plannedStartAt: true,
  dueAt: true,
  completedAt: true,
  estimateMinutes: true,
  actualMinutes: true,
  tagsJson: true,
  sourceCaptureId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.TaskSelect;

const PARENT_CHECK_SELECT = {
  id: true,
  parentTaskId: true,
  archivedAt: true,
} as const satisfies Prisma.TaskSelect;

export type ParentCheckRow = {
  id: string;
  parentTaskId: string | null;
  archivedAt: Date | null;
};

export type TaskWhere = Prisma.TaskWhereInput;

export const taskRepository = {
  /** count 与 findMany 同事务，保证分页 total 与列表同快照。 */
  async findPage(
    where: TaskWhere,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<Paginated<Task>> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.task.findMany({
        where,
        select: TASK_SELECT,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.task.count({ where }),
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
    return ctx.prisma.task.findUnique({ where: { id }, select: TASK_SELECT });
  },

  async findSubTasks(parentId: string, ctx: ServiceContext) {
    return ctx.prisma.task.findMany({
      where: { parentTaskId: parentId },
      select: TASK_SELECT,
      orderBy: { createdAt: "asc" },
    });
  },

  /** 父任务校验需要全量轻量快照（只有三列）。 */
  async findAllForParentCheck(ctx: ServiceContext): Promise<readonly ParentCheckRow[]> {
    return ctx.prisma.task.findMany({ select: PARENT_CHECK_SELECT });
  },

  async create(input: CreateTaskInput, dueAt: Date | null, ctx: ServiceContext) {
    return ctx.prisma.task.create({
      data: {
        title: input.title,
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        ...(input.parentTaskId === undefined ? {} : { parentTaskId: input.parentTaskId }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.status === undefined ? {} : { status: input.status }),
        ...(input.priority === undefined ? {} : { priority: input.priority }),
        ...(input.assigneeLabel === undefined ? {} : { assigneeLabel: input.assigneeLabel }),
        ...(input.plannedStartAt === undefined ? {} : { plannedStartAt: input.plannedStartAt }),
        ...(dueAt === null ? {} : { dueAt }),
        ...(input.estimateMinutes === undefined ? {} : { estimateMinutes: input.estimateMinutes }),
        ...(input.tags === undefined ? {} : { tagsJson: JSON.stringify(input.tags) }),
        ...(input.sourceCaptureId === undefined ? {} : { sourceCaptureId: input.sourceCaptureId }),
      },
      select: TASK_SELECT,
    });
  },

  async update(id: string, patch: UpdateTaskInput, dueAt: Date | null | undefined, ctx: ServiceContext) {
    return ctx.prisma.task.update({
      where: { id },
      data: {
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
        ...(patch.parentTaskId === undefined ? {} : { parentTaskId: patch.parentTaskId }),
        ...(patch.description === undefined ? {} : { description: patch.description }),
        ...(patch.priority === undefined ? {} : { priority: patch.priority }),
        ...(patch.assigneeLabel === undefined ? {} : { assigneeLabel: patch.assigneeLabel }),
        ...(patch.plannedStartAt === undefined ? {} : { plannedStartAt: patch.plannedStartAt }),
        ...(dueAt === undefined ? {} : { dueAt }),
        ...(patch.estimateMinutes === undefined ? {} : { estimateMinutes: patch.estimateMinutes }),
        ...(patch.tags === undefined ? {} : { tagsJson: JSON.stringify(patch.tags) }),
      },
      select: TASK_SELECT,
    });
  },

  /** 唯一状态变更写入口：状态与 completedAt 一次更新。 */
  async transition(
    id: string,
    input: TransitionStatusInput,
    completedAt: Date | null | undefined,
    ctx: ServiceContext,
  ) {
    return ctx.prisma.task.update({
      where: { id },
      data: {
        status: input.status,
        ...(completedAt === undefined ? {} : { completedAt }),
      },
      select: TASK_SELECT,
    });
  },

  async archive(id: string, archivedAt: Date, ctx: ServiceContext) {
    return ctx.prisma.task.update({
      where: { id },
      data: { archivedAt },
      select: TASK_SELECT,
    });
  },

  /** 归档任务时把时间线上的旧事件标记为失效，而不是物理删除。 */
  async invalidateActivity(id: string, invalidatedAt: Date, ctx: ServiceContext): Promise<void> {
    await ctx.prisma.activityEvent.updateMany({
      where: { entityType: "Task", entityId: id, invalidatedAt: null },
      data: { invalidatedAt },
    });
  },
};

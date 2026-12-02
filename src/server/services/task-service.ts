import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toTaskDetailDto, toTaskDto, type TaskDetailDto, type TaskDto } from "@/modules/work/dto/task";
import type { CreateTaskInput, ListTasksQuery, TransitionStatusInput, UpdateTaskInput } from "@/modules/work/schemas/task";
import { checkTaskParent } from "@/modules/work/rules/task-parent";
import { endOfLocalDayUtc, taskViewRange } from "@/modules/work/rules/task-overdue";
import { nextTaskStatus } from "@/modules/work/rules/task-status";
import { taskRepository } from "@/server/repositories/task-repository";
import { createServiceContext, type ServiceContext } from "./context";

/** Task 服务（phase1-design.md §3.2）。所有写操作走 ServiceContext，只抛 AppError。 */

export type TaskQuery = ListTasksQuery & {
  /** 缺省用 ctx.timeZone；显式传入时用于视图区间与 DTO 派生日期。 */
  timeZone?: string;
  /** 缺省 1（周一）。 */
  weekStartsOn?: number;
};

export type { CreateTaskInput, UpdateTaskInput, TransitionStatusInput, TaskDto, TaskDetailDto };

const ACTIVITY_SUMMARY_LIMIT = 200;

function auditSnapshot(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

function completedAtIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** `dueLocalDate` → 当地 23:59:59.999 的 UTC 时刻；未给日期时原样返回显式 dueAt。 */
function resolveDueAt(dueAt: Date | undefined, dueLocalDate: string | undefined, ctx: ServiceContext): Date | null | undefined {
  if (dueLocalDate !== undefined) {
    return endOfLocalDayUtc(dueLocalDate, ctx.timeZone);
  }
  return dueAt;
}

/** 让直接子任务紧跟父任务展示；孤儿子任务（父不在本页）按顶级展示。 */
function orderChildrenAfterParents(items: TaskDto[]): TaskDto[] {
  const ids = new Set(items.map((item) => item.id));
  const children = new Map<string, TaskDto[]>();
  const roots: TaskDto[] = [];

  for (const item of items) {
    if (item.parentTaskId !== null && ids.has(item.parentTaskId)) {
      const bucket = children.get(item.parentTaskId) ?? [];
      bucket.push(item);
      children.set(item.parentTaskId, bucket);
    } else {
      roots.push(item);
    }
  }
  return roots.flatMap((root) => [root, ...(children.get(root.id) ?? [])]);
}

function parentError(code: string): AppError {
  const details = { field: "parentTaskId", code };
  switch (code) {
    case "SELF_PARENT":
      return AppError.validation("任务不能把自己设为父任务", details);
    case "CYCLE":
      return AppError.validation("父子关系会形成循环", details);
    case "DEPTH_LIMIT":
      return AppError.validation("v0.1 只支持一层子任务，父任务不能再有父任务", details);
    case "PARENT_ARCHIVED":
      return AppError.validation("父任务已归档，不能挂新子任务", details);
    default:
      return AppError.validation("父任务不合法", details);
  }
}

export const taskService = {
  async list(query: TaskQuery, ctx: ServiceContext = createServiceContext()): Promise<Paginated<TaskDto>> {
    const timeZone = query.timeZone ?? ctx.timeZone;
    const range = taskViewRange(query.view, ctx.now, timeZone, query.weekStartsOn ?? 1);

    const conditions: NonNullable<Parameters<typeof taskRepository.findPage>[0]["AND"]> = [];
    if (query.projectId !== undefined) {
      conditions.push({ projectId: query.projectId });
    }
    if (query.status !== undefined) {
      conditions.push({ status: query.status });
    }
    if (query.priority !== undefined) {
      conditions.push({ priority: query.priority });
    }
    if (query.q !== undefined) {
      conditions.push({ OR: [{ title: { contains: query.q } }, { description: { contains: query.q } }] });
    }
    if (!query.includeArchived) {
      conditions.push({ archivedAt: null });
    }
    if (range !== null) {
      conditions.push({
        dueAt: { gte: range.startUtc, lt: range.endUtcExclusive },
      });
    }

    const page = await taskRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: orderChildrenAfterParents(
        page.items.map((task) => toTaskDto(task, timeZone, ctx.now)),
      ),
      meta: page.meta,
    };
  },

  async getById(id: string, ctx: ServiceContext = createServiceContext()): Promise<TaskDetailDto> {
    const task = await taskRepository.findById(id, ctx);
    if (task === null) {
      throw AppError.notFound("任务不存在");
    }
    const subTasks = await taskRepository.findSubTasks(id, ctx);
    return toTaskDetailDto(task, subTasks, ctx.timeZone, ctx.now);
  },

  async create(input: CreateTaskInput, ctx: ServiceContext = createServiceContext()): Promise<TaskDto> {
    await this.assertParent(input.parentTaskId, undefined, ctx);
    await this.assertProject(input.projectId, ctx);

    const dueAt = resolveDueAt(input.dueAt, input.dueLocalDate, ctx);
    const created = await taskRepository.create(input, dueAt ?? null, ctx);

    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "TASK_CREATED",
        summary: created.title.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "Task",
        entityId: created.id,
      },
    });

    return toTaskDto(created, ctx.timeZone, ctx.now);
  },

  async update(
    id: string,
    patch: UpdateTaskInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<TaskDto> {
    const current = await taskRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("任务不存在");
    }

    if (patch.parentTaskId === id) {
      throw AppError.validation("任务不能把自己设为父任务");
    }
    if (patch.parentTaskId !== undefined && patch.parentTaskId !== current.parentTaskId) {
      await this.assertParent(patch.parentTaskId, id, ctx);
    }
    if (patch.projectId !== undefined && patch.projectId !== current.projectId) {
      await this.assertProject(patch.projectId, ctx);
    }

    // 显式传 dueLocalDate 时覆盖；只传 dueAt 时用它；两个都不传则不动 dueAt。
    const dueAt = resolveDueAt(patch.dueAt, patch.dueLocalDate, ctx);
    const updated = await taskRepository.update(id, patch, dueAt, ctx);
    return toTaskDto(updated, ctx.timeZone, ctx.now);
  },

  /**
   * 唯一状态变更入口：校验迁移 → 写 completedAt → 审计 + ActivityEvent。
   * 同状态迁移与非法迁移都返回 400，不写审计。
   */
  async transitionStatus(
    id: string,
    input: TransitionStatusInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<TaskDto> {
    const current = await taskRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("任务不存在");
    }

    const transition = nextTaskStatus(current.status as TaskDto["status"], input.status);
    if (transition === null) {
      throw AppError.validation(`不能从 ${current.status} 迁移到 ${input.status}`, {
        field: "status",
        from: current.status,
        to: input.status,
      });
    }

    const completedAt = transition.setsCompletedAt
      ? ctx.now
      : transition.clearsCompletedAt
        ? null
        : undefined;
    const updated = await taskRepository.transition(id, input, completedAt, ctx);

    await ctx.recordAudit({
      action: "TASK_STATUS_CHANGED",
      entityType: "Task",
      entityId: id,
      actor: ctx.actor,
      beforeJson: auditSnapshot({
        status: current.status,
        completedAt: completedAtIso(current.completedAt),
      }),
      afterJson: auditSnapshot({
        status: updated.status,
        completedAt: completedAtIso(updated.completedAt),
      }),
    });

    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "TASK_STATUS_CHANGED",
        summary: `${updated.title}：${current.status} → ${updated.status}`.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "Task",
        entityId: id,
      },
    });

    return toTaskDto(updated, ctx.timeZone, ctx.now);
  },

  async archive(id: string, ctx: ServiceContext = createServiceContext()): Promise<TaskDto> {
    const current = await taskRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("任务不存在");
    }
    if (current.archivedAt !== null) {
      return toTaskDto(current, ctx.timeZone, ctx.now);
    }

    const archived = await taskRepository.archive(id, ctx.now, ctx);
    await taskRepository.invalidateActivity(id, ctx.now, ctx);
    await ctx.recordAudit({
      action: "TASK_ARCHIVED",
      entityType: "Task",
      entityId: id,
      actor: ctx.actor,
      beforeJson: auditSnapshot({ archivedAt: null }),
      afterJson: auditSnapshot({ archivedAt: ctx.now.toISOString() }),
    });
    return toTaskDto(archived, ctx.timeZone, ctx.now);
  },

  /** 私有约定：方法用 `this` 调用，便于集成测试注入同一个 ctx。 */
  async assertParent(
    parentTaskId: string | undefined,
    taskId: string | undefined,
    ctx: ServiceContext,
  ): Promise<void> {
    if (parentTaskId === undefined) {
      return;
    }
    const rows = await taskRepository.findAllForParentCheck(ctx);
    const map = new Map(rows.map((row) => [row.id, row]));
    const result = checkTaskParent({ taskId, parentId: parentTaskId, tasksById: map });
    if (!result.ok) {
      throw parentError(result.code);
    }
  },

  async assertProject(projectId: string | undefined, ctx: ServiceContext): Promise<void> {
    if (projectId === undefined) {
      return;
    }
    const project = await ctx.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, archivedAt: true },
    });
    if (project === null) {
      throw AppError.notFound("项目不存在");
    }
    if (project.archivedAt !== null) {
      throw AppError.validation("不能向已归档的项目添加任务");
    }
  },
};

import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toLearningGoalDto, type LearningGoalDto } from "@/modules/learning/dto";
import { assertTransition } from "@/modules/learning/rules/goal-status";
import type {
  ChangeLearningGoalStatusInput,
  CreateLearningGoalInput,
  LearningGoalStatus,
  ListLearningGoalsQuery,
  UpdateLearningGoalInput,
} from "@/modules/learning/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import {
  learningGoalRepository,
  type LearningGoalPatchData,
  type LearningGoalWriteData,
} from "@/server/repositories/learning-goal-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * LearningGoal 服务（phase2-design.md §3.2 / T27）。
 *
 * - 状态唯一入口是 `changeStatus` / `archive`，`update` 不接受 status。
 * - 状态迁移在**单事务**内直写 `tx.auditEvent`（`auditService.record()` 用全局单例，
 *   进不了事务，与 T22/T24 同一处理）；其它增删改不写审计（流水数据）。
 * - 累计统计用 `_count` + `groupBy` / `aggregate`，无 N+1。
 */
export type {
  ChangeLearningGoalStatusInput,
  CreateLearningGoalInput,
  LearningGoalDto,
  LearningGoalStatus,
  ListLearningGoalsQuery,
  UpdateLearningGoalInput,
};

function toWriteData(input: CreateLearningGoalInput, ctx: ServiceContext): LearningGoalWriteData {
  return {
    title: input.title,
    subject: input.subject,
    description: input.description ?? null,
    startAt:
      input.startLocalDate === undefined
        ? null
        : endOfLocalDayUtc(input.startLocalDate, ctx.timeZone),
    targetAt:
      input.targetLocalDate === undefined
        ? null
        : endOfLocalDayUtc(input.targetLocalDate, ctx.timeZone),
  };
}

function toPatchData(
  patch: UpdateLearningGoalInput,
  ctx: ServiceContext,
): LearningGoalPatchData {
  const data: LearningGoalPatchData = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.subject !== undefined) data.subject = patch.subject;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.startLocalDate !== undefined) {
    data.startAt = endOfLocalDayUtc(patch.startLocalDate, ctx.timeZone);
  }
  if (patch.targetLocalDate !== undefined) {
    data.targetAt = endOfLocalDayUtc(patch.targetLocalDate, ctx.timeZone);
  }
  return data;
}

/**
 * 状态迁移的公共实现：读当前状态 → 校验 → 更新 → 同事务写审计。
 * `idempotent` 为真时（归档端点）目标状态已达成则原样返回、不写审计。
 */
async function transitionGoal(
  id: string,
  target: LearningGoalStatus,
  ctx: ServiceContext,
  idempotent: boolean,
): Promise<LearningGoalDto> {
  return ctx.prisma.$transaction(async (tx) => {
    const current = await learningGoalRepository.findById(id, tx);
    if (current === null) {
      throw AppError.notFound("学习目标不存在");
    }

    if (idempotent && current.status === target) {
      const stats = await learningGoalRepository.getStats(id, tx);
      return toLearningGoalDto(current, ctx.timeZone, stats.totalMinutes);
    }

    // 同状态与非法迁移都会在这里抛 400，事务内尚未写入任何东西。
    assertTransition(current.status as LearningGoalStatus, target);

    const updated = await learningGoalRepository.updateStatus(id, target, tx);

    await tx.auditEvent.create({
      data: {
        action: "LEARNING_GOAL_STATUS_CHANGED",
        entityType: "LearningGoal",
        entityId: id,
        actor: ctx.actor,
        beforeJson: JSON.stringify({ status: current.status }),
        afterJson: JSON.stringify({ status: updated.status }),
      },
    });

    const stats = await learningGoalRepository.getStats(id, tx);
    return toLearningGoalDto(updated, ctx.timeZone, stats.totalMinutes);
  });
}

export const learningGoalService = {
  async list(
    query: ListLearningGoalsQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<LearningGoalDto>> {
    const conditions: Prisma.LearningGoalWhereInput[] = [];
    if (query.status !== undefined) {
      conditions.push({ status: query.status });
    }
    if (query.subject !== undefined) {
      conditions.push({ subject: query.subject });
    }
    if (query.q !== undefined) {
      // SQLite 不支持 `mode: "insensitive"`（冲突 C6）；中文不受影响。
      conditions.push({
        OR: [{ title: { contains: query.q } }, { subject: { contains: query.q } }],
      });
    }

    const page = await learningGoalRepository.findPage({ AND: conditions }, query, ctx);
    const totals = await learningGoalRepository.sumMinutesByGoal(
      page.items.map((goal) => goal.id),
      ctx.prisma,
    );

    return {
      items: page.items.map((goal) =>
        toLearningGoalDto(goal, ctx.timeZone, totals.get(goal.id) ?? 0),
      ),
      meta: page.meta,
    };
  },

  async getById(
    id: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<LearningGoalDto> {
    const goal = await learningGoalRepository.findById(id, ctx.prisma);
    if (goal === null) {
      throw AppError.notFound("学习目标不存在");
    }
    const stats = await learningGoalRepository.getStats(id, ctx.prisma);
    return toLearningGoalDto(goal, ctx.timeZone, stats.totalMinutes);
  },

  /** 新建目标：`status` 由数据库默认值写为 NOT_STARTED，请求体不接受 status。 */
  async create(
    input: CreateLearningGoalInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<LearningGoalDto> {
    const created = await learningGoalRepository.create(toWriteData(input, ctx), ctx.prisma);
    return toLearningGoalDto(created, ctx.timeZone, 0);
  },

  /** 更新目标字段；`status` 不在 update schema 里（`.strict()` 拒绝）。 */
  async update(
    id: string,
    patch: UpdateLearningGoalInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<LearningGoalDto> {
    const current = await learningGoalRepository.findById(id, ctx.prisma);
    if (current === null) {
      throw AppError.notFound("学习目标不存在");
    }
    const updated = await learningGoalRepository.update(id, toPatchData(patch, ctx), ctx.prisma);
    const stats = await learningGoalRepository.getStats(id, ctx.prisma);
    return toLearningGoalDto(updated, ctx.timeZone, stats.totalMinutes);
  },

  /** 唯一状态变更入口：走状态机，同状态 / 非法迁移 400 且不写审计。 */
  async changeStatus(
    id: string,
    input: ChangeLearningGoalStatusInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<LearningGoalDto> {
    return transitionGoal(id, input.status, ctx, false);
  },

  /**
   * 归档（D7：目标只归档、不硬删）。重复归档幂等：已归档时原样返回、不写审计。
   */
  async archive(
    id: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<LearningGoalDto> {
    return transitionGoal(id, "ARCHIVED", ctx, true);
  },
};

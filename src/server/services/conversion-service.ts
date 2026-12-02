import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import { toQuickCaptureDto, type QuickCaptureDto } from "@/modules/capture/dto";
import {
  CONVERSION_TARGET_ENTITY_TYPES,
  CONVERSION_TARGET_LABELS,
  CONVERTIBLE_CAPTURE_STATUSES,
  type ConversionTarget,
} from "@/modules/capture/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import { createRaidSchema } from "@/modules/work/schemas/raid";
import { createTaskSchema } from "@/modules/work/schemas/task";
import { createWorkLogSchema } from "@/modules/work/schemas/work-log";
import { CAPTURE_SELECT } from "@/server/repositories/capture-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * Capture 转换确认流（phase1-design.md §3.6 / T22）。
 *
 * 三条不可动摇的规则：
 * 1. **单事务**：抢锁、建目标、状态、审计、ActivityEvent 全在一个 `$transaction` 里；
 * 2. **抢占靠条件更新**：`updateMany where status IN (DRAFT,PENDING_TRIAGE)`，
 *    `count === 0` 就是"已被转换"，返回 409；绝不先查状态再写（并发双击会双建）；
 * 3. **原文只读**：本服务只读 `rawText`（连审计都不带全文），任何失败整体回滚，
 *    Capture 保持 DRAFT、原文一字不改。
 *
 * 目标实体的 `sourceCaptureId` 由**服务端注入**：TASK 的 create schema 允许客户端传
 * 这个字段，所以写入时统一覆盖成入参 `captureId`，客户端无法把来源指向别的记录。
 */

/**
 * 可转换状态：草稿与待整理。ARCHIVED / CONFIRMED 都不再转换。
 * 常量放在 `modules/capture/schemas.ts`，收件箱判断"是否显示转换入口"用的是同一份。
 */

export type ConvertCaptureInput = {
  captureId: string;
  target: ConversionTarget;
  /** 已通过 `convertCaptureSchema` 的原始对象，字段细节在此按目标校验。 */
  payload: Record<string, unknown>;
  /** 客户端生成的 UUID；只做格式校验，防重复转换靠 status 条件更新。 */
  idempotencyKey: string;
};

/**
 * 转换结果。
 *
 * 与施工图签名的对齐方式（team-lead 拍板）：保留 `entityType`（与 §2/§3.6 一致，
 * 取值为 `WorkLog` / `Task` / `RaidItem`），把 `entity: unknown` 收敛为 `entityId`——
 * UI 只需要目标引用，返回三种完整 DTO 会让 DTO 组装逻辑在这里重复一遍。
 */
export type ConvertCaptureResult = {
  /** 已置为 CONFIRMED 的 Capture（原文逐字保留）。 */
  capture: QuickCaptureDto;
  target: ConversionTarget;
  /** 新建目标实体的类型名，与审计 `entityType` 同源（`CONVERSION_TARGET_ENTITY_TYPES`）。 */
  entityType: string;
  entityId: string;
};

/** 目标实体落库只需主键；字段映射见各分支。 */
async function createTarget(
  tx: Prisma.TransactionClient,
  input: ConvertCaptureInput,
  ctx: ServiceContext,
): Promise<string> {
  switch (input.target) {
    case "WORKLOG": {
      const payload = createWorkLogSchema.parse(input.payload);
      const created = await tx.workLog.create({
        data: {
          content: payload.content,
          occurredAt: payload.occurredAt ?? ctx.now,
          ...(payload.projectId === undefined ? {} : { projectId: payload.projectId }),
          ...(payload.category === undefined ? {} : { category: payload.category }),
          ...(payload.outcome === undefined ? {} : { outcome: payload.outcome }),
          ...(payload.blocker === undefined ? {} : { blocker: payload.blocker }),
          ...(payload.nextAction === undefined ? {} : { nextAction: payload.nextAction }),
          ...(payload.durationMinutes === undefined
            ? {}
            : { durationMinutes: payload.durationMinutes }),
          sourceCaptureId: input.captureId,
        },
        select: { id: true },
      });
      return created.id;
    }
    case "TASK": {
      const payload = createTaskSchema.parse(input.payload);
      // 一层子任务规则在 taskService 里实现；转换事务内不复制那套父子校验，
      // 直接拒绝 parentTaskId，避免绕过"只允许一层子任务"（§4.2）。
      if (payload.parentTaskId !== undefined) {
        throw AppError.validation("转换不支持创建子任务，请先转换再在任务页调整层级", {
          field: "payload.parentTaskId",
        });
      }
      // 日期输入按 owner 时区落到当地 23:59:59.999（§5.2），不用浏览器时区。
      const dueAt =
        payload.dueLocalDate === undefined
          ? payload.dueAt
          : endOfLocalDayUtc(payload.dueLocalDate, ctx.timeZone);
      const created = await tx.task.create({
        data: {
          title: payload.title,
          ...(payload.projectId === undefined ? {} : { projectId: payload.projectId }),
          ...(payload.description === undefined ? {} : { description: payload.description }),
          ...(payload.status === undefined ? {} : { status: payload.status }),
          ...(payload.priority === undefined ? {} : { priority: payload.priority }),
          ...(payload.assigneeLabel === undefined ? {} : { assigneeLabel: payload.assigneeLabel }),
          ...(payload.plannedStartAt === undefined
            ? {}
            : { plannedStartAt: payload.plannedStartAt }),
          ...(dueAt === undefined ? {} : { dueAt }),
          ...(payload.estimateMinutes === undefined
            ? {}
            : { estimateMinutes: payload.estimateMinutes }),
          ...(payload.tags === undefined ? {} : { tagsJson: JSON.stringify(payload.tags) }),
          // 服务端注入，覆盖 payload 里可能出现的 sourceCaptureId。
          sourceCaptureId: input.captureId,
        },
        select: { id: true },
      });
      return created.id;
    }
    case "RAID": {
      // createRaidSchema 已内含"非 RISK 不许 likelihood / riskScoreOverride"的校验。
      const payload = createRaidSchema.parse(input.payload);
      const created = await tx.raidItem.create({
        data: {
          type: payload.type,
          title: payload.title,
          ...(payload.projectId === undefined ? {} : { projectId: payload.projectId }),
          ...(payload.description === undefined ? {} : { description: payload.description }),
          ...(payload.severity === undefined ? {} : { severity: payload.severity }),
          ...(payload.likelihood === undefined ? {} : { likelihood: payload.likelihood }),
          ...(payload.riskScoreOverride === undefined
            ? {}
            : { riskScoreOverride: payload.riskScoreOverride }),
          ...(payload.ownerLabel === undefined ? {} : { ownerLabel: payload.ownerLabel }),
          ...(payload.identifiedAt === undefined ? {} : { identifiedAt: payload.identifiedAt }),
          ...(payload.targetResolutionAt === undefined
            ? {}
            : { targetResolutionAt: payload.targetResolutionAt }),
          ...(payload.mitigation === undefined ? {} : { mitigation: payload.mitigation }),
          ...(payload.relatedTaskId === undefined ? {} : { relatedTaskId: payload.relatedTaskId }),
          ...(payload.relatedMilestoneId === undefined
            ? {}
            : { relatedMilestoneId: payload.relatedMilestoneId }),
          sourceCaptureId: input.captureId,
        },
        select: { id: true },
      });
      return created.id;
    }
    default: {
      // zod 已限定三个目标；这里是穷尽性保护，新增目标类型时编译期就会报错。
      const exhaustive: never = input.target;
      throw AppError.validation(`不支持的转换目标：${String(exhaustive)}`);
    }
  }
}

export const conversionService = {
  /**
   * 单事务转换：抢锁 → 建目标 → 审计 + ActivityEvent → 回读 Capture。
   *
   * 审计与 ActivityEvent 在事务内**直接写** `tx.auditEvent` / `tx.activityEvent`：
   * `auditService.record()` 用的是全局 prisma 单例且吞掉异常，无法参与本事务，
   * 若在事务里调用就会出现"目标建好了但审计丢了"的裂缝（§10 要求可追溯）。
   * `CAPTURE_CONVERTED` 的 afterJson 只放 `{target, entityId}`，不含原文。
   */
  async convert(
    input: ConvertCaptureInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<ConvertCaptureResult> {
    return ctx.prisma.$transaction(async (tx) => {
      // 1) 抢锁：条件更新是唯一权威判断，并发第二次必然 count=0。
      const claimed = await tx.quickCapture.updateMany({
        where: { id: input.captureId, status: { in: [...CONVERTIBLE_CAPTURE_STATUSES] } },
        data: { status: "CONFIRMED", confirmedAt: ctx.now },
      });

      if (claimed.count === 0) {
        // 抢锁失败后回查只用于区分 404/409，不参与是否可转换的判断。
        const existing = await tx.quickCapture.findUnique({
          where: { id: input.captureId },
          select: { status: true },
        });
        if (existing === null) {
          throw AppError.notFound("快速记录不存在");
        }
        throw AppError.conflict("该记录已转换");
      }

      // 2) 建目标：payload 校验失败 / 外键失败都会把上面的状态更新一起回滚。
      const entityId = await createTarget(tx, input, ctx);
      // 审计、ActivityEvent、返回体共用同一份类型映射（`WorkLog` / `Task` / `RaidItem`）。
      const entityType = CONVERSION_TARGET_ENTITY_TYPES[input.target];

      // 3) 审计 + ActivityEvent（同一事务，§10 约定）
      await tx.auditEvent.create({
        data: {
          action: "CAPTURE_CONVERTED",
          entityType: "QuickCapture",
          entityId: input.captureId,
          actor: ctx.actor,
          afterJson: JSON.stringify({ target: input.target, entityId }),
        },
      });
      await tx.activityEvent.create({
        data: {
          domain: "WORK",
          eventType: "CAPTURE_CONVERTED",
          // 只写目标类型，不写原文（原文只存在 QuickCapture 一处）。
          summary: `快速记录转为${CONVERSION_TARGET_LABELS[input.target]}`,
          occurredAt: ctx.now,
          entityType,
          entityId,
        },
      });

      // 4) 回读同一条 Capture 组装 DTO：原文、状态都来自事务内已提交的值。
      const stored = await tx.quickCapture.findUnique({
        where: { id: input.captureId },
        select: CAPTURE_SELECT,
      });
      if (stored === null) {
        throw AppError.internal("转换后无法回读快速记录");
      }

      return {
        capture: toQuickCaptureDto(stored, ctx.timeZone),
        target: input.target,
        entityType,
        entityId,
      };
    });
  },
};

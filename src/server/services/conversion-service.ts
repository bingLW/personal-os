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
 *
 * 关联字段（`projectId` / `relatedTaskId` / `relatedMilestoneId`）指向不存在的记录时，
 * 数据库外键会失败：这里把 P2003 翻译成 400 字段校验错误（`details.fieldErrors`），
 * 并让事务照常回滚——既不把用户输入问题报成 500，也不把失败吞成成功。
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

/** 外键字段 → 中文提示；探测顺序按"越具体的关联越先匹配"。 */
const FOREIGN_KEY_FIELDS: readonly { match: string; key: string; message: string }[] = [
  { match: "relatedTaskId", key: "relatedTaskId", message: "关联的任务不存在" },
  { match: "relatedMilestoneId", key: "relatedMilestoneId", message: "关联的里程碑不存在" },
  { match: "parentTaskId", key: "parentTaskId", message: "关联的父任务不存在" },
  { match: "projectId", key: "projectId", message: "关联的项目不存在" },
];

/** Prisma 错误码（鸭子类型）：不依赖 `@prisma/client` 的运行时类。 */
function prismaErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/** Prisma P2003 或驱动层文案；两者都算外键约束失败。 */
function isForeignKeyViolation(error: unknown): boolean {
  if (prismaErrorCode(error) === "P2003") {
    return true;
  }
  return error instanceof Error && /foreign key constraint/i.test(error.message);
}

/**
 * 找到真正违反外键的字段。
 *
 * 优先用 Prisma `meta.field_name`（形如 `work_log_projectId_fkey (index)`）；
 * better-sqlite3 驱动有时只给一句通版文案，此时退回"payload 里恰好只有一个外键字段"的推断；
 * 两者都判断不出来才落到 `payload` 这种粗粒度键，绝不假装成功。
 */
function resolveForeignKeyField(
  error: unknown,
  input: ConvertCaptureInput,
): { key: string; message: string } {
  const meta = typeof error === "object" && error !== null ? (error as { meta?: unknown }).meta : undefined;
  const metaFieldName =
    typeof meta === "object" && meta !== null && "field_name" in meta
      ? String((meta as { field_name?: unknown }).field_name)
      : "";
  if (metaFieldName !== "") {
    for (const entry of FOREIGN_KEY_FIELDS) {
      if (metaFieldName.includes(entry.match)) {
        return entry;
      }
    }
  }

  const present = FOREIGN_KEY_FIELDS.filter((entry) => input.payload[entry.key] !== undefined);
  if (present.length === 1) {
    return present[0]!;
  }
  return { key: "payload", message: "关联的记录不存在" };
}

/**
 * 把外键约束失败翻译成**字段校验错误**（400），而不是 500。
 *
 * 动机：`payload.projectId` 指向不存在的项目属于用户输入问题，不是服务端故障。
 * 之所以仍然让写入跑到数据库再翻译（而不是先查存在性）——事务的原子性由数据库外键兜底，
 * 少一次"查-写"窗口；抛出的 `AppError` 依旧会让整个事务回滚，原文与状态不受影响。
 *
 * 返回 `null` 表示不是外键错误，调用方原样抛出。
 */
function mapForeignKeyError(error: unknown, input: ConvertCaptureInput): AppError | null {
  if (!isForeignKeyViolation(error)) {
    return null;
  }
  const field = resolveForeignKeyField(error, input);
  return AppError.validation(field.message, {
    // `field` 是给日志/测试用的全限定路径；`fieldErrors` 是客户端逐字段展示用的键。
    field: `payload.${field.key}`,
    fieldErrors: { [field.key]: [field.message] },
  });
}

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
      //    外键失败翻译成字段校验错误（400），而不是让 P2003 冒成 500。
      let entityId: string;
      try {
        entityId = await createTarget(tx, input, ctx);
      } catch (error) {
        const mapped = mapForeignKeyError(error, input);
        if (mapped !== null) {
          throw mapped;
        }
        throw error;
      }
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

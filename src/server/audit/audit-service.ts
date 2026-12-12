import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/lib/logger";
import { prisma } from "@/server/db/client";

/**
 * 全项目审计动作（phase0-design.md §11.10 + phase1-design.md §10）。
 *
 * 只追加字符串，不改 schema。Phase 1 的业务状态变更沿用同一 service，
 * 这样"关键操作可追溯"只查一张 `audit_event`。
 */
export const AUDIT_ACTIONS = [
  // Phase 0：认证
  "OWNER_CREATED",
  "LOGIN_SUCCEEDED",
  "LOGIN_FAILED",
  "PASSWORD_CHANGED",
  "LOGOUT",
  // Phase 1：Project（T12）
  "PROJECT_STATUS_CHANGED",
  "PROJECT_ARCHIVED",
  // Phase 1：Task（T14）
  "TASK_STATUS_CHANGED",
  "TASK_ARCHIVED",
  // Phase 1：Milestone（T16）
  "MILESTONE_DATE_CHANGED",
  "MILESTONE_COMPLETED",
  // Phase 1：RAID（T17）
  "RAID_STATUS_CHANGED",
  "RAID_CLOSED",
  // Phase 1：Capture 转换（T22）
  "CAPTURE_CONVERTED",
  // Phase 1：Capture 删除（T24 / B7 收口）
  "CAPTURE_DELETED",
  // Phase 2：Learning 目标状态迁移（T27）
  "LEARNING_GOAL_STATUS_CHANGED",
  // Phase 2：复盘（T31）
  "DAILY_REVIEW_SAVED",
  "WEEKLY_REVIEW_SAVED",
  // Phase 4：受控 AI（T42–T44）
  "AI_SUGGESTION_GENERATED",
  "AI_DRAFT_GENERATED",
  "AI_RISKS_GENERATED",
  // Phase 5：日记同步与分析
  "DIARY_SYNC_COMPLETED",
  "DIARY_MIRROR_CLEARED",
  "DIARY_ANALYSIS_GENERATED",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ACTORS = ["OWNER", "SYSTEM", "AI_PROPOSAL"] as const;
export type AuditActor = (typeof AUDIT_ACTORS)[number];

export type AuditEventInput = {
  action: AuditAction;
  entityType: string;
  entityId: string;
  actor?: AuditActor;
  /** 已脱敏的摘要，**禁止**塞入密码 / token / 完整敏感文本。 */
  beforeJson?: string;
  afterJson?: string;
  /** 客户端 IP 的 sha256 摘要，不存明文 IP。 */
  ipHash?: string;
};

/**
 * 审计骨架：写 `audit_event`。
 *
 * 审计写入失败**不应**中断主流程（登录/改密必须能成功），
 * 因此这里捕获异常并记日志，不向上抛。
 */
export const auditService = {
  /** 默认写生产单例；注入 ServiceContext 时传入同一 Prisma，保证测试与主流程同库。 */
  async record(event: AuditEventInput, client: PrismaClient = prisma): Promise<void> {
    try {
      await client.auditEvent.create({
        data: {
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId,
          actor: event.actor ?? "OWNER",
          ...(event.beforeJson === undefined ? {} : { beforeJson: event.beforeJson }),
          ...(event.afterJson === undefined ? {} : { afterJson: event.afterJson }),
          ...(event.ipHash === undefined ? {} : { ipHash: event.ipHash }),
        },
      });
    } catch (error) {
      logger.error("审计事件写入失败", error, {
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
      });
    }
  },
};

export type AuditService = typeof auditService;

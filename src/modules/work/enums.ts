/**
 * 工作领域枚举常量 + 中文标签（phase1-design.md §1.1）。
 *
 * SQLite 没有原生 enum，取值由这一份常量在应用层约束。
 * **所有** label 映射都在这里，服务端 DTO 与前端组件共用，避免文案漂移。
 * 注意：SQLite 中 `Project.phase` 存的是用户可自定义字符串，下面的
 * `DEFAULT_PROJECT_PHASES` 只是 `<datalist>` 的候选项，不是白名单。
 */

/** 项目状态。ARCHIVED 只能由 `/archive` 写入。 */
export const PROJECT_STATUSES = [
  "NOT_STARTED",
  "ON_TRACK",
  "AT_RISK",
  "BLOCKED",
  "ON_HOLD",
  "DONE",
  "ARCHIVED",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  NOT_STARTED: "未开始",
  ON_TRACK: "进行正常",
  AT_RISK: "有风险",
  BLOCKED: "受阻",
  ON_HOLD: "暂停",
  DONE: "已完成",
  ARCHIVED: "已归档",
};

/** 默认项目阶段（可自定义，不做 z.enum 白名单）。 */
export const DEFAULT_PROJECT_PHASES = [
  "PRE_SALES",
  "KICKOFF",
  "ENV_PREP",
  "DEPLOYMENT",
  "TESTING",
  "PILOT",
  "ACCEPTANCE",
  "HANDOVER",
  "ARCHIVED",
] as const;
export type DefaultProjectPhase = (typeof DEFAULT_PROJECT_PHASES)[number];

export const PROJECT_PHASE_LABELS: Record<DefaultProjectPhase, string> = {
  PRE_SALES: "售前",
  KICKOFF: "启动",
  ENV_PREP: "环境准备",
  DEPLOYMENT: "部署",
  TESTING: "测试",
  PILOT: "试运行",
  ACCEPTANCE: "验收",
  HANDOVER: "交付",
  ARCHIVED: "归档",
};

/** 未收录的自定义阶段名原样展示。 */
export function projectPhaseLabel(phase: string): string {
  return PROJECT_PHASE_LABELS[phase as DefaultProjectPhase] ?? phase;
}

/** 任务状态（规则迁移表见 `modules/work/rules/task-status.ts`，T14 实现）。 */
export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "待办",
  IN_PROGRESS: "进行中",
  BLOCKED: "受阻",
  DONE: "已完成",
  CANCELLED: "已取消",
};

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
  URGENT: "紧急",
};

export const MILESTONE_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "ACHIEVED",
  "DELAYED",
  "CANCELLED",
] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  NOT_STARTED: "未开始",
  IN_PROGRESS: "进行中",
  ACHIEVED: "已达成",
  DELAYED: "已延期",
  CANCELLED: "已取消",
};

export const RAID_TYPES = ["RISK", "ASSUMPTION", "ISSUE", "DEPENDENCY"] as const;
export type RaidType = (typeof RAID_TYPES)[number];

export const RAID_TYPE_LABELS: Record<RaidType, string> = {
  RISK: "风险",
  ASSUMPTION: "假设",
  ISSUE: "问题",
  DEPENDENCY: "依赖",
};

export const RAID_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_EXTERNAL",
  "MITIGATED",
  "CLOSED",
  "ACCEPTED",
] as const;
export type RaidStatus = (typeof RAID_STATUSES)[number];

export const RAID_STATUS_LABELS: Record<RaidStatus, string> = {
  OPEN: "待处理",
  IN_PROGRESS: "处理中",
  WAITING_EXTERNAL: "等待外部",
  MITIGATED: "已缓解",
  CLOSED: "已关闭",
  ACCEPTED: "已接受",
};

export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_LABELS: Record<Severity, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
  CRITICAL: "严重",
};

export const LIKELIHOODS = ["LOW", "MEDIUM", "HIGH"] as const;
export type Likelihood = (typeof LIKELIHOODS)[number];

export const LIKELIHOOD_LABELS: Record<Likelihood, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
};

export const WORK_LOG_CATEGORIES = [
  "GENERAL",
  "MEETING",
  "DEPLOYMENT",
  "TESTING",
  "SUPPORT",
  "DOCUMENTATION",
  "OTHER",
] as const;
export type WorkLogCategory = (typeof WORK_LOG_CATEGORIES)[number];

export const WORK_LOG_CATEGORY_LABELS: Record<WorkLogCategory, string> = {
  GENERAL: "一般",
  MEETING: "会议",
  DEPLOYMENT: "部署",
  TESTING: "测试",
  SUPPORT: "支持",
  DOCUMENTATION: "文档",
  OTHER: "其它",
};

export const CAPTURE_DOMAINS = ["WORK", "FITNESS", "LEARNING", "PERSONAL", "UNCLASSIFIED"] as const;
export type CaptureDomain = (typeof CAPTURE_DOMAINS)[number];

export const CAPTURE_DOMAIN_LABELS: Record<CaptureDomain, string> = {
  WORK: "工作",
  FITNESS: "健身",
  LEARNING: "学习",
  PERSONAL: "个人",
  UNCLASSIFIED: "未分类",
};

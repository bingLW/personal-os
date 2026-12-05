import type { DailyFactsDto, WeeklyFactsDto } from "@/modules/review/dto";

/**
 * 复盘事实统计的展示规则（T32）。
 *
 * 只做"把 DTO 里的数字排成可读的行"这一件事，**不做任何派生计算**：
 * 没有百分比、没有环比、没有评分、没有"较上周"——§4.2 第 5 条要求复盘页把
 * 「事实统计」与「我的记录」分开，而"分开"的前提是统计侧只陈述数据库里的数量。
 *
 * 放在 `.ts` 而不是组件里，是为了能单测：行的顺序、单位、空值判定
 * 都是会被验收逐条看的，写成纯函数比写成 JSX 好断言。
 */

/** 一行事实统计。 */
export type FactRow = {
  /** 稳定 key（React 列表 + 测试断言用），不是给用户看的。 */
  key: string;
  label: string;
  /** 原始数值：`unit === "minutes"` 时是分钟数，否则是条数。 */
  value: number;
  unit: "count" | "minutes";
  /**
   * 量词。中文里"1 条训练"是错的，得说"1 次"；任务用"个"、日志用"条"。
   * 只有 `unit === "count"` 时有意义，缺省 `条`。
   */
  countUnit?: "条" | "次" | "个";
};

/** `75` → `1 小时 15 分`；`45` → `45 分钟`；`0` → `0 分钟`。 */
export function formatDuration(minutes: number): string {
  const safe = Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0;
  if (safe < 60) {
    return `${safe} 分钟`;
  }
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

/** 一条事实的展示值（数字 + 量词 / 时长）。 */
export function formatFactValue(row: FactRow): string {
  if (row.unit === "minutes") {
    return formatDuration(row.value);
  }
  return `${row.value} ${row.countUnit ?? "条"}`;
}

/**
 * 日复盘的 8 行事实。
 *
 * 顺序固定（验收会按顺序读），与 `DailyFactsDto` 的字段一一对应：
 * 任务三连（完成 / 新建 / 逾期）→ 工作日志 → 训练次数与时长 → 学习时长 → 快速记录。
 */
export function dailyFactRows(facts: DailyFactsDto): FactRow[] {
  return [
    { key: "completedTasks", label: "完成任务", value: facts.completedTasks, unit: "count", countUnit: "个" },
    { key: "createdTasks", label: "新建任务", value: facts.createdTasks, unit: "count", countUnit: "个" },
    { key: "overdueTasks", label: "逾期任务", value: facts.overdueTasks, unit: "count", countUnit: "个" },
    { key: "workLogs", label: "工作日志", value: facts.workLogs, unit: "count", countUnit: "条" },
    { key: "workoutCount", label: "训练次数", value: facts.workoutCount, unit: "count", countUnit: "次" },
    { key: "workoutMinutes", label: "训练总时长", value: facts.workoutMinutes, unit: "minutes" },
    { key: "studyMinutes", label: "学习时长", value: facts.studyMinutes, unit: "minutes" },
    { key: "captures", label: "快速记录", value: facts.captures, unit: "count", countUnit: "条" },
  ];
}

/** 周复盘的 9 行事实：任务 / 里程碑 / RAID / 日志 / 训练 / 学习。 */
export function weeklyFactRows(facts: WeeklyFactsDto): FactRow[] {
  return [
    { key: "completedTasks", label: "完成任务", value: facts.completedTasks, unit: "count", countUnit: "个" },
    { key: "overdueTasks", label: "逾期任务", value: facts.overdueTasks, unit: "count", countUnit: "个" },
    {
      key: "milestonesAchieved",
      label: "里程碑达成",
      value: facts.milestonesAchieved,
      unit: "count",
      countUnit: "个",
    },
    { key: "raidOpened", label: "新增 RAID", value: facts.raidOpened, unit: "count", countUnit: "条" },
    { key: "raidClosed", label: "关闭 RAID", value: facts.raidClosed, unit: "count", countUnit: "条" },
    { key: "workLogs", label: "工作日志", value: facts.workLogs, unit: "count", countUnit: "条" },
    { key: "workoutCount", label: "训练次数", value: facts.workoutCount, unit: "count", countUnit: "次" },
    { key: "workoutMinutes", label: "训练总时长", value: facts.workoutMinutes, unit: "minutes" },
    { key: "studyMinutes", label: "学习时长", value: facts.studyMinutes, unit: "minutes" },
  ];
}

/** 所有数字都为 0 → 这一天/这一周确实什么都没发生。 */
export function isFactsEmpty(rows: readonly FactRow[]): boolean {
  return rows.every((row) => row.value === 0);
}

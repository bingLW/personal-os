import type { AnalyticsDomain, AnalyticsRangeKey } from "./schemas";

/**
 * 分析中心 DTO（A02）。
 *
 * 每个数字都标明它是"区间事件"还是"当前快照"：
 * - 区间事件：`completedTasks` / `workoutCount` / `studyMinutes` / 各 weekly 序列；
 * - 当前快照：`activeProjects` / `overdueTasks` / `openRaidItems` / 各类状态分布。
 *
 * 不出现评分、健康度、完成率、综合分。
 */

export type AnalyticsRangeDto = {
  key: AnalyticsRangeKey;
  fromLocalDate: string;
  toLocalDate: string;
  days: number;
  timeZone: string;
  weekStartsOn: number;
  generatedAt: string;
};

export type AnalyticsOverviewDto = {
  activeProjects: number;
  completedTasks: number;
  overdueTasks: number;
  openRaidItems: number;
  workoutCount: number;
  workoutMinutes: number;
  studySessions: number;
  studyMinutes: number;
  workLogs: number;
};

export type DistributionItemDto = {
  key: string;
  label: string;
  count: number;
};

export type WeeklyCountDto = {
  weekStartLocalDate: string;
  startLocalDate: string;
  endLocalDate: string;
  count: number;
};

export type WeeklyMinutesDto = {
  weekStartLocalDate: string;
  startLocalDate: string;
  endLocalDate: string;
  count: number;
  minutes: number;
};

export type AnalyticsMilestonesDto = {
  achievedInRange: number;
  upcoming: number;
  overdue: number;
};

export type AnalyticsWorkDto = {
  projectStatus: DistributionItemDto[];
  taskCreatedWeekly: WeeklyCountDto[];
  taskCompletedWeekly: WeeklyCountDto[];
  taskStatus: DistributionItemDto[];
  milestones: AnalyticsMilestonesDto;
  raidByType: DistributionItemDto[];
  raidByStatus: DistributionItemDto[];
  raidOpenBySeverity: DistributionItemDto[];
  raidAging: DistributionItemDto[];
};

export type BodyMetricSeriesDto = {
  /** 指标类型 + 单位，保证 kg / % / cm 不会混在同一张图。 */
  key: string;
  label: string;
  unit: string;
  points: { localDate: string; value: number }[];
};

export type WorkoutTypeDistributionDto = {
  key: string;
  label: string;
  count: number;
  minutes: number;
};

export type VolumeSummaryDto = {
  totalKg: number;
  includedSets: number;
  excludedSets: number;
};

export type AnalyticsFitnessDto = {
  weekly: WeeklyMinutesDto[];
  byType: WorkoutTypeDistributionDto[];
  bodyMetrics: BodyMetricSeriesDto[];
  volume: VolumeSummaryDto;
};

export type LearningGoalShareDto = {
  key: string;
  title: string;
  status: string;
  minutes: number;
  sessions: number;
  archived: boolean;
};

export type AnalyticsLearningDto = {
  weekly: WeeklyMinutesDto[];
  byGoal: LearningGoalShareDto[];
  goalStatus: DistributionItemDto[];
  goalTotals: LearningGoalShareDto[];
};

export type CrossWeekDto = {
  weekStartLocalDate: string;
  startLocalDate: string;
  endLocalDate: string;
  workLogs: number;
  workouts: number;
  workoutMinutes: number;
  studySessions: number;
  studyMinutes: number;
};

export type AnalyticsCrossDto = {
  weekly: CrossWeekDto[];
};

export type AnalyticsDto = {
  range: AnalyticsRangeDto;
  domain: AnalyticsDomain;
  overview: AnalyticsOverviewDto;
  work: AnalyticsWorkDto;
  fitness: AnalyticsFitnessDto;
  learning: AnalyticsLearningDto;
  cross: AnalyticsCrossDto;
};

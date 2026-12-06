import type { ImportData } from "./schema";
import type { ImportIssue } from "./types";

export type { ImportIssue };

type IdSets = {
  projects: Set<string>;
  captures: Set<string>;
  tasks: Set<string>;
  milestones: Set<string>;
  exercises: Set<string>;
  sessions: Set<string>;
  goals: Set<string>;
};

function duplicateIssues(
  rows: readonly { id: string }[],
  table: string,
  label: string,
): ImportIssue[] {
  const seen = new Set<string>();
  const issues: ImportIssue[] = [];
  rows.forEach((row, index) => {
    if (seen.has(row.id)) {
      issues.push({
        path: `data.${table}[${index}].id`,
        message: `${label}存在重复 ID：${row.id}`,
      });
    }
    seen.add(row.id);
  });
  return issues;
}

function uniqueValueIssues(
  values: readonly (string | null)[],
  pathFor: (index: number) => string,
  label: string,
): ImportIssue[] {
  const seen = new Map<string, number>();
  const issues: ImportIssue[] = [];
  values.forEach((value, index) => {
    if (value === null || value === "") {
      return;
    }
    const first = seen.get(value);
    if (first !== undefined) {
      issues.push({
        path: pathFor(index),
        message: `${label}重复：${value}（与第 ${first + 1} 条冲突）`,
      });
      return;
    }
    seen.set(value, index);
  });
  return issues;
}

/** 引用完整性 + 唯一约束（内存图校验，不写库）。 */
export function validateImportReferences(data: ImportData): ImportIssue[] {
  const ids: IdSets = {
    projects: new Set(data.projects.map((row) => row.id)),
    captures: new Set(data.quickCaptures.map((row) => row.id)),
    tasks: new Set(data.tasks.map((row) => row.id)),
    milestones: new Set(data.milestones.map((row) => row.id)),
    exercises: new Set(data.exercises.map((row) => row.id)),
    sessions: new Set(data.workoutSessions.map((row) => row.id)),
    goals: new Set(data.learningGoals.map((row) => row.id)),
  };

  const issues: ImportIssue[] = [
    ...duplicateIssues(data.projects, "projects", "项目"),
    ...duplicateIssues(data.quickCaptures, "quickCaptures", "快速记录"),
    ...duplicateIssues(data.tasks, "tasks", "任务"),
    ...duplicateIssues(data.milestones, "milestones", "里程碑"),
    ...duplicateIssues(data.raidItems, "raidItems", "RAID 条目"),
    ...duplicateIssues(data.workLogs, "workLogs", "工作日志"),
    ...duplicateIssues(data.exercises, "exercises", "动作"),
    ...duplicateIssues(data.workoutSessions, "workoutSessions", "训练记录"),
    ...duplicateIssues(data.exerciseSets, "exerciseSets", "训练组"),
    ...duplicateIssues(data.bodyMetrics, "bodyMetrics", "身体指标"),
    ...duplicateIssues(data.learningGoals, "learningGoals", "学习目标"),
    ...duplicateIssues(data.studySessions, "studySessions", "学习记录"),
    ...duplicateIssues(data.dailyReviews, "dailyReviews", "日复盘"),
    ...duplicateIssues(data.weeklyReviews, "weeklyReviews", "周复盘"),
  ];

  const check = (value: string | null, set: Set<string>, path: string, label: string): void => {
    if (value !== null && !set.has(value)) {
      issues.push({ path, message: `引用的${label}不存在：${value}` });
    }
  };

  data.quickCaptures.forEach((row, index) => {
    check(row.projectId, ids.projects, `data.quickCaptures[${index}].projectId`, "项目");
  });

  const tasksById = new Map(data.tasks.map((row) => [row.id, row]));
  data.tasks.forEach((row, index) => {
    check(row.projectId, ids.projects, `data.tasks[${index}].projectId`, "项目");
    check(row.parentTaskId, ids.tasks, `data.tasks[${index}].parentTaskId`, "父任务");
    check(row.sourceCaptureId, ids.captures, `data.tasks[${index}].sourceCaptureId`, "快速记录");
    if (row.parentTaskId === row.id) {
      issues.push({ path: `data.tasks[${index}].parentTaskId`, message: "任务不能把自己作为父任务" });
    }
  });

  // 父子链成环会让导入无法分层写入，必须在预览阶段拦下。
  data.tasks.forEach((row, index) => {
    const visited = new Set<string>([row.id]);
    let parentId = row.parentTaskId;
    while (parentId !== null) {
      if (visited.has(parentId)) {
        issues.push({
          path: `data.tasks[${index}].parentTaskId`,
          message: "任务父子关系存在循环引用",
        });
        break;
      }
      visited.add(parentId);
      parentId = tasksById.get(parentId)?.parentTaskId ?? null;
    }
  });

  data.milestones.forEach((row, index) => {
    check(row.projectId, ids.projects, `data.milestones[${index}].projectId`, "项目");
  });

  data.raidItems.forEach((row, index) => {
    check(row.projectId, ids.projects, `data.raidItems[${index}].projectId`, "项目");
    check(row.relatedTaskId, ids.tasks, `data.raidItems[${index}].relatedTaskId`, "任务");
    check(
      row.relatedMilestoneId,
      ids.milestones,
      `data.raidItems[${index}].relatedMilestoneId`,
      "里程碑",
    );
    check(row.sourceCaptureId, ids.captures, `data.raidItems[${index}].sourceCaptureId`, "快速记录");
  });

  data.workLogs.forEach((row, index) => {
    check(row.projectId, ids.projects, `data.workLogs[${index}].projectId`, "项目");
    check(row.sourceCaptureId, ids.captures, `data.workLogs[${index}].sourceCaptureId`, "快速记录");
  });

  data.exerciseSets.forEach((row, index) => {
    check(row.sessionId, ids.sessions, `data.exerciseSets[${index}].sessionId`, "训练记录");
    check(row.exerciseId, ids.exercises, `data.exerciseSets[${index}].exerciseId`, "动作");
  });

  data.studySessions.forEach((row, index) => {
    check(row.goalId, ids.goals, `data.studySessions[${index}].goalId`, "学习目标");
  });

  // 数据库唯一约束的预检：失败时给出可定位的路径，而不是一句 P2002。
  issues.push(
    ...uniqueValueIssues(
      data.projects.map((row) => row.code),
      (index) => `data.projects[${index}].code`,
      "项目编号",
    ),
    ...uniqueValueIssues(
      data.quickCaptures.map((row) => row.clientCaptureId),
      (index) => `data.quickCaptures[${index}].clientCaptureId`,
      "快速记录幂等键",
    ),
    ...uniqueValueIssues(
      data.exercises.map((row) => row.name),
      (index) => `data.exercises[${index}].name`,
      "动作名称",
    ),
    ...uniqueValueIssues(
      data.dailyReviews.map((row) => row.localDate),
      (index) => `data.dailyReviews[${index}].localDate`,
      "日复盘日期",
    ),
    ...uniqueValueIssues(
      data.weeklyReviews.map((row) => row.weekStartLocalDate),
      (index) => `data.weeklyReviews[${index}].weekStartLocalDate`,
      "周复盘周首日",
    ),
    ...uniqueValueIssues(
      data.exerciseSets.map((row) => `${row.sessionId}#${row.setOrder}`),
      (index) => `data.exerciseSets[${index}].setOrder`,
      "训练组序号",
    ),
  );

  return issues;
}

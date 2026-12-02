import type { Task } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import { parseJsonText } from "@/lib/schemas/common";
import type { TaskPriority, TaskStatus } from "@/modules/work/enums";
import {
  taskDueState,
  type TaskDueState,
} from "@/modules/work/rules/task-overdue";
import { z } from "zod";

/** Task DTO（phase1-design.md §5.3）：时间一律 ISO 字符串，派生本地日期由服务端算。 */
function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function localDate(value: Date | null, timeZone: string): string | null {
  return value === null ? null : toLocalDate(value, timeZone);
}

const tagsSchema = z.array(z.string());

export type TaskDto = {
  id: string;
  projectId: string | null;
  parentTaskId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeLabel: string | null;
  plannedStartAt: string | null;
  dueAt: string | null;
  dueLocalDate: string | null;
  completedAt: string | null;
  estimateMinutes: number | null;
  actualMinutes: number | null;
  tags: string[];
  sourceCaptureId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** 纯函数算出的到期状态，前端直接渲染，不重复实现规则。 */
  dueState: TaskDueState;
};

export function toTaskDto(task: Task, timeZone: string, now: Date = new Date()): TaskDto {
  return {
    id: task.id,
    projectId: task.projectId,
    parentTaskId: task.parentTaskId,
    title: task.title,
    description: task.description,
    status: task.status as TaskStatus,
    priority: task.priority as TaskPriority,
    assigneeLabel: task.assigneeLabel,
    plannedStartAt: iso(task.plannedStartAt),
    dueAt: iso(task.dueAt),
    dueLocalDate: localDate(task.dueAt, timeZone),
    completedAt: iso(task.completedAt),
    estimateMinutes: task.estimateMinutes,
    actualMinutes: task.actualMinutes,
    tags: parseJsonText<string[]>(task.tagsJson, tagsSchema) ?? [],
    sourceCaptureId: task.sourceCaptureId,
    archivedAt: iso(task.archivedAt),
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    dueState: taskDueState(
      { status: task.status as TaskStatus, dueAt: task.dueAt },
      now,
      timeZone,
    ),
  };
}

export type TaskDetailDto = TaskDto & {
  /** v0.1 只一层：这里是直接子任务，不会有孙任务。 */
  subTasks: TaskDto[];
};

export function toTaskDetailDto(
  task: Task,
  subTasks: readonly Task[],
  timeZone: string,
  now: Date = new Date(),
): TaskDetailDto {
  return {
    ...toTaskDto(task, timeZone, now),
    subTasks: subTasks.map((sub) => toTaskDto(sub, timeZone, now)),
  };
}

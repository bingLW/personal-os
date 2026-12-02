"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { cx } from "@/lib/cx";
import { postJson } from "@/lib/api/client";
import { TASK_PRIORITY_LABELS, TASK_STATUSES, TASK_STATUS_LABELS } from "@/modules/work/enums";
import type { TaskDto } from "@/modules/work/dto/task";
import { OverdueMark } from "./OverdueMark";
import { TaskStatusBadge } from "./TaskStatusBadge";

export type TaskRowProps = {
  task: TaskDto;
  /** 直接子任务：父行下方缩进，并显示「子任务」文字而不只是视觉缩进。 */
  isChild: boolean;
  completedAtLabel: string | null;
  projectName: string | null;
  variant?: "table" | "card";
};

/**
 * 任务行 / 移动卡片。
 *
 * 状态下拉是唯一的列表内交互：提交后 `router.refresh()` 拉服务端新 DTO，
 * 完成时间因此立刻显示正确（不靠客户端猜时间）。
 */
export function TaskRow({
  task,
  isChild,
  completedAtLabel,
  projectName,
  variant = "table",
}: TaskRowProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function changeStatus(status: string): Promise<void> {
    if (busy || status === task.status) {
      return;
    }
    setBusy(true);
    setError("");
    const result = await postJson(`/api/tasks/${task.id}/status`, { status });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.refresh();
  }

  return (
    <div className={cx("min-w-0", isChild && "border-border border-l-2 pl-3 md:pl-5")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {isChild ? (
            <span className="text-ink-subtle block text-xs">
              <span aria-hidden="true">↳ </span>子任务
            </span>
          ) : null}
          <p className="text-ink break-words font-medium">{task.title}</p>
        </div>
        <TaskStatusBadge status={task.status} />
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <OverdueMark
          dueState={task.dueState}
          dueLocalDate={task.dueLocalDate}
          completedAtLabel={completedAtLabel}
        />
        <span className="text-ink-subtle">
          优先级 {TASK_PRIORITY_LABELS[task.priority as keyof typeof TASK_PRIORITY_LABELS] ?? task.priority}
        </span>
        {variant === "card" && projectName !== null ? (
          <span className="text-ink-subtle">项目 {projectName}</span>
        ) : null}
      </div>

      <label className="mt-2 flex min-w-0 flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-subtle shrink-0">更改状态</span>
        <span className="min-w-0 flex-1 basis-32">
          <Select
            value={task.status}
            disabled={busy}
            aria-busy={busy}
            aria-label={`更改任务 ${task.title} 的状态`}
            onChange={(event) => void changeStatus(event.target.value)}
            className="min-h-11 text-sm"
          >
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {TASK_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </span>
      </label>

      {error === "" ? null : (
        <p role="alert" className="text-danger mt-1 text-xs">
          {error}
        </p>
      )}
    </div>
  );
}

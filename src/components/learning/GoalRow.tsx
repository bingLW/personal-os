"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import type { LearningGoalDto } from "@/modules/learning/dto";
import { GOAL_STATUS_TRANSITIONS } from "@/modules/learning/rules/goal-status";
import {
  LEARNING_GOAL_STATUS_LABELS,
  type LearningGoalStatus,
} from "@/modules/learning/schemas";
import { requestGoalTransition } from "./goal-actions";

/**
 * 学习目标行（T28）。
 *
 * **可用动作完全由状态机派生**：`GOAL_STATUS_TRANSITIONS[goal.status]` 给出可迁移的
 * 目标状态集合，本组件只负责把「目标状态」翻译成按钮文案。这样后端改状态机时
 * 前端不会出现"能点但会被 400"的按钮，也不会漏掉新允许的迁移。
 *
 * 累计时长与记录数直接展示 DTO 的 `totalMinutes` / `studyCount`，**不在前端重算**：
 * 服务端已经用 `_count` + `aggregate` 算好，前端再算一遍只会引入两套口径。
 *
 * 归档走 `/archive`（幂等），其余迁移走 `/status`；目标**没有删除入口**（D7）。
 */
const STATUS_TONES: Record<LearningGoalStatus, StatusTone> = {
  NOT_STARTED: "neutral",
  IN_PROGRESS: "info",
  PAUSED: "warning",
  DONE: "success",
  ARCHIVED: "neutral",
};

/**
 * 按钮文案按「目标状态」定义，与来源状态无关：
 * `PAUSED → IN_PROGRESS` 与 `NOT_STARTED → IN_PROGRESS` 都叫「开始」。
 * `NOT_STARTED` 永远不会成为迁移目标，因此不在此表中。
 */
const ACTION_LABELS: Partial<Record<LearningGoalStatus, string>> = {
  IN_PROGRESS: "开始",
  PAUSED: "暂停",
  DONE: "完成",
  ARCHIVED: "归档",
};

const ACTION_VARIANTS: Partial<Record<LearningGoalStatus, "primary" | "secondary">> = {
  IN_PROGRESS: "primary",
  DONE: "primary",
  PAUSED: "secondary",
  ARCHIVED: "secondary",
};

export type GoalRowProps = {
  goal: LearningGoalDto;
  /** 「记一条学习」跳转地址：把当前筛选条件与预选目标一起带进 URL。 */
  recordHref: string;
};

type RowError = { message: string; field?: string; fieldErrors?: Record<string, string[]> };

export function GoalRow({ goal, recordHref }: GoalRowProps) {
  const router = useRouter();
  const errorId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RowError | null>(null);

  const actions = GOAL_STATUS_TRANSITIONS[goal.status].flatMap((target) => {
    const label = ACTION_LABELS[target];
    return label === undefined ? [] : [{ target, label }];
  });

  async function transition(target: LearningGoalStatus): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);

    const path =
      target === "ARCHIVED"
        ? `/api/learning/goals/${goal.id}/archive`
        : `/api/learning/goals/${goal.id}/status`;
    const result = await requestGoalTransition(
      path,
      target === "ARCHIVED" ? undefined : { status: target },
    );
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      // 状态迁移的 400 没有 fieldErrors，只有 details.field；文案用服务端 message。
      setError({
        message: result.message,
        ...(result.field === undefined ? {} : { field: result.field }),
        ...(result.fieldErrors === undefined ? {} : { fieldErrors: result.fieldErrors }),
      });
      return;
    }

    router.refresh();
  }

  const errorText =
    error === null
      ? ""
      : error.fieldErrors === undefined
        ? error.message
        : Object.values(error.fieldErrors).flat().join("；");

  return (
    <li className="border-border bg-surface min-w-0 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-ink text-sm font-medium break-words">{goal.title}</p>
          <p className="text-ink-subtle text-xs break-words">{goal.subject}</p>
        </div>
        <StatusBadge tone={STATUS_TONES[goal.status]}>
          {LEARNING_GOAL_STATUS_LABELS[goal.status]}
        </StatusBadge>
      </div>

      {goal.description === null ? null : (
        <p className="text-ink-muted mt-2 text-sm leading-relaxed break-words whitespace-pre-line">
          {goal.description}
        </p>
      )}

      <dl className="text-ink-muted mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt>累计时长</dt>
        <dd className="text-ink">{goal.totalMinutes} 分钟</dd>
        <dt>学习记录</dt>
        <dd className="text-ink">{goal.studyCount} 条</dd>
        <dt>开始日期</dt>
        <dd className="text-ink">{goal.startLocalDate ?? "未设置"}</dd>
        <dt>目标日期</dt>
        <dd className="text-ink">{goal.targetLocalDate ?? "未设置"}</dd>
      </dl>

      <div
        className="mt-3 flex flex-wrap items-center gap-2"
        aria-describedby={error === null ? undefined : errorId}
      >
        {actions.length === 0 ? (
          <p className="text-ink-subtle text-xs">已归档，状态不再变更</p>
        ) : (
          actions.map((action) => (
            <Button
              key={action.target}
              variant={ACTION_VARIANTS[action.target] ?? "secondary"}
              disabled={busy}
              aria-busy={busy}
              title={`把「${goal.title}」${action.label}`}
              onClick={() => {
                void transition(action.target);
              }}
            >
              {action.label}
            </Button>
          ))
        )}

        <Link
          href={recordHref}
          className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
        >
          记一条学习
        </Link>
      </div>

      {error === null ? null : (
        <p
          id={errorId}
          role="alert"
          data-field={error.field ?? ""}
          className="text-danger mt-2 text-xs leading-relaxed break-words"
        >
          {errorText}
        </p>
      )}
    </li>
  );
}

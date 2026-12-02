"use client";

import Link from "next/link";
import { WORK_LOG_CATEGORY_LABELS } from "@/modules/work/enums";
import type { WorkLogDto } from "@/modules/work/dto/work-log";
import { WorkLogForm } from "./WorkLogForm";

type ProjectOption = { id: string; label: string };

export type WorkLogRowProps = {
  log: WorkLogDto;
  projects: readonly ProjectOption[];
  timeZone: string;
  variant?: "title" | "actions" | "card";
  projectName?: string | null;
};

/** 工作日志的表格单元 / 移动卡片。只提供编辑入口，刻意不提供删除。 */
export function WorkLogRow({
  log,
  projects,
  timeZone,
  variant = "title",
  projectName = null,
}: WorkLogRowProps) {
  const editor = (
    <details className="min-w-0">
      <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-xs">
        编辑
      </summary>
      <div className="border-border bg-surface mt-2 w-[min(30rem,calc(100vw-4rem))] max-w-full rounded-lg border p-3">
        <WorkLogForm projects={projects} timeZone={timeZone} existing={log} />
      </div>
    </details>
  );

  /**
   * 来源标识：由快速记录转换来的日志必须能回到原文（验收链路 7）。
   * `sourceCaptureId` 只读，不随编辑变化；原文本身存在 Capture 的 `rawText` 里。
   */
  const sourceMark =
    log.sourceCaptureId === null ? null : (
      <Link
        href="/inbox"
        className="text-accent inline-flex min-h-11 items-center text-xs underline underline-offset-4"
      >
        来自快速记录
      </Link>
    );

  if (variant === "actions") {
    return editor;
  }

  if (variant === "card") {
    return (
      <div className="min-w-0 space-y-3">
        <p className="text-ink min-w-0 break-words text-sm">{log.content}</p>
        <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt>日期</dt>
          <dd className="text-ink">{log.occurredLocalDate}</dd>
          <dt>分类</dt>
          <dd className="text-ink">{WORK_LOG_CATEGORY_LABELS[log.category] ?? log.category}</dd>
          <dt>项目</dt>
          <dd className="text-ink min-w-0 break-words">{projectName ?? "—"}</dd>
          {log.durationMinutes === null ? null : (
            <>
              <dt>用时</dt>
              <dd className="text-ink">{log.durationMinutes} 分钟</dd>
            </>
          )}
          {log.blocker === null ? null : (
            <>
              <dt>阻碍</dt>
              <dd className="text-ink min-w-0 break-words">{log.blocker}</dd>
            </>
          )}
        </dl>
        {sourceMark}
        {editor}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-ink min-w-0 break-words text-sm">{log.content}</p>
      {sourceMark}
    </div>
  );
}

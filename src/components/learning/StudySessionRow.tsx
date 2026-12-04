import type { StudySessionDto } from "@/modules/learning/dto";
import { DeleteStudySessionButton } from "./DeleteStudySessionButton";

/**
 * 学习记录卡片（T28，`DataTable` 的移动端渲染）。
 *
 * 刻意不加 `"use client"`：它没有状态也没有事件，只是把 DTO 摆成卡片，
 * 真正需要交互的删除按钮本身是客户端组件。这样移动端卡片不额外进 bundle。
 */
export function StudySessionRow({ session }: { session: StudySessionDto }) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink text-sm font-medium">{session.occurredLocalDate}</p>
        <p className="text-ink-subtle text-xs">{session.durationMinutes} 分钟</p>
      </div>

      <p className="text-ink text-sm leading-relaxed break-words whitespace-pre-line">
        {session.content}
      </p>

      <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt>所属目标</dt>
        <dd className="text-ink">{session.goalTitle ?? "未关联目标"}</dd>
        {session.resource === null ? null : (
          <>
            <dt>资源</dt>
            <dd className="text-ink min-w-0 break-words">{session.resource}</dd>
          </>
        )}
        {session.completionNote === null ? null : (
          <>
            <dt>完成说明</dt>
            <dd className="text-ink min-w-0 break-words whitespace-pre-line">
              {session.completionNote}
            </dd>
          </>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <DeleteStudySessionButton
          session={{
            id: session.id,
            occurredLocalDate: session.occurredLocalDate,
            content: session.content,
          }}
        />
      </div>
    </div>
  );
}

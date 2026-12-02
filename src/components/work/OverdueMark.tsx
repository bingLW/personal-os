import { cx } from "@/lib/cx";
import type { TaskDueState } from "@/modules/work/rules/task-overdue";

export type OverdueMarkProps = {
  dueState: TaskDueState;
  dueLocalDate: string | null;
  /** 服务端按 owner 时区格式化好的完成时间；null 表示未完成。 */
  completedAtLabel: string | null;
  className?: string;
};

/**
 * 截止 / 完成信息。
 *
 * 逾期必须是**红色文字 + “逾期”字样 + 图标**三重编码，绝不只靠颜色（T15 硬要求）。
 * 终态任务不显示逾期，只显示完成时间。
 */
export function OverdueMark({
  dueState,
  dueLocalDate,
  completedAtLabel,
  className,
}: OverdueMarkProps) {
  if (dueState === "OVERDUE") {
    return (
      <span className={cx("text-danger font-medium", className)}>
        <span aria-hidden="true">⚠ </span>逾期{dueLocalDate === null ? "" : ` · ${dueLocalDate}`}
      </span>
    );
  }
  if (dueState === "CLOSED" && completedAtLabel !== null) {
    return (
      <span className={cx("text-ink-subtle", className)}>
        完成于 {completedAtLabel}
      </span>
    );
  }
  if (dueState === "DUE_TODAY") {
    return (
      <span className={cx("text-warning", className)}>
        今天到期{dueLocalDate === null ? "" : ` · ${dueLocalDate}`}
      </span>
    );
  }
  if (dueLocalDate === null) {
    return <span className={cx("text-ink-subtle", className)}>无截止日</span>;
  }
  return <span className={cx("text-ink-muted", className)}>{dueLocalDate}</span>;
}

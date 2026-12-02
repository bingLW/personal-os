import type { ReactNode } from "react";

export type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  /** 主要操作区（通常是按钮），窄屏自动换到下一行。 */
  actions?: ReactNode;
};

/** 统一的页面标题区：标题 + 说明 + 可选操作。 */
export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 className="text-ink text-xl font-semibold tracking-tight md:text-2xl">{title}</h1>
        {description === undefined ? null : (
          <p className="text-ink-muted text-sm leading-relaxed">{description}</p>
        )}
      </div>
      {actions === undefined ? null : <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

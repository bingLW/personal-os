import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type CardProps = {
  title?: string;
  description?: string;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** 内容卡片。移动端内边距收窄，桌面端放宽。 */
export function Card({ title, description, footer, className, children }: CardProps) {
  return (
    <section className={cx("border-border bg-surface rounded-lg border p-4 md:p-6", className)}>
      {title === undefined ? null : (
        <header className="mb-4 space-y-1">
          <h2 className="text-ink text-base font-semibold">{title}</h2>
          {description === undefined ? null : (
            <p className="text-ink-muted text-sm leading-relaxed">{description}</p>
          )}
        </header>
      )}
      {children}
      {footer === undefined ? null : (
        <footer className="border-border mt-4 border-t pt-4">{footer}</footer>
      )}
    </section>
  );
}

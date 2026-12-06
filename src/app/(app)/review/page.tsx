import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { requireOwner } from "@/server/auth/current-owner";

/**
 * 复盘入口页（T33）。
 *
 * 导航只有「复盘」一项，而复盘分日 / 周两个页面；给两者一个共同的入口，
 * 避免「周复盘」只能靠手输 URL 到达。
 */
export const dynamic = "force-dynamic";

const ENTRIES = [
  {
    href: "/review/daily",
    title: "日复盘",
    description: "今天的任务、日志、训练与学习发生了什么，再写下你自己的记录。",
  },
  {
    href: "/review/weekly",
    title: "周复盘",
    description: "按你设置的周起始日汇总这一周，事实统计由服务端重算。",
  },
] as const;

export default async function ReviewIndexPage() {
  await requireOwner();

  return (
    <div className="space-y-6">
      <PageHeader
        title="复盘"
        description="先看系统数出来的事实，再写你自己的记录。事实统计只数数，不给评价。"
      />

      <ul className="grid gap-4 sm:grid-cols-2">
        {ENTRIES.map((entry) => (
          <li key={entry.href} className="min-w-0">
            <Link
              href={entry.href}
              className="border-border bg-surface hover:border-accent flex min-h-11 flex-col gap-1 rounded-lg border p-4 transition-colors"
            >
              <span className="text-ink text-base font-semibold">{entry.title}</span>
              <span className="text-ink-muted text-sm leading-relaxed">{entry.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

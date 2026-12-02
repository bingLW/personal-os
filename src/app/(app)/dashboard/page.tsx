import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  formatLocalDateHuman,
  formatLocalDateWeekday,
  nowUtc,
  toLocalDate,
} from "@/lib/dates";
import { localeLabel, weekStartsOnLabel } from "@/modules/settings/labels";
import { requireOwner } from "@/server/auth/current-owner";
import { settingsService } from "@/server/services/settings-service";

/** 依赖会话与数据库状态，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

/**
 * 今日总览。
 *
 * **硬约束**（phase0-design.md §T07 验收④）：没有业务数据时只允许展示空状态。
 * 绝对不出现 0 分 / 健康度 / 完成率 / 假进度条 / 假图表——这些数字会让人
 * 误以为统计能力已经存在。
 *
 * 日期一律经 `@/lib/dates` 按 owner 时区计算，禁止 `new Date().getDate()`。
 */
export default async function DashboardPage() {
  const owner = await requireOwner();
  const preferences = await settingsService.getPreferences(owner.id);

  const today = toLocalDate(nowUtc(), preferences.timezone);

  return (
    <div className="space-y-6">
      <section className="space-y-1.5">
        <p className="text-ink-subtle text-sm">
          {formatLocalDateHuman(today, preferences.locale)}
          <span aria-hidden="true"> · </span>
          {formatLocalDateWeekday(today, preferences.locale)}
        </p>
        <p className="text-ink-muted text-sm leading-relaxed">
          欢迎回来。Phase 0 交付的是工程底座：认证闭环、应用壳、时间工具与偏好设置。
        </p>
      </section>

      <Card
        title="今天的安排"
        description="任务、工作记录、训练与学习模块将在 Phase 1 接入。"
      >
        <EmptyState
          title="暂无内容"
          description="这里将来会显示今天的安排。现在它故意保持空白——没有任何评分、健康度或进度条可以展示，因为它们都还不存在。"
          action={
            <Link
              href="/settings"
              className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
            >
              先去确认时区与周起始日
            </Link>
          }
        />
      </Card>

      <Card title="当前偏好" description="这些值来自数据库中的账户设置，可随时在设置页修改。">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-ink-subtle">时区</dt>
            <dd className="text-ink font-medium">{preferences.timezone}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">周起始日</dt>
            <dd className="text-ink font-medium">{weekStartsOnLabel(preferences.weekStartsOn)}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">语言</dt>
            <dd className="text-ink font-medium">{localeLabel(preferences.locale)}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">业务数据</dt>
            <dd>
              <StatusBadge tone="neutral">尚未接入</StatusBadge>
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}

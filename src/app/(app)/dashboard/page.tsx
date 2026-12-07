import Link from "next/link";
import type { ReactNode } from "react";
import { AiRiskCard } from "@/components/dashboard/AiRiskCard";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import {
  formatLocalDateHuman,
  formatLocalDateWeekday,
  nowUtc,
} from "@/lib/dates";
import type { MilestoneDto } from "@/modules/work/dto/milestone";
import type { RaidItemDto } from "@/modules/work/dto/raid";
import type { TaskDto } from "@/modules/work/dto/task";
import type { WorkLogDto } from "@/modules/work/dto/work-log";
import {
  RAID_STATUS_LABELS,
  RAID_TYPE_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  WORK_LOG_CATEGORY_LABELS,
} from "@/modules/work/enums";
import {
  RAID_ATTENTION_REASON_LABELS,
  raidAttentionReasons,
} from "@/modules/work/rules/raid-attention";
import { aiConfigFromEnv } from "@/server/ai/server-config";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { dashboardService } from "@/server/services/dashboard-service";
import { WORKOUT_TYPE_LABELS } from "@/modules/fitness/schemas";

/** 依赖会话与数据库状态，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

/**
 * 今日总览（phase1-design.md §3.7 / T23）。
 *
 * **硬约束**（延续 Phase 0 §T07）：只展示真实数据。
 * 没有数据时每个分区都显示「暂无记录」，绝不出现 0 分 / 健康度 / 完成率 / 进度条——
 * 这些数字会让人误以为统计能力已经存在。
 *
 * 日期一律经 `@/lib/dates` 按 owner 时区计算，禁止 `new Date().getDate()`。
 */

const TASK_STATUS_TONES: Record<string, StatusTone> = {
  TODO: "neutral",
  IN_PROGRESS: "info",
  BLOCKED: "danger",
  DONE: "success",
  CANCELLED: "neutral",
};

const RAID_TYPE_TONES: Record<string, StatusTone> = {
  RISK: "danger",
  ISSUE: "warning",
  ASSUMPTION: "neutral",
  DEPENDENCY: "info",
};

/** 列表行：整行可点，`min-h-11`（44px）满足触控目标要求。 */
function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="focus-visible:outline-accent flex min-h-11 min-w-0 flex-wrap items-center gap-2 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {children}
    </Link>
  );
}

function RowList({ children }: { children: ReactNode }) {
  return <ul className="divide-border divide-y">{children}</ul>;
}

function Section({
  title,
  count,
  href,
  linkLabel,
  children,
}: {
  title: string;
  count?: number;
  href: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <Card
      title={count === undefined ? title : `${title}（${count}）`}
      footer={
        <Link
          href={href}
          className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
        >
          {linkLabel}
        </Link>
      }
    >
      {children}
    </Card>
  );
}

function Empty({ description }: { description: string }) {
  return <EmptyState title="暂无记录" description={description} />;
}

function TaskItem({ task, overdue }: { task: TaskDto; overdue: boolean }) {
  return (
    <RowLink href="/work/tasks">
      <span className="text-ink min-w-0 flex-1 break-words text-sm font-medium">{task.title}</span>
      {overdue ? (
        <StatusBadge tone="danger">逾期</StatusBadge>
      ) : (
        <StatusBadge tone={TASK_STATUS_TONES[task.status] ?? "neutral"}>
          {TASK_STATUS_LABELS[task.status] ?? task.status}
        </StatusBadge>
      )}
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        {task.dueLocalDate === null ? "无截止日" : `截止 ${task.dueLocalDate}`}
      </span>
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        {TASK_PRIORITY_LABELS[task.priority] ?? task.priority}
      </span>
    </RowLink>
  );
}

function MilestoneItem({ milestone }: { milestone: MilestoneDto }) {
  return (
    <RowLink href="/work/milestones">
      <span className="text-ink min-w-0 flex-1 break-words text-sm font-medium">
        {milestone.name}
      </span>
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        计划 {milestone.plannedLocalDate ?? "—"}
      </span>
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        预测 {milestone.forecastLocalDate ?? "—"}
      </span>
    </RowLink>
  );
}

function RaidItem({ item, now }: { item: RaidItemDto; now: Date }) {
  const reasons = raidAttentionReasons(
    {
      type: item.type,
      severity: item.severity,
      likelihood: item.likelihood,
      riskScoreOverride: item.riskScoreOverride,
      status: item.status,
      targetResolutionAt:
        item.targetResolutionAt === null ? null : new Date(item.targetResolutionAt),
      ownerLabel: item.ownerLabel,
    },
    now,
  );

  return (
    <RowLink href="/work/raid">
      <span className="text-ink min-w-0 flex-1 break-words text-sm font-medium">{item.title}</span>
      <StatusBadge tone={RAID_TYPE_TONES[item.type] ?? "neutral"}>
        {RAID_TYPE_LABELS[item.type] ?? item.type}
      </StatusBadge>
      {reasons.map((reason) => (
        <StatusBadge key={reason} tone={reason === "HIGH_RISK" ? "danger" : "warning"}>
          {RAID_ATTENTION_REASON_LABELS[reason]}
        </StatusBadge>
      ))}
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        {RAID_STATUS_LABELS[item.status] ?? item.status}
      </span>
    </RowLink>
  );
}

function WorkLogItem({ log }: { log: WorkLogDto }) {
  const text = log.content.length > 60 ? `${log.content.slice(0, 60)}…` : log.content;
  return (
    <RowLink href="/work/work-logs">
      <span className="text-ink min-w-0 flex-1 break-words text-sm">{text}</span>
      <span className="text-ink-subtle text-xs whitespace-nowrap">
        {WORK_LOG_CATEGORY_LABELS[log.category] ?? log.category}
      </span>
      <span className="text-ink-subtle text-xs whitespace-nowrap">{log.occurredLocalDate}</span>
    </RowLink>
  );
}

export default async function DashboardPage() {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const aiEnabled = aiConfigFromEnv().enabled;
  const data = await dashboardService.getToday(ctx);
  // 「为什么需关注」的展示沿用同一个纯函数；`now` 只用于目标日比较。
  const now = nowUtc();

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <PageHeader title="今日" description="只显示数据库里的真实记录，没有任何推算或评分。" />
        <p className="text-ink-subtle text-sm">
          {formatLocalDateHuman(data.localDate)}
          <span aria-hidden="true"> · </span>
          {formatLocalDateWeekday(data.localDate)}
        </p>
      </div>

      <Section
        title="今日任务"
        count={data.counts.todayTasks}
        href="/work/tasks"
        linkLabel="查看全部任务"
      >
        {data.todayTasks.length === 0 ? (
          <Empty description="今天没有到期或已开始的任务。" />
        ) : (
          <RowList>
            {data.todayTasks.map((task) => (
              <li key={task.id} className="min-w-0">
                <TaskItem task={task} overdue={false} />
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <Section
        title="逾期任务"
        count={data.counts.overdueTasks}
        href="/work/tasks"
        linkLabel="查看全部任务"
      >
        {data.overdueTasks.length === 0 ? (
          <Empty description="没有逾期任务。" />
        ) : (
          <RowList>
            {data.overdueTasks.map((task) => (
              <li key={task.id} className="min-w-0">
                <TaskItem task={task} overdue />
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <Section
        title="近期里程碑"
        href="/work/milestones"
        linkLabel="查看全部里程碑"
      >
        {data.upcomingMilestones.length === 0 ? (
          <Empty description="未来 14 天没有计划或预测的里程碑。" />
        ) : (
          <RowList>
            {data.upcomingMilestones.map((milestone) => (
              <li key={milestone.id} className="min-w-0">
                <MilestoneItem milestone={milestone} />
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <Section
        title="需关注 RAID"
        count={data.counts.attentionRaid}
        href="/work/raid"
        linkLabel="查看全部 RAID"
      >
        {data.attentionRaid.length === 0 ? (
          <Empty description="没有被标为需关注的 RAID 条目。" />
        ) : (
          <RowList>
            {data.attentionRaid.map((item) => (
              <li key={item.id} className="min-w-0">
                <RaidItem item={item} now={now} />
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <Section
        title="最近工作日志"
        href="/work/work-logs"
        linkLabel="查看全部日志"
      >
        {data.recentWorkLogs.length === 0 ? (
          <Empty description="还没有工作日志。" />
        ) : (
          <RowList>
            {data.recentWorkLogs.map((log) => (
              <li key={log.id} className="min-w-0">
                <WorkLogItem log={log} />
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <section className="space-y-3" aria-labelledby="dashboard-personal-today">
        <div className="space-y-1">
          <h2 id="dashboard-personal-today" className="text-ink text-base font-semibold">
            今日健身与学习
          </h2>
          <p className="text-ink-muted text-sm">
            只汇总今天发生的真实记录；工作交付仍在上面五个分区里优先展示。
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Card
            title="今日训练"
            footer={
              <Link
                href="/fitness"
                className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
              >
                查看健身记录
              </Link>
            }
          >
            {data.personalToday.workouts.length === 0 ? (
              <Empty description="今天还没有训练记录。" />
            ) : (
              <>
                <p className="text-ink-muted mb-2 text-sm">
                  共 {data.personalToday.workouts.length} 次 ·{" "}
                  {data.personalToday.workoutMinutes} 分钟
                </p>
                <RowList>
                  {data.personalToday.workouts.map((workout) => (
                    <li key={workout.id} className="min-w-0">
                      <RowLink href="/fitness">
                        <span className="text-ink min-w-0 flex-1 text-sm font-medium">
                          {WORKOUT_TYPE_LABELS[
                            workout.workoutType as keyof typeof WORKOUT_TYPE_LABELS
                          ] ?? workout.workoutType}
                        </span>
                        <span className="text-ink-subtle text-xs whitespace-nowrap">
                          {workout.durationMinutes === null
                            ? "未记时长"
                            : `${workout.durationMinutes} 分钟`}
                        </span>
                      </RowLink>
                    </li>
                  ))}
                </RowList>
              </>
            )}
          </Card>

          <Card
            title="今日学习"
            footer={
              <Link
                href="/learning"
                className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
              >
                查看学习记录
              </Link>
            }
          >
            {data.personalToday.studySessions.length === 0 ? (
              <Empty description="今天还没有学习记录。" />
            ) : (
              <>
                <p className="text-ink-muted mb-2 text-sm">
                  共 {data.personalToday.studySessions.length} 条 ·{" "}
                  {data.personalToday.studyMinutes} 分钟
                </p>
                <RowList>
                  {data.personalToday.studySessions.map((session) => (
                    <li key={session.id} className="min-w-0">
                      <RowLink href="/learning">
                        <span className="text-ink min-w-0 flex-1 text-sm">
                          {session.goalTitle ?? "未关联目标"}
                        </span>
                        <span className="text-ink-subtle text-xs whitespace-nowrap">
                          {session.durationMinutes} 分钟
                        </span>
                      </RowLink>
                    </li>
                  ))}
                </RowList>
              </>
            )}
          </Card>
        </div>
        <p className="text-ink-subtle text-xs">
          更完整的分布、趋势与跨领域对比见{" "}
          <Link
            href="/analytics"
            className="text-accent inline-flex min-h-11 items-center underline underline-offset-4"
          >
            数据分析
          </Link>
          。
        </p>
      </section>

      {aiEnabled ? (
        <Card
          title="AI 风险提示（实验）"
          description="由 AI 基于当前事实给出的关注建议，不是系统判断；不会修改任何数据。"
        >
          <AiRiskCard />
        </Card>
      ) : null}
    </div>
  );
}

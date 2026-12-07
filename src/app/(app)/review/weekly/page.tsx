import { PageHeader } from "@/components/ui/PageHeader";
import { WeeklyFacts } from "@/components/review/WeeklyFacts";
import { WeeklyReviewForm } from "@/components/review/WeeklyReviewForm";
import { WeeklyReviewWeekNav } from "@/components/review/WeeklyReviewWeekNav";
import { normalizeWeekStartsOn, weekStartLocalDate } from "@/modules/review/rules/week";
import { weeklyReviewQuerySchema } from "@/modules/review/schemas";
import { aiConfigFromEnv } from "@/server/ai/server-config";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { weeklyReviewService } from "@/server/services/weekly-review-service";

/**
 * 周复盘页（T32，phase2-design.md §4.1 `/review/weekly`）。
 *
 * 周键口径（§8 D3）：`weekStartLocalDate` 由 owner 的 `weekStartsOn` 决定
 * （0=周日 / 1=周一），与 Phase 1 任务视图 `view=week` 同源。
 * 页面自己**不做日期加减**，一律走 `shiftWeekStart()` / `weekEndLocalDate()`。
 *
 * URL 里的 `weekStartLocalDate` 不是周首日时（手改 URL、或者用户中途改了偏好）：
 * **不报错**，按它所在的那一周显示并提示一句。服务层的 `PUT` 仍会拒绝非周首日，
 * 所以页面必须自己把它归到周首日，否则用户点「保存」只会拿到 400。
 *
 * 分区（§4.2 第 5 条）：上面「事实统计」表格（`bg-surface-muted` + 左侧强调边），
 * 下面「我的记录」正文框，两块各有 `h2` 与说明。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** 同名多值取第一个；空串等于没填。 */
function firstString(raw: string | string[] | undefined): string | undefined {
  const value = typeof raw === "string" ? raw : raw?.[0];
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

export default async function WeeklyReviewPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const raw = await searchParams;

  const weekStartsOn = normalizeWeekStartsOn(owner.weekStartsOn);
  const currentWeekStart = weeklyReviewService.currentWeekStart(ctx, { weekStartsOn });

  const parsed = weeklyReviewQuerySchema.safeParse({
    weekStartLocalDate: firstString(raw.weekStartLocalDate),
  });

  let weekStart = currentWeekStart;
  let warning: string | null = null;
  if (!parsed.success) {
    warning = "周起始日参数不合法，已显示本周。";
  } else if (parsed.data.weekStartLocalDate !== undefined) {
    const requested = parsed.data.weekStartLocalDate;
    const snapped = weekStartLocalDate(requested, weekStartsOn);
    if (snapped !== requested) {
      warning = `${requested} 不是周起始日，已显示它所在的那一周（${snapped} 起）。`;
    }
    weekStart = snapped;
  }

  const [facts, review] = await Promise.all([
    weeklyReviewService.facts(weekStart, ctx, { weekStartsOn }),
    weeklyReviewService.get(weekStart, ctx),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="周复盘"
        description="先看这一周系统里发生了什么，再写下一周的重点。事实统计由服务端按数据库重算。"
      />

      <WeeklyReviewWeekNav
        weekStart={weekStart}
        currentWeekStart={currentWeekStart}
        weekStartsOn={weekStartsOn}
      />

      {warning === null ? null : (
        <p role="status" className="text-warning text-sm">
          {warning}
        </p>
      )}

      <section className="space-y-3" aria-labelledby="weekly-facts-heading">
        <div className="space-y-1">
          <h2 id="weekly-facts-heading" className="text-ink text-base font-semibold">
            事实统计
          </h2>
          <p className="text-ink-muted text-sm leading-relaxed">
            这一周的任务、里程碑、RAID、日志、训练与学习，只数数，不含评价。
          </p>
        </div>
        <WeeklyFacts facts={facts} />
      </section>

      <section className="space-y-3" aria-labelledby="weekly-record-heading">
        <div className="space-y-1">
          <h2 id="weekly-record-heading" className="text-ink text-base font-semibold">
            我的记录
          </h2>
          <p className="text-ink-muted text-sm leading-relaxed">
            只有你自己写的文字；事实统计不会因为你改了这里而变。
          </p>
        </div>

        <div className="border-border bg-surface rounded-lg border p-4 md:p-6">
          {review === null ? (
            <p className="text-ink-muted mb-4 text-sm">
              这一周还没有保存过复盘，下面是空表单 —— 写完点「保存」即可。
            </p>
          ) : null}

          <WeeklyReviewForm
            key={weekStart}
            weekStartLocalDate={weekStart}
            review={review}
            aiEnabled={aiConfigFromEnv().enabled}
          />
        </div>
      </section>
    </div>
  );
}

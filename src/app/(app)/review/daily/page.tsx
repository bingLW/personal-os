import { DailyFacts } from "@/components/review/DailyFacts";
import { DailyReviewDateNav } from "@/components/review/DailyReviewDateNav";
import { DailyReviewForm } from "@/components/review/DailyReviewForm";
import { PageHeader } from "@/components/ui/PageHeader";
import { dailyReviewQuerySchema } from "@/modules/review/schemas";
import { aiConfigFromEnv } from "@/server/ai/server-config";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";

/**
 * 日复盘页（T32，phase2-design.md §4.1 `/review/daily`）。
 *
 * 数据怎么取：**服务端组件直接调服务层**，不发自请求（与时间线页同一取舍）。
 * 页面已经是 `force-dynamic`，再绕一圈 HTTP 只会多一次序列化 + 一次鉴权。
 *
 * 分区（§4.2 第 5 条）：左边「事实统计」（系统数出来的，`bg-surface-muted` + 左侧强调边），
 * 右边「我的记录」（用户自己写的，`bg-surface`）。两块各有自己的 `h2` 与说明文案，
 * 视觉与语义上都分开——绝不能让用户以为那些数字是他写的。
 *
 * 日期：`?localDate=` 进 URL（可分享、刷新不丢），缺省用 owner 时区的今天。
 * 非法日期不崩：警告一句 + 回落今天，理由与时间线页一致（URL 被手改坏不该白屏）。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** 同名多值取第一个；空串等于没填（原生日期输入被清空时提交的就是 `localDate=`）。 */
function firstString(raw: string | string[] | undefined): string | undefined {
  const value = typeof raw === "string" ? raw : raw?.[0];
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

export default async function DailyReviewPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const raw = await searchParams;

  const todayLocalDate = dailyReviewService.todayLocalDate(ctx);
  const parsed = dailyReviewQuerySchema.safeParse({ localDate: firstString(raw.localDate) });
  const localDate = parsed.success ? (parsed.data.localDate ?? todayLocalDate) : todayLocalDate;
  const warning = parsed.success ? null : "日期参数不合法，已显示今天。";

  const [facts, review] = await Promise.all([
    dailyReviewService.facts(localDate, ctx),
    dailyReviewService.get(localDate, ctx),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="日复盘"
        description="左边是系统数出来的事实，右边是你自己写的记录。事实统计只数数，不给评价。"
      />

      <DailyReviewDateNav localDate={localDate} todayLocalDate={todayLocalDate} />

      {warning === null ? null : (
        <p role="status" className="text-warning text-sm">
          {warning}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-3" aria-labelledby="daily-facts-heading">
          <div className="space-y-1">
            <h2 id="daily-facts-heading" className="text-ink text-base font-semibold">
              事实统计
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              来自任务、日志、训练、学习与快速记录，不是你填的。
            </p>
          </div>
          <DailyFacts facts={facts} />
        </section>

        <section className="min-w-0 space-y-3" aria-labelledby="daily-record-heading">
          <div className="space-y-1">
            <h2 id="daily-record-heading" className="text-ink text-base font-semibold">
              我的记录
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              只有你自己写的文字。四个框都可以留空，只写想写的。
            </p>
          </div>

          <div className="border-border bg-surface rounded-lg border p-4 md:p-6">
            {review === null ? (
              <p className="text-ink-muted mb-4 text-sm">
                这一天还没有保存过复盘，下面是空表单 —— 写完点「保存」即可。
              </p>
            ) : null}

            {/* key 挂日期：换日期时整块重挂，草稿与基线按新日期的 review 重建；
                保存后不重挂，所以「已保存」提示不会被刷掉。 */}
            <DailyReviewForm
              key={localDate}
              localDate={localDate}
              review={review}
              aiEnabled={aiConfigFromEnv().enabled}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

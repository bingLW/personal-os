import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { DIARY_ANALYSIS_TYPE_LABELS } from "@/modules/diary/enums";
import { requireOwner } from "@/server/auth/current-owner";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

/** 分析历史列表（游标分页）。 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(raw: string | string[] | undefined): string | undefined {
  return typeof raw === "string" ? raw : raw?.[0];
}

export default async function DiaryAnalysisListPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const raw = await searchParams;
  const cursor = first(raw.cursor);
  const ctx = createOwnerContext(owner.timezone);
  const page = await createDiaryAnalysisService().list(
    { limit: 20, ...(cursor === undefined ? {} : { cursor }) },
    ctx,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="分析历史"
        description="每次确认生成都会留档；报告只引用当次预览的上下文。"
        actions={
          <Link
            href="/diary"
            className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            返回日记洞察
          </Link>
        }
      />

      <Card>
        {page.items.length === 0 ? (
          <EmptyState
            title="还没有分析报告"
            description="在日记洞察页选择区间，先预览再确认生成。"
          />
        ) : (
          <ul className="divide-border divide-y">
            {page.items.map((item) => (
              <li key={item.id} className="py-3">
                <Link href={`/diary/analysis/${item.id}`} className="hover:text-accent block">
                  <p className="text-ink text-sm font-medium">{item.title || "未命名报告"}</p>
                  <p className="text-ink-subtle mt-0.5 text-xs">
                    {DIARY_ANALYSIS_TYPE_LABELS[item.analysisType]} · {item.periodStart} ~{" "}
                    {item.periodEnd} · 日记 {item.memosCount} 条 · 省略 {item.omittedCount} 条 ·{" "}
                    {item.model} · {item.createdAt.slice(0, 16).replace("T", " ")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {page.nextCursor === null ? null : (
          <div className="mt-4">
            <Link
              href={`/diary/analysis?cursor=${encodeURIComponent(page.nextCursor)}`}
              className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
            >
              下一页
            </Link>
          </div>
        )}
      </Card>
    </div>
  );
}

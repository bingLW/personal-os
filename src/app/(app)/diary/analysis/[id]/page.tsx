import Link from "next/link";
import { notFound } from "next/navigation";
import { DiaryReport } from "@/components/diary/DiaryReport";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { DIARY_ANALYSIS_TYPE_LABELS } from "@/modules/diary/enums";
import { requireOwner } from "@/server/auth/current-owner";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

/** 单份分析报告：展示结论、证据 ref 与覆盖说明。 */
export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function DiaryAnalysisPage({ params }: PageProps) {
  const owner = await requireOwner();
  const { id } = await params;
  const run = await createDiaryAnalysisService().get(id, createOwnerContext(owner.timezone));
  if (run === null) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="日记分析报告"
        description={
          <span className="text-ink-subtle flex flex-wrap gap-3 text-xs">
            <span>{DIARY_ANALYSIS_TYPE_LABELS[run.analysisType]}</span>
            <span>
              {run.periodStart} ~ {run.periodEnd}
            </span>
            <span>模型 {run.model}</span>
            <span>提示词 {run.promptVersion}</span>
            <span>生成于 {run.createdAt.slice(0, 16).replace("T", " ")}</span>
          </span>
        }
        actions={
          <Link
            href="/diary/analysis"
            className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            全部报告
          </Link>
        }
      />

      <Card>
        <DiaryReport result={run.result} />
      </Card>

      <Card title="来源与口径" description="本报告只引用下列来源；未纳入的来源不会参与结论。">
        <dl className="text-ink-muted grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-subtle text-xs">日记条目</dt>
            <dd>{run.memosCount}</dd>
          </div>
          <div>
            <dt className="text-ink-subtle text-xs">工作事实</dt>
            <dd>{run.workFactsCount}</dd>
          </div>
          <div>
            <dt className="text-ink-subtle text-xs">学习事实</dt>
            <dd>{run.learningFactsCount}</dd>
          </div>
          <div>
            <dt className="text-ink-subtle text-xs">健身事实</dt>
            <dd>{run.fitnessFactsCount}</dd>
          </div>
          <div>
            <dt className="text-ink-subtle text-xs">上下文 hash</dt>
            <dd className="[overflow-wrap:anywhere]">{run.contextHash.slice(0, 24)}…</dd>
          </div>
          <div>
            <dt className="text-ink-subtle text-xs">来源 ref 数</dt>
            <dd>{run.sourceRefs.length}</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}

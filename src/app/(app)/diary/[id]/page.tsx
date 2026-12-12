import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { requireOwner } from "@/server/auth/current-owner";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { createOwnerContext } from "@/server/services/context";

/** 单条日记详情：只读展示正文与元信息，提供 Memos 原文深链。 */
export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function DiaryEntryPage({ params }: PageProps) {
  const owner = await requireOwner();
  const { id } = await params;
  const entry = await createDiaryQueryService().getEntry(id, createOwnerContext(owner.timezone));
  if (entry === null) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={entry.localDate}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {entry.tags.map((tag) => (
              <span key={tag} className="bg-surface-muted text-ink-muted rounded px-1.5 py-0.5 text-xs">
                #{tag}
              </span>
            ))}
            <span className="text-ink-subtle text-xs">
              创建 {entry.createTime.slice(0, 16).replace("T", " ")} · 更新{" "}
              {entry.updateTime.slice(0, 16).replace("T", " ")}
            </span>
          </span>
        }
        actions={
          <Link
            href="/diary"
            className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            返回列表
          </Link>
        }
      />

      <Card>
        <article className="text-ink text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
          {entry.content === "" ? "（这篇日记没有正文）" : entry.content}
        </article>
      </Card>

      {entry.attachments.length === 0 ? null : (
        <Card title="附件" description="只展示元信息；文件本身仍保存在 Memos。">
          <ul className="text-ink-muted space-y-1 text-sm">
            {entry.attachments.map((attachment, index) => (
              <li key={`${attachment.name}-${index}`}>
                {attachment.name}
                {attachment.type === null ? "" : ` · ${attachment.type}`}
                {attachment.size === null ? "" : ` · ${attachment.size} B`}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="text-ink-subtle flex flex-wrap gap-4 text-xs">
        <span>本地 ID：{entry.id}</span>
        <span>内容 hash：{entry.contentHash.slice(0, 12)}…</span>
        {entry.memoWebUrl === null ? (
          <span>未配置 Memos 地址，无法生成原文链接。</span>
        ) : (
          <a
            href={entry.memoWebUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-accent hover:underline"
          >
            在 Memos 中查看 / 编辑原文
          </a>
        )}
      </div>
    </div>
  );
}

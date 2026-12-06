import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { CaptureForm } from "@/components/capture/CaptureForm";
import { OfflineQueuePanel } from "@/components/capture/OfflineQueuePanel";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/** 依赖会话、owner 时区与项目列表，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

export default async function CapturePage() {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        title="快速记录"
        description="先把原文存下来；整理与转换稍后再做。断网时先暂存在本机，联网后自动同步。"
      />

      <Card>
        <CaptureForm
          projects={projectPage.items.map((project) => ({ id: project.id, label: project.name }))}
          timeZone={owner.timezone}
        />
      </Card>

      <OfflineQueuePanel />

      <p className="text-ink-muted text-sm">
        记录可在{" "}
        <Link
          href="/inbox"
          className="text-accent inline-flex min-h-11 min-w-11 items-center justify-center underline underline-offset-4"
        >
          收件箱
        </Link>{" "}
        查看。
      </p>
    </div>
  );
}

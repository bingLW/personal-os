import { Card } from "@/components/ui/Card";
import { requireOwner } from "@/server/auth/current-owner";

/** 依赖会话与数据库状态，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

/**
 * 设置页骨架（T07）。
 *
 * 本阶段只做**只读展示**：时区 / 周起始日 / 主题 / 语言都能看到，但还不能改。
 * 可编辑的表单与 `/api/settings` 由 T08 接入。
 */
export default async function SettingsPage() {
  const owner = await requireOwner();

  return (
    <div className="space-y-6">
      <p className="text-ink-muted text-sm leading-relaxed">
        偏好保存在本地 SQLite 数据库里，不经过任何第三方服务。
      </p>

      <Card title="账户" description="Personal OS 是单用户系统，邮箱不可修改。">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-ink-subtle">邮箱</dt>
            <dd className="text-ink font-medium break-all">{owner.email}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">时区</dt>
            <dd className="text-ink font-medium">{owner.timezone}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">周起始日</dt>
            <dd className="text-ink font-medium">{owner.weekStartsOn}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">修改密码</dt>
            <dd className="text-ink-subtle">Phase 1 提供界面入口</dd>
          </div>
        </dl>
      </Card>

      <Card title="偏好设置" description="修改入口将在 T08 接入。">
        <p className="text-ink-muted text-sm leading-relaxed">
          本阶段这些值只能查看、不能修改。时间与时区工具（`src/lib/dates`）与
          `/api/settings` 落地后，这里会变成可提交的表单。
        </p>
      </Card>
    </div>
  );
}

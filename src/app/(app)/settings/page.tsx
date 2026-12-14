import { AiStatusCard } from "@/components/settings/AiStatusCard";
import { PreferencesForm } from "@/components/settings/PreferencesForm";
import { ExportPanel } from "@/components/settings/ExportPanel";
import { ImportPanel } from "@/components/settings/ImportPanel";
import { McpTokensCard } from "@/components/settings/mcp/McpTokensCard";
import { Card } from "@/components/ui/Card";
import { ensureTimeZoneOption, formatInTimeZone, listTimeZones } from "@/lib/dates";
import { requireOwner } from "@/server/auth/current-owner";
import { settingsService } from "@/server/services/settings-service";

/** 依赖会话与数据库状态，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

/**
 * 设置页：账户只读信息 + 偏好表单（T08 接入 `/api/settings`）。
 *
 * 时区候选由**服务端**用 `Intl.supportedValuesOf("timeZone")` 生成后作为 prop 下传：
 * 客户端与服务端可能持有不同版本的 tzdata，让服务端做唯一权威更安全。
 */
export default async function SettingsPage() {
  const owner = await requireOwner();
  const { account, preferences } = await settingsService.getAccount(owner.id);

  const timeZoneOptions = ensureTimeZoneOption(listTimeZones(), preferences.timezone);
  const createdAtText = formatInTimeZone(
    new Date(account.createdAtIso),
    preferences.timezone,
    { dateStyle: "long" },
    preferences.locale,
  );

  return (
    <div className="space-y-6">
      <p className="text-ink-muted text-sm leading-relaxed">
        偏好保存在本地 SQLite 数据库里，不经过任何第三方服务。
      </p>

      <Card title="账户" description="Personal OS 是单用户系统，邮箱不可修改。">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-ink-subtle">邮箱</dt>
            <dd className="text-ink font-medium break-all">{account.email}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">显示名</dt>
            <dd className="text-ink font-medium">
              {account.displayName === null ? "未设置" : account.displayName}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">账户创建于</dt>
            <dd className="text-ink font-medium">{createdAtText}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-ink-subtle">修改密码</dt>
            <dd className="text-ink-subtle">Phase 1 提供界面入口</dd>
          </div>
        </dl>
      </Card>

      <Card title="偏好设置" description="保存后立即生效，「今天」的边界会按新时区重新计算。">
        <PreferencesForm initial={preferences} timeZoneOptions={timeZoneOptions} />
      </Card>

      <Card
        title="AI（受控）"
        description="可选增强，默认关闭。开启后 AI 只给出建议与草稿，不会自行修改业务数据。"
      >
        <AiStatusCard />
      </Card>

      <Card
        title="Agent / MCP 接入"
        description="为外部 MCP 客户端（WorkBuddy、OpenClaw 等）签发只读 Token。MCP 服务默认关闭。"
      >
        <McpTokensCard />
      </Card>

      <Card
        title="数据导出"
        description="JSON 是可重新导入的完整备份；CSV 与 Markdown 用于查看和归档。"
      >
        <ExportPanel />
      </Card>

      <Card
        title="数据导入"
        description="仅支持把 JSON 备份导入到空数据库。导入前请先下载当前备份。"
      >
        <ImportPanel />
      </Card>
    </div>
  );
}

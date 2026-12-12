# 日记系统 v1.0 · 实施审计

- 审计日期：2026-12-12
- 审计时基线：`f1e5c33`（分支：`master`，工作区 clean）
- 审计对象：`/Users/bing/personal-os`（在现有 Personal OS 内增量实施，不新建独立应用）
- 需求来源：`docs/diary/PRD.md`、`Personal-Diary-System-v1.0-AI-Agent-Prompt.md`

## 1. 基线事实

| 项 | 实际值 |
|---|---|
| Next.js | 16.4.6（App Router） |
| React | 19.3.1 |
| TypeScript | 5.9.3 |
| Tailwind CSS | v4 |
| Prisma | 7.10.1（生成物在 `src/generated/prisma`） |
| 数据库 | SQLite + `@prisma/adapter-better-sqlite3` |
| Zod | 4.6.7 |
| 包管理器 | pnpm 9.15.9 |
| 测试 | Vitest（unit / integration）+ Playwright（E2E，系统 Chrome） |

审计时仓库已有 Phase 0–4 全部模块：认证、工作、健身、学习、复盘、分析、时间线、AI（受控）。工作区无未提交改动，无 `.env`/数据库/备份被 Git 跟踪。

## 2. 复用结论（Phase 4 受控 AI）

| 能力 | 复用方式 |
|---|---|
| Provider 配置解析 | `src/server/ai/config.ts`、`src/server/ai/server-config.ts` 原样复用 |
| OpenAI 兼容 Provider | `src/server/ai/provider.ts`，`complete(req, signal)` 原样复用 |
| 脱敏与上下文 hash | `maskObject` / `finalizeContext`（先脱敏再对脱敏 JSON 做 SHA-256） |
| 错误码 | 复用 `AI_UNAVAILABLE` / `AI_OUTPUT_INVALID`，新增 `DIARY_AI_DISABLED` / `AI_CONTEXT_TOO_LARGE` / `CONTEXT_CHANGED` / `MEMOS_UNAVAILABLE` / Webhook 相关码 |
| 审计 | 复用 `auditService`，新增 3 个动作常量 |

**没有**复用 Phase 4 的任何“写入型”能力：日记分析只写 `DiaryAnalysisRun`，不动 Memos 原文、项目、任务、工作日志、健身、学习、复盘事实。

## 3. 数据库风险审计

新增迁移：`prisma/migrations/20261212090000_add_diary_models/migration.sql`。

- 仅含 4 条 `CREATE TABLE`：`diary_memo_mirror`、`diary_sync_state`、`diary_webhook_event`、`diary_analysis_run`。
- 无 `DROP`、无 `DELETE`、无对既有表的 `ALTER`/重建，属于纯增量迁移。
- 既有表与数据零改动；`pnpm db:deploy` 对已初始化库幂等。
- 所有测试使用临时 SQLite（`tests/helpers/test-db.ts`，`prisma migrate deploy`），不连接真实库。本次审计期间发现并修复了 `createServiceContext` 的审计写入未跟随注入库的问题（见 §6）。

## 4. 禁止项对照

| 禁止项 | 实施结果 |
|---|---|
| 不新建独立 Diary Web App | 页面在现有 `(app)` 路由内：`/diary`、`/diary/[id]`、`/diary/analysis`、`/diary/analysis/[id]` |
| 不复制 Memos 编辑器 | 无编辑表单；原文在 Memos 中编辑，Personal OS 只读并给出深链 |
| 不写入 `QuickCapture` | 日记数据仅落 4 张 diary 表；与 `QuickCapture` 无读写关系 |
| 不复制/替代 `DailyReview`、`WeeklyReview` | 仅“可选纳入”其事实作为 AI 上下文；不写入、不生成复盘记录 |
| AI 不改事实数据 | 生成只写 `DiaryAnalysisRun`；证据引用经服务端白名单过滤；审计 actor 为 `AI_PROPOSAL` |
| AI 无工具权限 | 分析链路只有“查询白名单表 + 调用 Provider”；无 Shell、文件系统、任意网络、Memos 写入、MCP mutation |
| 不入 Git/日志/客户端状态 | PAT、Webhook secret、AI Key 仅服务端环境变量；状态接口只返回 host 与布尔；日志不打印密钥；预览/报告不含密钥 |
| 不依赖 RC 功能 | 只使用 Memos 稳定 HTTP API（`/api`、Bearer PAT）与 Standard Webhooks 验签 |
| 不破坏既有模块 | 既有 329 单测 + 313 集成 + 62 E2E 全绿；改动仅新增 + 两处缺陷修复 |

## 5. 实现文件清单

### 领域与纯函数

- `src/modules/diary/enums.ts`、`dto.ts`、`memos-dto.ts`、`schemas.ts`、`analysis-schema.ts`
- `src/modules/diary/rules/hash.ts`（内容 hash）
- `src/modules/diary/rules/tags.ts`（标签清洗、领域映射、标签计数）
- `src/modules/diary/rules/period.ts`（日/周/月/自定义区间校验）
- `src/modules/diary/rules/zip.ts`（零依赖 STORE ZIP + CRC32）

### 服务端

- `src/server/diary/memos-config.ts`（配置解析、深链）
- `src/server/diary/memos-client.ts`（`/auth/me`、`/memos` 分页、单条拉取）
- `src/server/diary/webhook.ts`（Standard Webhooks 验签、负载解析、事件分类）
- `src/server/diary/sync-service.ts`（连接测试、全量/增量、删除对账、乱序保护、Webhook 去重、清空镜像）
- `src/server/diary/query-service.ts`（状态、条目、详情、统计）
- `src/server/diary/export-service.ts`（JSONL / Markdown ZIP）
- `src/server/diary/ai-config.ts`（`DIARY_AI_ENABLED` 与 `AI_ENABLED` 双开关）
- `src/server/diary/analysis/context.ts`（白名单上下文、预算裁剪、脱敏、hash）
- `src/server/diary/analysis/prompt.ts`（系统规则与消息构建，`diary-analysis-v1`）
- `src/server/diary/analysis/analysis-service.ts`（预览、hash 校验、生成、证据过滤、统计覆盖、审计、列表/详情）

### API（14 个路由文件）

`status`、`connection/test`、`sync`、`entries`、`entries/[id]`、`analytics`、`analysis`、`analysis/preview`、`analysis/generate`、`analysis/[id]`、`mirror/clear`、`export`、`webhook/memos`、`jobs/run`，以及上述路由对应目录结构见 `docs/diary/api-contract.md`。

### 前端

- `src/app/(app)/diary/page.tsx`、`[id]/page.tsx`、`analysis/page.tsx`、`analysis/[id]/page.tsx`
- `src/components/diary/SyncPanel.tsx`、`AnalysisPanel.tsx`、`DiaryReport.tsx`
- `src/components/layout/nav-items.tsx`（新增「日记洞察」入口）
- `src/app/(app)/analytics/page.tsx`（新增日记洞察入口卡片）

### 测试

- `tests/unit/diary-rules.test.ts`（20 项：标签、hash、映射、区间、ZIP、游标）
- `tests/unit/diary-webhook.test.ts`（8 项：验签、时间窗、多签名、负载、分类）
- `tests/integration/diary-sync-service.test.ts`（8 项：分页幂等、更新、tombstone、失败不对账、乱序、Webhook、去重、清空审计）
- `tests/integration/diary-query-export.test.ts`（6 项：筛选、分页、详情、统计、JSONL、ZIP）
- `tests/integration/diary-analysis-service.test.ts`（6 项：预览不调模型、双开关、预算、409、伪造证据过滤、非法 JSON）
- `tests/e2e/diary.spec.ts`（3 项：关闭态与空状态、移动端无溢出、既有快速记录不受影响）

## 6. 审计中发现并修复的缺陷

| 缺陷 | 影响 | 修复 |
|---|---|---|
| `createServiceContext` 注入临时 Prisma 后，默认 `recordAudit` 仍写全局单例（真实库） | 违反“测试只用临时库”，且审计断言读不到 | `auditService.record(event, client?)`；上下文把审计绑定到注入的同一 client（`src/server/services/context.ts`） |
| `classifyWebhookActivity` 用 `includes("deleted")` | `memo.undeleted`（恢复）被误判为删除；`user.updated` 被误判为 upsert | 改为 `memo.` 前缀 + 后缀精确匹配（`src/server/diary/webhook.ts`） |
| 定时任务 `finishedAt` 在入口即取 | 结果中的完成时间偏早 | 改为每个出口调用 `finishedAt()`（`src/app/api/diary/jobs/run/route.ts`） |

## 7. 测试计划（实际执行结果见验收报告）

| 层级 | 范围 | 隔离方式 |
|---|---|---|
| 单元 | 纯函数：区间、标签、hash、ZIP、验签、分类 | 无 IO |
| 集成 | 同步、查询、导出、分析；Mock Memos / Mock Provider | 临时 SQLite + `migrate deploy` |
| E2E | `/diary` 关闭态、空状态、移动端、回归 | 端口 3400 + 临时库 + 独立 `AUTH_SECRET` |
| 人工 | 真实 Memos、真实 Webhook、真实模型、真实手机 | **MANUAL NOT RUN** |

## 8. 范围外（本版本明确不做）

- Memos 编辑器复刻、日记写回、项目/任务自动创建。
- 向量检索、语义搜索、多轮对话、自动执行建议。
- 多用户、共享日记、公开链接。
- Memos RC 专属 API。

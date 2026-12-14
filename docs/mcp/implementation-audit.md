# MCP Server v1.0 — Phase A 仓库审计与实现设计

> 审计日期：2026-12-14  
> 审计基线：`master` @ `4cfe711`（规格文档已落位；代码基线为 `901e0d7`）  
> 审计人：mcp-engineer  
> 状态：Phase A 完成并通过验收；D1–D11 裁定已由 team-lead 落定（见 §⑦「裁定」栏）  
> 纪律：本阶段未修改 `src/`、未装依赖、未跑 migration

---

## ① 基线核对

| 项目 | 仓库事实 | PRD 假设 | 一致性 |
|---|---|---|---|
| 框架 | Next.js `16.4.6` App Router，dev 端口 3001 | Next.js 16 | ✅ |
| TypeScript | `5.9.3` | 5.9 | ✅ |
| Prisma / DB | Prisma `7.10.1`（`@prisma/client` + better-sqlite3 adapter），SQLite，`prisma.config.ts` 管连接串 | Prisma 7 + SQLite | ✅ |
| Zod | `4.6.7`（单依赖） | Zod 4 | ✅ |
| pnpm / Node | `9.15.9` / `>=22.13.0`（engines） | 同 | ✅ |
| 服务层 | `src/server/services/` 21 个 service 文件（含 `context.ts` 共 22 个文件）；日记域另有 `src/server/diary/`（query / sync / export / memos-client / webhook / analysis） | "22 个服务" | ✅（日记服务不在 services/ 目录下） |
| 日记 | Phase 5 已落地：`DiaryMemoMirror` 镜像、游标分页、标签/关键词过滤、统计、AI 分析 | Phase 5 已落地 | ✅ |
| 质量门禁 | `pnpm verify` = lint + typecheck + test + test:integration + build；另有 `test:e2e`（Playwright） | 同 | ✅ |
| 环境校验 | `src/lib/env.ts`：`serverEnvSchema` fail-fast；现有 `DEFAULT_TIMEZONE`（默认 Asia/Shanghai）、`APP_URL`、`AI_*`、`MEMOS_*` | PRD 新增 `APP_TIME_ZONE` 等 | ⚠️ 见 ⑦-D1 |
| 迁移 | `prisma/migrations/` 3 个迁移（init / raid override / diary models）；`pnpm db:migrate` = `prisma migrate dev && generate` | — | ✅ |

Prisma 现有 **23 个 model**（Phase B 前基线；Phase B 后 25 个），命名风格：PascalCase model + `@@map("snake_case")`（如 `owner_account`、`diary_memo_mirror`）；`cuid()` 主键；枚举以 String 存储由 Zod 校验；`DateTime` 存 UTC。

## ② 工具-服务映射表

| MCP 工具 | 现有服务.方法 | 统计口径 | 缺口 |
|---|---|---|---|
| `get_personal_overview` | `dashboardService.getToday(ctx)`（仅"今天"固定窗口）+ `analyticsService.get(query)`（7/30/90/custom 区间 overview 计数）+ `diaryQueryService.getStatus()`（日记数据新鲜度） | dashboard：今日任务/逾期/需关注 RAID/今日训练学习，owner 时区；analytics overview：活动项目、完成任务、open RAID、训练次数与分钟、学习次数与分钟、日志条数 | **无单方法支持任意区间概览**；analytics 返回全领域字段，MCP 适配层须按 scope 裁剪（未授权领域字段整体剔除，不暴露计数）；模块启用状态需组合 env/diary status。建议 Phase D 组合调用而非新增 service |
| `get_work_summary` | `projectService.list` + `taskService.list` + `milestoneService.list` + `raidService.list` + `workLogService.list`（各为分页列表）；或直接 `analyticsService.get({domain:"work"})`（含 projectStatus/taskStatus/里程碑计数/RAID 分布/aging） | analytics 口径：区间事件半开 `[from,to)`；当前快照与区间无关标"当前"；周分桶与周复盘同源 | **WorkLog 有 `durationMinutes Int?`（可空）**——PRD 假设无时长字段（见 ⑦-D2）。汇总可对非空值求和并在 `dataLimitations` 声明覆盖不全；条数≠耗时的约束仍然成立。重要记录列表需另行调用各 list |
| `get_fitness_summary` | `analyticsService.get({domain:"fitness"})`（weekly/byType/bodyMetrics/volume）或 `workoutService.list` + `bodyMetricService.trend(metricType)` | 训练分钟 = 非空 `durationMinutes` 求和；容量 `computeStrengthVolume`（kg 组容量）；BodyMetric 按 `metricType\|unit` 分序列 | 基本无缺口；HealthKit 数据不存在 → `dataLimitations` 固定声明 |
| `get_learning_summary` | `learningGoalService.list`（含每目标 totalMinutes）+ `studySessionService.list` + `analyticsService.get({domain:"learning"})` | `StudySession.durationMinutes` **必填**，学习分钟永远真实存在；目标进度 = 该目标累计分钟/会话数 | 无缺口（PRD"仅字段存在时"条件实际恒成立） |
| `search_diary` | `diaryQueryService.listEntries(query)`：`q` 关键词（content contains，大小写不敏感）、`tag` 单标签、`from/to` localDate、limit（默认 50 max 100）、offset cursor；DTO 已含 `entrySummary`（180 字符脱 Markdown 摘要） | 搜索范围 = 已同步镜像（`deletedAt: null`）；排序 `localDate desc, createTime desc, id desc`（确定性）；内存扫描上限 `MAX_SCAN_ROWS=20000` | `q` schema 上限 100 字符（PRD 要求 2–200）→ 需放宽 schema 或 MCP 层钳制；仅支持**单标签**（PRD 最多 10 个）→ 适配层多标签需循环过滤或新增方法；返回的是固定头部摘要而非"命中片段"→ MCP 层需自行截取命中词附近 300–500 字符片段（新增纯函数即可，不动 service） |
| `get_diary_entry` | `diaryQueryService.getEntry(id)`（返回全文 content、tags、附件计数、Memos 深链由 `memosMemoWebUrl` 提供） | 单条按镜像 id；tombstone/不存在返回 null | 正文 8,000 字符截断须在 MCP DTO 层实现（service 原样返回全文） |
| `get_goal_progress` | `learningGoalService.list / getById`（含 totalMinutes、status、targetAt） | 学习目标：状态 + 累计分钟 + 区间会话 | **工作域无目标模型**（Project/Milestone/Task 不是 goal）→ 按 PRD"不造虚拟目标"，v1 仅支持 learning（见 ⑦-D3） |
| `get_review_history` | `dailyReviewService.get(localDate)` / `weeklyReviewService.get(weekStart)`——**均为单条按键读取，无 list 方法** | 复盘按 localDate / weekStartLocalDate 唯一键存储；`aiDraft` 与 `finalText` 分离（满足 PRD 区分要求） | **需新增只读 list 方法**（走 Repository/Service 层，Phase D 补齐；DTO 已具备 `aiDraft`/`finalText` 区分字段） |
| `get_cross_domain_analytics` | `analyticsService.get(query)`——签名 `get(query: AnalyticsQuery, ctx, options?: { weekStartsOn? })`；返回 `range/overview/work/fitness/learning/cross`；`cross.weekly` 为每周 workLogs/workouts/workoutMinutes/studySessions/studyMinutes 并列 | 区间半开 UTC；周分桶 owner weekStartsOn；不做跨量纲相加，无数值评分 | **domain 过滤是"页面展示分区"**——服务永远查全量并返回所有分区；MCP 适配层必须按 scope 在 DTO 层裁剪 work/fitness/learning 分区；`options.weekStartsOn` 应从 owner 偏好传入 |
| `get_personal_timeline` | `timelineService.list(query)`（实时聚合，不依赖 ActivityEvent） | 分页单位=天（`page`/`pageSize`≤31 天）；区间上限 `TIMELINE_MAX_RANGE_DAYS=92`；单类 200 条硬上限；排序生效时间 desc | PRD 默认区间上限 365 天 vs 仓库 92 天（见 ⑦-D4）；PRD 要求 cursor（仓库是 page 分页）→ 适配层 cursor↔page 映射或直接暴露 page 语义；领域过滤=按 `types` 请求映射到 scope |

通用说明：所有 service 方法接受可选 `ctx: ServiceContext`（`prisma/timeZone/actor/now/recordAudit` 可注入），MCP 适配层应使用 `createServiceContext({ timeZone: owner.preferences.timezone })`（复用 `createOwnerContext`），**不能**用默认 `createServiceContext()`（timeZone 默认 UTC，见 ⑦-D1）。

## ③ 认证与错误封装复用方案

**双轨认证（Web session / MCP Bearer）共存方案：**

1. Web 现状：`withOwner()`（`src/lib/api/handler.ts:62`）= `assertSameOrigin`（非 GET/HEAD，`src/server/auth/origin.ts`）→ `pos_session` Cookie → `validateSession` → 注入 `owner`。全项目 65 个 route 文件使用 `withOwner`/`createRouteHandler`。
2. MCP 端点 `src/app/api/mcp/route.ts` **不走 `withOwner`**（它要求 Cookie + 同源，Agent 客户端两者都没有）。新写一个 `withMcpToken()` 包装：Host/Origin 校验（SDK helpers）→ `Authorization: Bearer pos_mcp_...` 提取 → `McpApiToken.tokenHash` 查库（HMAC-SHA256，见下）→ 过期/撤销判定 → 构造 `authInfo` → `handler.fetch(request, { authInfo })`。
3. Token 管理路由（增删查 Token）**继续用 `withOwner`**（session 认证），与 MCP 协议端点物理分离。
4. 身份隔离：SDK v2 `createMcpHandler` 工厂**每请求构建新 `McpServer`**，工厂参数即含 `{ era, authInfo, requestInfo }`——按 Principal 动态注册工具（PRD 推荐策略）与 PRD"严禁跨请求共享可变身份状态"天然满足。

**Token Hash 复用**：`src/server/auth/tokens.ts` 已有 `generateSessionToken()`（32 字节 CSPRNG → base64url）与 `hashSessionToken()`（`HMAC-SHA256(AUTH_SECRET, token)`）。MCP Token 建议：`pos_mcp_` 前缀 + 同款 32 字节随机；Hash 复用 `HMAC-SHA256(AUTH_SECRET, ...)` 模式（PRD 允许 SHA-256/HMAC；HMAC 更强且与仓库风格一致——注意：轮换 AUTH_SECRET 会使 MCP Token 全部失效，需在部署文档声明）。

**错误封装**：`src/lib/api/response.ts` 的 `ok()/fail()` 输出 `{data,meta?}` / `{code,message,details?}` 包络，`ERROR_CODES` 是封闭清单（`src/lib/errors/error-codes.ts`，24 个码，无 MCP_* 码）。方案：**不改动 Web 错误体系**；MCP 层错误码（`MCP_DISABLED`/`FORBIDDEN_SCOPE`/`RANGE_TOO_LARGE` 等）在 MCP 适配层独立定义并映射到 MCP JSON-RPC tool result 的 `errorCode` 字段/HTTP 状态（401/403/429/503），协议级错误由 SDK handler 自行应答。日志复用 `src/lib/logger.ts`，脱敏规则同 `fail()`。

**限流现状**：仅有登录限速（DB 表 `AuthThrottle`，`src/server/auth/rate-limit.ts`）。无通用每 Token 限流 → Phase F 新增进程内滑动窗口（单实例自托管可接受，部署文档声明；PRD §11 已允许）。

**审计现状**：`audit-service.ts` + `AuditEvent` 表（`AUDIT_ACTIONS` 封闭清单，before/afterJson）。MCP 按要求建**独立 `McpAuditLog` 表**（PRD §9.2），不复用 `AuditEvent`（字段语义不同：toolName/durationMs/resultCount/requestId）。

## ④ 迁移需求（本工程唯一 schema 变更）

新增 2 个 model（23 → 25），沿用现有风格：

```prisma
model McpApiToken {
  id          String    @id @default(cuid())
  name        String
  tokenPrefix String
  tokenHash   String    @unique
  scopesJson  String    // JSON string[]，运行时 Zod 校验
  createdAt   DateTime  @default(now())
  lastUsedAt  DateTime?
  expiresAt   DateTime?
  revokedAt   DateTime?
  @@index([revokedAt])
  @@map("mcp_api_token")
}

model McpAuditLog {
  id          String   @id @default(cuid())
  tokenId     String?
  clientName  String?
  toolName    String
  status      String   // success | error | denied
  errorCode   String?
  durationMs  Int
  resultCount Int?
  requestId   String?
  createdAt   DateTime @default(now())
  @@index([tokenId, createdAt])
  @@index([createdAt])
  @@map("mcp_audit_log")
}
```

迁移命令：`pnpm db:migrate`（= `prisma migrate dev && prisma generate`，SQLite shadow DB 本地可用）；生成代码走 `src/generated/prisma`（`importFileExtension = "ts"`，勿改）。审计保留期清理（90 天）由 Phase F 实现（复用现有 job 模式或按需删除）。

## ⑤ Settings 插入点

- 页面：`src/app/(app)/settings/page.tsx`（server component，`requireOwner()` + `settingsService`）。现有卡片顺序：账户 → 偏好设置 → AI（受控）→ 数据导出 → 数据导入。
- **插入位置：在「AI（受控）」卡片之后新增 `<Card title="Agent / MCP 接入" description="为外部 MCP 客户端签发只读 Token，默认关闭。">`，内嵌新组件 `src/components/settings/McpTokensCard.tsx`**（客户端组件，模式同 `AiStatusCard`：状态查询 + 创建表单 + 一次性明文展示 + 列表 + 撤销二次确认）。
- 管理路由：`src/app/api/mcp/tokens/route.ts` + `[id]/route.ts`（或独立 `src/app/api/settings/mcp-tokens/`——**推荐后者**，避免与协议端点 `/api/mcp` 混淆；二者 Next 路由不冲突，但语义分离更清晰）。全部 `withOwner` 包装。
- 偏好时区来源：`settingsService.getPreferences(ownerId)`（`OwnerAccount.timezone`），供 MCP 工具的 `ctx.timeZone`。

## ⑥ SDK 版本与接入差异（官方文档实测核对，2026-12-14）

来源：`ts.sdk.modelcontextprotocol.io/v2/serving/http`、`/v2/serving/web-standard`、GitHub Releases。

| 核对项 | 官方当前事实 | 与 PRD/提示词差异 |
|---|---|---|
| 最新稳定版 | **`2.5.0`（2026-12-08 发布）**，`@modelcontextprotocol/node` 保持 2.1.2 | PRD 基线 2.5.0 **正好一致**，无需升级决策 |
| 包名/导入 | `import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'` | ✅ 与 PRD 一致 |
| handler 形态 | `createMcpHandler(factory)` → `{ fetch, close, notify, bus }`；`fetch` 是 web-standard `(Request) => Promise<Response>` | ✅ |
| 工厂模型 | **工厂每请求执行一次**，返回新 `McpServer`；工厂参数 `{ era, authInfo, requestInfo }` | PRD"按请求构建 Server 的工厂"认知正确；**`authInfo` 在工厂参数里可直接解构**（PRD 只提了 fetch 第二参，实际两条通路都可用；工具 handler 内读 `ctx.http.authInfo`） |
| authInfo 签名 | `handler.fetch(request, { authInfo })`——SDK **不从 Header 读取也不验证** Token，验证必须在 handler 之前 | ✅ PRD 认知一致 |
| Host/Origin | handler **自身不校验** Host/Origin/Token；web-standard 运行时用 `hostHeaderValidationResponse(request, [hosts])` / `originValidationResponse(request, [origins])`（**导出自 `@modelcontextprotocol/server`**）挡在 `fetch` 之前；无 Origin 的请求直接放行；`http://*`/`https://*` 通配不被接受 | PRD"使用官方 SDK 的 Host/Origin 验证辅助能力"**属实**且这两个 helper 正适合 Next Route Handler；`MCP_ALLOWED_ORIGINS` 精确匹配语义与 helper 行为吻合 |
| stateless 兼容 | **默认即 stateless 服务 2025-era 客户端**（同工厂）；`legacy: 'stateless'`（默认）/`'reject'`；legacy SSE 传输在 `/v2/serving/legacy-clients` | PRD"默认提供 stateless 的 2025-era 兼容路径"**正确** |
| HTTP 方法 | 文档示例均为 `POST`；2.4.0 起 handler 对 405 响应统一带 `Allow: POST` 头；无 Origin 的 GET（SSE 订阅流）仅在会话/流场景 | PRD"导出 POST/GET/DELETE"需收敛：**v1 建议只导出 `POST` 委托 `handler.fetch`**（stateless 模式下 GET/DELETE 由 SDK 以 405+Allow 应答，无需手写；如需 CORS 再补 OPTIONS） |
| Next.js 专属 | 官方无 Next.js 专属文档；Route Handler 直接用 web-standard 形态：`export async function POST(req: NextRequest) { ...; return handler.fetch(req, { authInfo }) }`；**传原始 Request，勿先 `request.json()` 消耗 body** | 提示词要求正确；`export const runtime = "nodejs"` 显式声明 |
| Zod | 官方示例 `import * as z from 'zod/v4'` | 仓库 zod 4.6.7 支持该子路径导入，兼容 |
| 2.5.0 注意点 | 新增传递依赖 `@opentelemetry/api ~1.9.0`（默认关闭）；`structuredContent`-only 结果会自动补文本块（返回 `content: []` 保持旧行为）；`x-mcp-header` 参数校验收紧；Ajv/fast-uri 升级 | **需在实施报告记录**：新增间接依赖、structuredContent 自动文本块与 PRD §7.5"同时提供文本 content"的行为对齐（SDK 已自动做，勿重复） |

结论：**PRD 的 SDK 认知基本准确，无阻塞差异**；差异集中在"应导出的 HTTP 方法集合"（收敛为 POST 为主）与 authInfo 工厂参数这条额外通路。

## ⑦ PRD 差异与阻塞项清单（含 team-lead 裁定）

| # | 差异内容 | 影响阶段 | 建议处理 | 裁定（team-lead 已裁定） |
|---|---|---|---|---|
| D1 | **`APP_TIME_ZONE` 不存在**。仓库时区体系 = `DEFAULT_TIMEZONE`（env，仅首次初始化默认值）+ `OwnerAccount.timezone`（DB，运行时权威，经 `settingsService.getPreferences`/`createOwnerContext`）。PRD §7.4/§14 的 `APP_TIME_ZONE` 会引入第二权威 | Phase C/D | **不新增 `APP_TIME_ZONE`**；MCP `timeZone` 默认取 owner DB 偏好（覆盖 PRD"默认 APP_TIME_ZONE or UTC"）。其余 MCP_* 环境变量按 PRD 增补进 `serverEnvSchema` + `.env.example` | ✅ 不新增该环境变量。MCP 的 `timeZone` 默认取 `OwnerAccount.timezone`（owner 偏好），参数可显式覆盖。与"时区只认 owner"铁律一致 |
| D2 | **WorkLog 有可空 `durationMinutes`**（PRD 假设无时长字段）；Task 另有 `estimateMinutes/actualMinutes` | Phase D | `get_work_summary` 可输出"记录了时长的日志合计分钟（n/总条数覆盖）"，null 不计入且在 `dataLimitations` 声明部分覆盖；禁止条数推算时长的红线不变 | ✅ 可输出真实总时长，但**只统计非空值**，`dataQuality` 写"N 条中 M 条有时长字段"；空值不得当 0 |
| D3 | **工作域无目标模型**（仅 `LearningGoal`） | Phase D | `get_goal_progress` v1 仅返回学习目标；工具描述与 `dataLimitations` 明示"工作目标模型不存在"；不造虚拟目标（P0 允许≥6 个工具，此工具可缩范围或暂缓） | ✅ v1 仅 learning，工具描述里写明 |
| D4 | **时间线区间上限 92 天**（`TIMELINE_MAX_RANGE_DAYS`）vs PRD 默认最大 365 天 | Phase D | MCP 工具把 `MCP_MAX_DATE_RANGE_DAYS` 对 timeline 钳制到 92（复用现有常量，不放宽 service）；`dataLimitations` 说明 | ✅ 沿用领域自己的 92 天上限，超出返回 `RANGE_TOO_LARGE`，错误信息写明"时间线单次最多 92 天"；不为 MCP 放宽领域规则 |
| D5 | **复盘服务无 list 方法**（daily/weekly 均为按键单条 `get`） | Phase D | 在 review service 补最小只读 `list`（分页 + 区间），走既有 Repository 模式 | ✅ 批准补只读 list 方法（Phase D 做，走 Repository，不动现有表） |
| D6 | **diary 搜索能力差**：`q` ≤100 字符（PRD 2–200）、单 tag（PRD ≤10）、无命中片段（仅 180 字符固定摘要）、内存扫描 ≤20,000 行 | Phase D | MCP 层：query 2–200 校验后**钳到 100 传入**（或 Phase D 顺带放宽 `diaryEntriesQuerySchema` 上限至 200，属低风险 additive）；多 tag 在适配层对已过滤结果二次过滤；snippet 在 MCP DTO 层新增纯函数截取 | ✅ MCP 入参镜像现有服务真实能力（q 2–100、可选**单个** tag），差异写进 tool-catalog；不为此扩 diary 服务；摘要 180 字符沿用 |
| D7 | **分页风格冲突**：仓库普遍 page/pageSize 偏移分页（diary 为 offset cursor；timeline 为"天页"）；PRD 要求 opaque cursor | Phase D | 适配层做确定性映射（diary offset cursor 可直接复用，其排序键稳定；其他工具先支持 `page` 语义 + `hasMore`，`nextCursor` 编码 `{page}` 并绑定过滤参数；PRD 允许"记录 snapshot/排序规则"方案） | ✅ 适配层把 `{page, filters}` 编码成不透明 cursor（base64url），服务端解码后走 offset；cursor 解码失败一律当第一页并记录 warning；文档写明分页稳定性口径 |
| D8 | **概览无任意区间方法**（dashboard 仅"今天"；analytics 有区间但无模块启用态/数据新鲜度聚合） | Phase D | `get_personal_overview` 组合 `analyticsService.get` + `diaryQueryService.getStatus` + env 开关，适配层按 scope 裁剪；或补一个只读 `overview` service 方法（Phase D 决策，倾向组合不新增） | ✅ 按审计建议执行（适配层组合，按 scope 裁剪） |
| D9 | **Web 错误码是封闭清单**，无 MCP_* 码；`assertSameOrigin` 强制同源+Cookie，不适用 MCP 端点 | Phase C | MCP 错误码独立模块定义，不碰 `ERROR_CODES`；MCP 端点绕过 `withOwner`/`assertSameOrigin`（见 ③） | ✅ MCP 错误码独立模块 `src/modules/mcp/error-codes.ts`，不动 `ERROR_CODES`（它有契约测试守着） |
| D10 | **无限流通用机制**（仅登录 DB 限速）；**无审计保留期清理 job** | Phase F | 新增进程内每 Token 限流（文档声明单实例限制）；审计清理随 Phase F | ✅ 按建议执行（Phase F） |
| D11 | SDK 新增间接依赖 `@opentelemetry/api`；`structuredContent` 自动文本块行为 | Phase C/报告 | 固定 `@modelcontextprotocol/server@2.5.0` 精确版本；实施报告记录间接依赖与 content 行为 | ✅ 工具只返回 structuredContent，SDK 自动补文本，不手写第二份 |

**无阻塞项**：SDK 2.5.0 可用、认证复用路径清晰、迁移可开、Settings 插入点明确。最大工作量在 Phase D 的 DTO 裁剪/组合逻辑与 D5/D6 的两个只读方法补齐。

**Phase B 起手顺序（已按裁定确认）**：`McpApiToken`/`McpAuditLog` 迁移 → `mcp-token-service`（生成/Hash/校验/撤销）→ Scope 校验模块 → Settings 卡片与管理 API（`withOwner`）。不暴露任何工具。

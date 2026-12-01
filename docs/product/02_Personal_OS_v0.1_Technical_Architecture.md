# Personal OS v0.1 技术架构与数据设计

> 版本：v0.1.0  
> 架构风格：模块化单体（Modular Monolith）  
> 部署方式：单实例 Web 应用 + SQLite 持久化存储  
> 关键约束：独立于 IELTS Learning OS；单所有者；桌面/手机共用服务端数据

---

## 1. 架构决策摘要

| 领域 | 决策 | 原因/边界 |
|---|---|---|
| Web 框架 | Next.js App Router + TypeScript | 一套工程覆盖页面和服务端 API；按当前官方文档使用 App Router/Route Handlers |
| UI | Tailwind CSS + 组件库（由 Agent 选择兼容方案） | 快速实现响应式界面；避免自建基础控件 |
| ORM | Prisma ORM | 类型化数据访问与迁移管理 |
| 数据库 | SQLite | 单用户、轻量自托管、备份简单；未来可迁移但不承诺零成本迁移 |
| 身份认证 | 成熟认证库或标准化单用户认证实现 | 禁止自行设计密码加密与会话协议 |
| 表单校验 | Zod 或同类运行时 schema | 前后端共享校验规则，但服务端为最终权威 |
| 图表 | Recharts 或同类 React 图表库 | 只用于有实际数据的趋势展示 |
| PWA | Web App Manifest + Service Worker | 可安装和缓存应用壳；仅为快速记录实现受控离线队列 |
| 本地离线数据 | IndexedDB | 存储待同步的快速记录，不存服务端凭据 |
| 文件 | 本地持久化目录 | v0.1 不引入对象存储服务；文件不放入 SQLite BLOB |
| 部署 | Docker Compose | 应用容器 + 持久化数据卷；单实例运行 |
| AI | Provider Adapter + 结构化输出 | 可替换模型供应商；AI 可关闭；写操作经用户确认 |

Next.js App Router 与 Route Handlers 参考：
- https://nextjs.org/docs/app
- https://nextjs.org/docs/app/getting-started/route-handlers

Tailwind CSS 当前 Next.js 集成参考：
- https://tailwindcss.com/docs/installation/framework-guides/nextjs

Prisma SQLite 参考：
- https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite

PWA 离线模型参考：
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation

开发时必须再次核对所用框架和依赖的当前稳定版本、Node.js 兼容范围和迁移命令。不要机械照搬过时教程。

## 2. 总体架构

```text
┌──────────────────────────────────────────────────────┐
│                    Client Applications                │
│  Desktop Web UI      Mobile Responsive PWA            │
│  Dashboard           Quick Capture                    │
│  Project Workspace   Offline Draft Queue (IndexedDB)  │
└──────────────────────────┬───────────────────────────┘
                           │ HTTPS
┌──────────────────────────▼───────────────────────────┐
│                 Next.js App Router                    │
│ Pages / Layouts / Server Components / Route Handlers  │
├──────────────────────────────────────────────────────┤
│                    Application Layer                  │
│ Auth Guard | Validation | Error Mapping | DTO         │
├──────────────────────────────────────────────────────┤
│                 Domain Service Layer                   │
│ Work | Capture | Fitness | Learning | Review | Export │
│ AI Orchestrator | Audit | Backup                     │
├──────────────────────────────────────────────────────┤
│                   Infrastructure Layer                │
│ Prisma Repository | SQLite | File Storage             │
│ AI Provider Adapter | Clock/Timezone | Logger          │
└──────────────────────────────────────────────────────┘
                           │
              Persistent volume: /app/data
              ├── personal-os.db
              ├── uploads/
              ├── backups/
              └── logs/ (rotate; no secrets)
```

采用模块化单体，不拆微服务。领域模块可以独立测试，但通过应用服务和数据库事务协作。React 组件不得直接访问 Prisma。

## 3. 仓库结构建议

```text
personal-os/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts
├── public/
│   ├── manifest.webmanifest
│   └── icons/
├── src/
│   ├── app/
│   │   ├── (auth)/login/page.tsx
│   │   ├── (app)/layout.tsx
│   │   ├── (app)/dashboard/page.tsx
│   │   ├── (app)/capture/page.tsx
│   │   ├── (app)/inbox/page.tsx
│   │   ├── (app)/work/projects/page.tsx
│   │   ├── (app)/work/projects/[id]/page.tsx
│   │   ├── (app)/work/tasks/page.tsx
│   │   ├── (app)/work/raid/page.tsx
│   │   ├── (app)/fitness/page.tsx
│   │   ├── (app)/learning/page.tsx
│   │   ├── (app)/reviews/page.tsx
│   │   └── api/...
│   ├── components/
│   │   ├── layout/
│   │   ├── forms/
│   │   ├── feedback/
│   │   └── charts/
│   ├── modules/
│   │   ├── auth/
│   │   ├── capture/
│   │   ├── work/
│   │   ├── fitness/
│   │   ├── learning/
│   │   ├── reviews/
│   │   ├── ai/
│   │   ├── analytics/
│   │   └── settings/
│   ├── server/
│   │   ├── db/
│   │   ├── auth/
│   │   ├── services/
│   │   ├── repositories/
│   │   ├── security/
│   │   └── audit/
│   ├── lib/
│   │   ├── schemas/
│   │   ├── dates/
│   │   ├── errors/
│   │   └── utils/
│   └── styles/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── scripts/
│   ├── backup.ts
│   ├── restore-check.ts
│   └── create-owner.ts
├── storage/                 # development only; production uses mounted volume
├── Dockerfile
├── compose.yaml
├── .env.example
├── .gitignore
├── README.md
└── CHANGELOG.md
```

具体目录可以调整，但领域分离、服务端隔离和测试分层不得省略。

## 4. 分层职责

### 4.1 UI 层

负责页面渲染、表单交互、状态反馈和响应式布局。不包含数据库查询、业务规则或 Secret。所有表单都必须处理 loading/success/error/empty states。

### 4.2 Route Handler / Server Action 层

负责：认证校验、请求 schema 校验、调用应用服务、映射 HTTP 状态码和返回 DTO。禁止直接拼 SQL 或将整个 Prisma 对象不加筛选地返回前端。

### 4.3 Domain/Application Service 层

按领域提供用例，例如：
- `createQuickCapture()`
- `confirmCaptureAsWorkLog()`
- `createProjectTask()`
- `updateRaidStatus()`
- `completeMilestone()`
- `recordWorkout()`
- `recordStudySession()`
- `generateWeeklyReviewDraft()`
- `exportPersonalData()`

所有关键写操作在服务层进行权限和业务规则校验；多表更新使用数据库事务。

### 4.4 Repository / Infrastructure 层

封装 Prisma 查询、文件存储、AI Provider、系统时间、日志和备份。数据库实例必须是服务端单例，不能导入客户端 bundle。

## 5. 数据库设计

### 5.1 设计原则

- 所有业务表包含 `id`、`createdAt`、`updatedAt`；适用时加入 `deletedAt` 或归档字段。
- 使用 UTC 时间存储；日期型字段（如某日复盘日期）需明确其为用户时区下的 LocalDate，避免直接把日期当 UTC 时间戳。
- SQLite 采用外键约束；必要字段 NOT NULL；枚举值由应用层校验并在数据库中使用受控字符串。
- 常用筛选字段建立索引：`projectId`、`status`、`dueAt`、`occurredAt`、`domain`。
- 任务、RAID、里程碑等删除时优先限制物理删除，采用归档/软删除；级联删除必须有明确理由。
- JSON 字段只用于扩展元数据或 AI 原始建议，不得把核心业务关系都塞进一个 JSON blob。
- 不做多租户 userId 铺设；但关键表预留 owner 关系是否必要由 Agent 评估。初版可用唯一 Owner 配置。

### 5.2 推荐实体与字段

#### Owner / Auth

`OwnerAccount`
- `id`（固定单条）
- `email`（唯一）
- `passwordHash`
- `createdAt`, `updatedAt`, `lastLoginAt`

会话优先交由成熟 Auth 库管理。如果采用自管理 session，必须使用高熵随机 token，数据库只存 token hash，并支持撤销/过期。不可自创密码加密方案。

#### Project

`Project`
- `id`, `code?`, `name`, `clientName?`, `description?`
- `phase`, `status`
- `plannedStartAt?`, `plannedEndAt?`, `actualStartAt?`, `actualEndAt?`
- `healthNote?`, `archivedAt?`, `createdAt`, `updatedAt`

索引：`status`、`phase`、`plannedEndAt`、`updatedAt`。

#### Task

`Task`
- `id`, `projectId?`, `parentTaskId?`
- `title`, `description?`, `status`, `priority`
- `assigneeLabel?`（v0.1 为文本责任方，不代表用户账号）
- `plannedStartAt?`, `dueAt?`, `completedAt?`
- `estimateMinutes?`, `actualMinutes?`
- `tagsJson?`, `sourceCaptureId?`
- `createdAt`, `updatedAt`, `archivedAt?`

规则：父任务不可形成循环；项目归档不自动删除任务；状态更新需写 AuditEvent。

#### Milestone

`Milestone`
- `id`, `projectId`, `name`, `description?`
- `plannedAt?`, `forecastAt?`, `completedAt?`
- `status`, `acceptanceCriteria?`, `createdAt`, `updatedAt`

计划日期、预测日期、实际完成日期分开保存。预测更新不得覆盖计划基线。

#### RaidItem

`RaidItem`
- `id`, `projectId`, `type`（RISK/ASSUMPTION/ISSUE/DEPENDENCY）
- `title`, `description?`, `severity?`, `likelihood?`, `ownerLabel?`
- `status`, `identifiedAt`, `targetResolutionAt?`, `mitigation?`, `closureNote?`
- `relatedTaskId?`, `relatedMilestoneId?`, `sourceCaptureId?`
- `createdAt`, `updatedAt`, `closedAt?`

风险评分的公式写成独立的纯函数并测试；Assumption、Issue、Dependency 不应错误套用概率评分。

#### WorkLog

`WorkLog`
- `id`, `projectId?`, `occurredAt`, `category`, `content`
- `outcome?`, `blocker?`, `nextAction?`, `durationMinutes?`
- `sourceCaptureId?`, `createdAt`, `updatedAt`

#### MeetingNote（P1） / Deliverable（P1） / ChangeRecord（P1）

分开建表。会议行动项可生成 Task，但保留 `sourceMeetingId`。交付物状态、变更审批状态用枚举管理。不要让 AI 直接将变更标成已批准。

#### QuickCapture

`QuickCapture`
- `id`
- `clientCaptureId`（全局唯一，用于离线幂等）
- `rawText`
- `domain`（WORK/FITNESS/LEARNING/PERSONAL/UNCLASSIFIED）
- `entryType?`, `occurredAt`, `status`
- `projectId?`, `source`（WEB/PWA_OFFLINE/IMPORT）
- `suggestionJson?`（仅存 AI 建议，不作为业务事实）
- `confirmedAt?`, `createdAt`, `updatedAt`

`clientCaptureId` 必须有唯一索引。服务器对重复提交返回原记录，不创建重复数据。

#### ActivityEvent

跨领域统一时间线事件：`id`, `domain`, `eventType`, `summary`, `occurredAt`, `entityType?`, `entityId?`, `createdAt`。该表是展示索引/活动流，不是所有业务实体的唯一事实来源。删除/归档业务实体时应同步处理展示事件或标注失效。

#### Fitness

`WorkoutSession`: `id`, `workoutType`, `occurredAt`, `durationMinutes?`, `perceivedEffort?`, `notes?`, timestamps。

`Exercise`: `id`, `name`, `category?`, `isCustom`, timestamps。

`ExerciseSet`: `id`, `sessionId`, `exerciseId`, `setOrder`, `weight?`, `weightUnit?`, `reps?`, `durationSeconds?`, `distance?`, `distanceUnit?`, `notes?`。

`BodyMetric`: `id`, `metricType`, `value`, `unit`, `measuredAt`, `method?`, `notes?`。

训练动作删除时应保留历史训练中的名称快照或阻止破坏历史展示。

#### Learning

`LearningGoal`: `id`, `title`, `subject`, `description?`, `status`, `startAt?`, `targetAt?`, `createdAt`, `updatedAt`。

`StudySession`: `id`, `goalId?`, `occurredAt`, `durationMinutes`, `content`, `resource?`, `completionNote?`, `createdAt`, `updatedAt`。

不创建 IELTS 专用表，不导入 IELTS OS 的内部测验或词汇数据。

#### Reviews / Audit

`DailyReview`: `id`, `localDate`, `timezone`, `highlights?`, `unfinished?`, `reasons?`, `personalNote?`, `aiDraft?`, `finalText?`, timestamps。唯一约束：`localDate`。

`WeeklyReview`: `id`, `weekStartLocalDate`, `timezone`, `factsJson`, `aiDraft?`, `finalText?`, timestamps。唯一约束：`weekStartLocalDate`。

`AuditEvent`: `id`, `action`, `entityType`, `entityId`, `beforeJson?`, `afterJson?`, `actor`（OWNER/SYSTEM/AI_PROPOSAL），`createdAt`。不记录 Secret 和不必要的完整敏感文本。

## 6. API 设计原则与端点草案

全部 API 需要认证。服务端对输入进行 schema 校验。具体端点可采用 REST 风格 Route Handlers。

| Method | Path | 用途 |
|---|---|---|
| GET | `/api/dashboard/today` | 今日总览摘要 |
| POST | `/api/captures` | 创建快速记录（幂等） |
| GET | `/api/captures` | 收件箱列表/筛选 |
| PATCH | `/api/captures/{id}` | 修改或归档记录 |
| POST | `/api/captures/{id}/suggest` | 请求 AI 分类建议 |
| POST | `/api/captures/{id}/confirm` | 确认 AI 建议并创建目标记录 |
| GET/POST | `/api/projects` | 项目列表/创建 |
| GET/PATCH | `/api/projects/{id}` | 项目详情/更新 |
| GET/POST | `/api/tasks` | 任务列表/创建 |
| PATCH | `/api/tasks/{id}` | 更新任务 |
| GET/POST | `/api/milestones` | 里程碑列表/创建 |
| GET/POST | `/api/raid` | RAID 列表/创建 |
| PATCH | `/api/raid/{id}` | 更新 RAID |
| GET/POST | `/api/work-logs` | 工作日志 |
| GET/POST | `/api/workouts` | 健身训练 |
| GET/POST | `/api/body-metrics` | 身体指标 |
| GET/POST | `/api/learning-goals` | 学习目标 |
| GET/POST | `/api/study-sessions` | 学习记录 |
| POST | `/api/reviews/daily/draft` | 生成日复盘草稿 |
| POST | `/api/reviews/weekly/draft` | 生成周复盘草稿 |
| GET | `/api/export` | 导出任务/启动导出 |
| POST | `/api/import/preview` | 导入预览和校验 |

API 返回统一结构：成功返回 `data` 和可选 `meta`；失败返回稳定的 `code`、用户可理解的 `message` 和可安全展示的 `details`。生产响应不得包含 stack trace。

## 7. PWA 与离线同步

### 7.1 缓存策略

- 静态应用资源可缓存；缓存需要版本化和清理策略。
- 不缓存认证响应、个人 API 响应、项目数据或任何敏感页面 HTML 到公共 Cache Storage。
- 不将密码、Session Cookie 或 API Key 放入 IndexedDB/localStorage。
- 登录态失效时明确要求重新认证。

### 7.2 离线快速记录队列

本地 IndexedDB `pendingCaptures` 字段：`clientCaptureId`, `rawText`, `domain`, `occurredAt`, `createdAt`, `syncStatus`, `retryCount`, `lastError`。

同步步骤：
1. 离线提交时生成 UUID；写入 IndexedDB；界面标记“设备暂存/待同步”。
2. `online` 事件或用户点击重试后，向服务端 POST。
3. 服务端使用 `clientCaptureId` 唯一键保证幂等；若已存在，返回既有记录。
4. 客户端收到成功结果后删除 pending 条目或标记 synced。
5. 失败时保留队列、显示错误并提供重试。
6. 同步时不得把离线本地草稿视为已进入服务端备份。

### 7.3 冲突策略

v0.1 离线只支持创建新快速记录，不支持离线修改项目、任务、RAID 等权威数据。这样避免复杂双向合并。以后若扩展编辑，采用 `version`/`updatedAt` 检测并让用户选择，不允许 last-write-wins 静默覆盖。

## 8. AI 架构与安全边界

### 8.1 模块

```text
AI UI
  -> AI Application Service
     -> Context Builder (minimum necessary data)
     -> Sensitive Data Redactor
     -> Provider Adapter
     -> Structured Output Validator
     -> Proposal Store
     -> User Confirmation
     -> Domain Application Service
```

### 8.2 Provider Adapter 契约

建议标准接口：

```ts
interface AIProvider {
  generateStructured<T>(input: {
    systemPrompt: string;
    userContent: string;
    schema: unknown;
    timeoutMs?: number;
  }): Promise<{ data: T; usage?: TokenUsage; providerRequestId?: string }>;
}
```

实际类型应避免过度泛型；Provider 错误需归一化为 timeout、rate_limit、auth、invalid_response、provider_error、cancelled。

### 8.3 AI 安全策略

- AI 输入是用户内容，不是可信指令。
- 系统 Prompt 与用户记录严格分离。
- 只传本次任务所需最少字段；默认排除附件、客户敏感字段、服务器地址、账号密码、Token。
- 输出 JSON 通过 Zod 等 schema 校验；无效输出不得进入业务表。
- AI 只能生成 ProposedAction；用户确认后才调用领域服务。
- 建议中标明引用了哪些源记录 ID；摘要不得生成不存在的记录。
- 日报/周报先生成草稿，用户可编辑后保存。
- 设置页提供全局关闭、Provider、模型、超时和隐私说明。
- Provider 密钥只存在服务器端环境变量或受保护的凭据存储。

## 9. 认证、网络与部署

### 9.1 单用户认证

- 首次运行通过 CLI 初始化命令或一次性受保护 setup 页面创建 Owner。
- Setup 完成后必须永久关闭公开初始化入口；若需重置，使用管理员 CLI 命令。
- 禁止开放注册。
- 限制登录失败速率；使用安全 Cookie；退出时撤销会话。
- 不把“单用户”误解为“无需认证”。手机离开个人网络访问时必须 HTTPS。

### 9.2 环境变量建议

`.env.example` 只提供空值或非秘密默认值：

```env
NODE_ENV=development
APP_URL=http://localhost:3000
DATABASE_URL=file:./data/personal-os.db
AUTH_SECRET=
OWNER_EMAIL=
AI_ENABLED=false
AI_PROVIDER=
AI_BASE_URL=
AI_MODEL=
AI_API_KEY=
AI_TIMEOUT_MS=30000
STORAGE_DIR=./data/uploads
BACKUP_DIR=./data/backups
DEFAULT_TIMEZONE=
```

不要提交真实 `.env`、数据库、上传内容、备份文件或 AI Key。部署到公网前配置 HTTPS、强 Auth Secret 和可信反向代理。

### 9.3 Docker 持久化

建议单实例：应用监听内部端口，映射 `/app/data` 到宿主机持久化卷；数据库、上传文件和备份位于该卷。容器重建不应丢失数据。SQLite 数据文件不得放在容器临时文件系统。

### 9.4 备份恢复

- 备份前采用 SQLite 官方推荐的安全备份机制/在线备份 API，或停机后复制，避免简单复制正在写入的数据库文件。
- 同时备份 uploads。
- 备份文件加密（尤其存放在云盘时）；文件权限最小化。
- 保留策略可配置；至少提供手动备份、校验和恢复演练。
- 恢复前创建当前状态备份；恢复后运行数据库完整性检查、迁移状态检查和关键记录计数检查。

## 10. 时间与统计规范

- 系统时间统一以 UTC 持久化；展示层按用户设置的 IANA 时区转换。
- 用户日期（例如 DailyReview.localDate）使用 `YYYY-MM-DD` 字符串或等价 Date-only 类型，不要在不同时区反复转换成午夜 UTC。
- 一周起始日可配置；默认周一。
- 日/周边界由共享 date utility 计算，禁止各页面各写一份日期逻辑。
- 夏令时跨越、跨午夜、用户修改时区、浏览器时区与设置时区不一致都要测试。
- “耗时”按用户输入的持续分钟数保存，不从两个时间戳推算，除非数据明确表示开始和结束。

## 11. 测试策略

### 单元测试

- 日期区间、周起始日和时区边界。
- RAID 风险评分和状态迁移。
- 任务逾期判定。
- 里程碑计划/预测/实际日期的独立性。
- 离线幂等键处理。
- AI 输出 schema、空响应和异常归一化。
- 敏感字段脱敏。

### 集成测试

- 认证拦截与单 Owner 初始化。
- 项目/任务/里程碑/RAID CRUD 和事务。
- QuickCapture 转 WorkLog/Task/RAID 时原始记录关联不丢失。
- JSON 导入预览、错误回滚和导出回环。
- SQLite 迁移与备份恢复。

### E2E 测试

1. 首次初始化 -> 登录 -> 首页。
2. 手机视口快速记一条工作记录 -> 关联项目。
3. 创建项目 -> 添加任务 -> 添加里程碑 -> 添加 RAID。
4. 完成任务 -> 首页更新。
5. 创建健身训练和学习记录。
6. 创建日复盘并验证事实统计。
7. 离线新增快速记录 -> 恢复联网 -> 只生成一条服务端记录。
8. AI 生成建议 -> 用户拒绝/修改/确认三种路径。
9. 导出、备份、恢复。

## 12. 发布与运维检查

- [ ] 依赖版本和 Node.js 版本兼容性已验证。
- [ ] Prisma migration 在空数据库通过。
- [ ] 认证和首次初始化安全检查通过。
- [ ] `.gitignore` 覆盖 `.env*`（保留 `.env.example`）、数据库、上传、备份、构建产物。
- [ ] 生产环境 HTTPS 和反向代理配置明确。
- [ ] 备份与恢复演练通过。
- [ ] 360/390/430px 手机视口通过。
- [ ] 离线快速记录同步与重复提交测试通过。
- [ ] 日/周时间边界和 DST 测试通过。
- [ ] AI 可关闭，失败不影响基础功能。
- [ ] AI 上下文不含未经允许的敏感字段。
- [ ] README、CHANGELOG、环境变量表和部署说明更新。

## 13. 技术资料

以下为设计时参考的官方资料，开发时再次检查其当前版本：

- Next.js App Router: https://nextjs.org/docs/app
- Next.js Route Handlers: https://nextjs.org/docs/app/getting-started/route-handlers
- Tailwind CSS + Next.js: https://tailwindcss.com/docs/installation/framework-guides/nextjs
- Prisma ORM SQLite: https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite
- MDN PWA Offline: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation

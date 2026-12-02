# Personal OS v0.1 — Phase 1 工作闭环施工图

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0 |
| 编写人 | 架构师 高见远（software-architect） |
| 读者 | 工程师（寇豆码）、验收工程师 |
| 基线仓库 | `/Users/bing/personal-os`，HEAD `4e86145` |
| 上游文档 | `docs/product/01/02/04`、`docs/architecture/phase0-design.md` |
| 状态 | 待实施 |

---

## 0. 范围与边界声明

### 0.1 本阶段必做（PRD §9 Phase 1，全部 P0 发布阻断项）

1. **Project**：CRUD（归档代替物理删除）+ 列表筛选 + 详情标签页
2. **Task**：CRUD + 子任务 + 状态/优先级/截止日 + 逾期标识 + 今天/本周/全部视图
3. **Milestone**：CRUD + `plannedAt` / `forecastAt` / `completedAt` 三日期独立
4. **RAID**：四类（RISK/ASSUMPTION/ISSUE/DEPENDENCY）CRUD + 筛选 + 关闭
5. **WorkLog**：CRUD + 按日期/项目查询
6. **今日总览**：接真实数据（今日任务、到期事项、近期里程碑、需关注 RAID、最近日志）
7. **QuickCapture**：全局快速记录（原文保存、五领域、可选项目关联）+ 收件箱
8. **转换确认流**：Capture → WorkLog / Task / RAID，失败保留原 Capture，带 `sourceCaptureId`
9. **审计**：项目状态、任务状态、里程碑日期、RAID 状态、Capture 转换写 `AuditEvent`

### 0.2 本阶段不做

- 健身 / 学习 / 复盘 / 跨领域时间线 UI（`ActivityEvent` **写入**要做，展示是 Phase 2）
- PWA、Service Worker、IndexedDB 离线队列、幂等同步（Phase 3）
- 导入导出 / 备份恢复界面（Phase 3）
- AI 与 `suggestionJson` 的写入（Phase 4）
- `MeetingNote` / `Deliverable` / `ChangeRecord` 三表（PRD 标 P1，前几轮已决定延后，**本阶段不建表、不迁移**）
- 改密 UI、主题实际切换、`/api` catch-all 404 包络（已知限制，本阶段不动）

### 0.3 Schema 变更原则

**不改 `prisma/schema.prisma`，不加 migration。** 现有 19 张表足以支撑上述全部 P0 规则。唯一发现的语义缺口（RAID 风险评分手动覆盖）见 §12 冲突 C1，已给出"不改 schema"的默认解法。

> **实施结果补记（T23 收尾，2026-12-02）**：这条原则在执行中有**一处经拍板的例外**。
> C1 提交拍板后由 **T12** 落地了 1 个 additive migration
> `20261202103929_add_raid_risk_score_override`，内容只有
> `ALTER TABLE "raid_item" ADD COLUMN "riskScoreOverride" INTEGER;`。
> 表数仍 19，无删表 / 改列 / 数据迁移。**T13–T23 未再动过 schema**（`prisma/migrations/` 下只有
> `20261201134310_init` 与本条）。后续阶段继续按本节原则执行：要加列必须先像 C1 那样单独拍板，
> 不要顺手改。详见 `phase1-acceptance-report.md` §4「数据库变化」。

### 0.4 不重新发明 Phase 0 约定

以下现有实现是唯一入口，本阶段直接复用：

| 已有能力 | 文件 | 用法 |
|---|---|---|
| 统一错误与 HTTP 映射 | `src/lib/errors/{app-error,error-codes}.ts` | 服务层只抛 `AppError`；不新增错误码（业务冲突用现有 `CONFLICT`） |
| 统一响应包络 | `src/lib/api/response.ts` | `ok(data, {meta})` / `fail()` |
| 鉴权包装 | `src/lib/api/handler.ts` | 所有 Route Handler 用 `createRouteHandler` / `withOwner` |
| JSON 请求体解析 | `src/lib/api/request.ts` | `readJsonBody(req)`，不手写 `req.json()` |
| 审计写入 | `src/server/audit/audit-service.ts` | `auditService.record()`；**需扩展 `AUDIT_ACTIONS`（T12）** |
| 时区与日期 | `src/lib/dates/*` | 一律 `@/lib/dates`，禁止本机时区 API |
| 分页 | 无 | **新增** `src/lib/pagination.ts`（T12） |
| UI 控件 | `src/components/ui/*`（7 个） | **新增** `DataTable`（T13），其余复用 |
| 导航数据源 | `src/components/layout/nav-items.tsx` | 按 §6.4 逐项把 `null` 换成真实路径 |
| 客户端请求 | `src/lib/api/client.ts`（仅 POST/PATCH） | **扩展** GET/DELETE（T12）；错误文案表同步扩展 |

---

## 1. 分层落点

### 1.1 目录与职责

```text
src/
├── modules/
│   ├── work/
│   │   ├── enums.ts              # 全部工作领域枚举常量 + 中文标签
│   │   ├── schemas/
│   │   │   ├── common.ts         # id / 分页 / 日期范围等共享片段
│   │   │   ├── project.ts        # create/update/list/query
│   │   │   ├── task.ts
│   │   │   ├── milestone.ts
│   │   │   ├── raid.ts
│   │   │   └── work-log.ts
│   │   ├── dto/
│   │   │   ├── project.ts        # toProjectDto / toProjectDetailDto
│   │   │   ├── task.ts
│   │   │   ├── milestone.ts
│   │   │   ├── raid.ts
│   │   │   └── work-log.ts
│   │   └── rules/                # ★ 纯函数层，零 IO、零 Prisma、零 next 依赖
│   │       ├── task-status.ts
│   │       ├── task-overdue.ts
│   │       ├── task-parent.ts
│   │       └── raid-score.ts
│   └── capture/
│       ├── schemas.ts            # create/list/update/convert
│       ├── dto.ts
│       └── rules/
│           └── idempotency.ts    # clientCaptureId 规整与小工具
├── server/
│   ├── repositories/
│   │   ├── project-repository.ts
│   │   ├── task-repository.ts
│   │   ├── milestone-repository.ts
│   │   ├── raid-repository.ts
│   │   ├── work-log-repository.ts
│   │   ├── capture-repository.ts
│   │   └── activity-repository.ts
│   └── services/
│       ├── project-service.ts
│       ├── task-service.ts
│       ├── milestone-service.ts
│       ├── raid-service.ts
│       ├── work-log-service.ts
│       ├── capture-service.ts
│       ├── conversion-service.ts
│       └── dashboard-service.ts
└── app/
    ├── api/
    │   ├── projects/...
    │   ├── tasks/...
    │   ├── milestones/...
    │   ├── raid/...
    │   ├── work-logs/...
    │   ├── captures/...
    │   └── dashboard/today/route.ts
    └── (app)/
        ├── dashboard/page.tsx                    # 改为真实数据
        ├── work/projects/page.tsx
        ├── work/projects/[id]/page.tsx
        ├── work/tasks/page.tsx
        ├── work/milestones/page.tsx
        ├── work/raid/page.tsx
        ├── work/work-logs/page.tsx
        ├── capture/page.tsx                      # 全局快速记录
        └── inbox/page.tsx
```

### 1.2 层间规则（沿用 Phase 0 §4.1，不新增例外）

- **RSC 页面**：直接调 `src/server/services/*`，不经过自己的 API（少一跳）；需要交互的客户端组件才通过 `src/lib/api/client.ts` 调 Route Handler
- **Route Handler**：`readJsonBody` → `schema.parse` → `service.*` → `ok()`；**不写 try/catch**，不写 Prisma
- **Service**：业务规则 + 事务 + 审计 + ActivityEvent；只抛 `AppError`
- **Repository**：Prisma 查询 + 白名单 `select`/`include`；不含规则
- **Rules**：纯函数，位于 `modules/*/rules/`，同时被 service（服务端权威）与前端表单（即时提示）引用，但**前端引用不能替代服务端校验**

---

## 2. 完整 API 端点表

### 2.1 通用约定

- 所有端点都需要会话（`withOwner`），无公开端点（`/api/health` 除外）
- 成功：`{ data, meta? }`；失败：`{ code, message, details? }`
- 列表统一支持 `page`（默认 1）、`pageSize`（默认 20，**上限 100**），`meta = { page, pageSize, total, totalPages }`
- Query 对象一律 `z.object({...}).strict()`——未知查询参数直接 400，避免拼错筛选条件却静默返回全量
- 时间入参：ISO 8601 带时区（如 `2026-12-01T10:00:00+08:00`）；日期入参：`YYYY-MM-DD`（用户时区下的日期）
- 无物理删除端点；归档用 `PATCH` + `archivedAt` / `status=ARCHIVED`

### 2.2 端点清单

| Method | Path | 用途 | 请求 schema 要点 | 响应 DTO | 分页上限 |
|---|---|---|---|---|---|
| GET | `/api/projects` | 项目列表 | `status?`, `phase?`, `clientName?`, `q?`, `includeArchived?=false`, `page`, `pageSize` | `ProjectDto[]` + `meta` | 100 |
| POST | `/api/projects` | 创建项目 | `name`(1–120), `code?`(≤40,唯一), `clientName?`, `description?`, `phase?`(自定义字符串≤50), `status?`, `plannedStartAt?`, `plannedEndAt?` | `ProjectDto` 201 | — |
| GET | `/api/projects/{id}` | 项目详情 | `id` | `ProjectDetailDto`（含任务/里程碑/RAID/日志各最近 5 条 + 计数） | — |
| PATCH | `/api/projects/{id}` | 更新项目 | 同上字段，全部可选；`status` 变更写审计 | `ProjectDto` | — |
| POST | `/api/projects/{id}/archive` | 归档（不级联） | 空 body | `ProjectDto` 200 | — |
| GET | `/api/tasks` | 任务列表 | `projectId?`, `status?`, `priority?`, `view?=today\|week\|all`, `q?`, `includeArchived?=false`, `page`, `pageSize` | `TaskDto[]` + `meta` | 100 |
| POST | `/api/tasks` | 创建任务 | `title`(1–200), `projectId?`, `parentTaskId?`, `description?`, `status?`, `priority?`, `assigneeLabel?`, `plannedStartAt?`, `dueAt?`, `estimateMinutes?`, `tags?`(string[]≤20) | `TaskDto` 201 | — |
| GET | `/api/tasks/{id}` | 任务详情（含子任务） | `id` | `TaskDetailDto` | — |
| PATCH | `/api/tasks/{id}` | 更新任务 | 创建字段子集 + `dueLocalDate?`（见 §7.3） | `TaskDto` | — |
| POST | `/api/tasks/{id}/status` | 状态迁移（唯一改状态入口） | `{status, reason?}`；非法迁移 → 400 | `TaskDto` | — |
| POST | `/api/tasks/{id}/archive` | 归档任务 | 空 body | `TaskDto` | — |
| GET | `/api/milestones` | 里程碑列表 | `projectId?`, `status?`, `page`, `pageSize` | `MilestoneDto[]` + `meta` | 100 |
| POST | `/api/milestones` | 创建里程碑 | `projectId`(必填且项目未归档), `name`, `plannedAt?`, `forecastAt?`, `completedAt?`, `status?`, `acceptanceCriteria?` | `MilestoneDto` 201 | — |
| GET | `/api/milestones/{id}` | 详情 | `id` | `MilestoneDto` | — |
| PATCH | `/api/milestones/{id}` | 更新（三日期独立） | 只改传入字段；`forecastAt` 永不影响 `plannedAt` | `MilestoneDto` | — |
| POST | `/api/milestones/{id}/complete` | 达成 | `{completedAt?}`（省略用 now） | `MilestoneDto` | — |
| GET | `/api/raid` | RAID 列表 | `projectId?`, `type?`, `status?`, `severity?`, `q?`, `page`, `pageSize` | `RaidItemDto[]` + `meta` | 100 |
| POST | `/api/raid` | 创建 RAID | `type`(四值), `title`, `projectId?`, `description?`, `severity?`, `likelihood?`(仅 RISK), `ownerLabel?`, `identifiedAt?`, `targetResolutionAt?`, `mitigation?`, `relatedTaskId?`, `relatedMilestoneId?` | `RaidItemDto` 201 | — |
| GET | `/api/raid/{id}` | 详情 | `id` | `RaidItemDto` | — |
| PATCH | `/api/raid/{id}` | 更新 | 创建字段子集；非 RISK 传 `likelihood` → 400 | `RaidItemDto` | — |
| POST | `/api/raid/{id}/close` | 关闭 | `{closureNote}`（必填） | `RaidItemDto` | — |
| GET | `/api/work-logs` | 日志列表 | `projectId?`, `fromLocalDate?`, `toLocalDate?`, `category?`, `q?`, `page`, `pageSize` | `WorkLogDto[]` + `meta` | 100 |
| POST | `/api/work-logs` | 创建日志 | `content`(1–5000), `occurredAt?`, `projectId?`, `category?`, `outcome?`, `blocker?`, `nextAction?`, `durationMinutes?` | `WorkLogDto` 201 | — |
| GET | `/api/work-logs/{id}` | 详情 | `id` | `WorkLogDto` | — |
| PATCH | `/api/work-logs/{id}` | 编辑（保留原文可追溯） | 创建字段子集 | `WorkLogDto` | — |
| POST | `/api/captures` | 新建快速记录（**幂等**） | `clientCaptureId`(UUID), `rawText`(1–5000), `domain`(五值), `occurredAt?`, `projectId?`, `entryType?` | `{capture, created:boolean}` 201/200 | — |
| GET | `/api/captures` | 收件箱列表 | `domain?`, `status?`, `q?`, `page`, `pageSize` | `QuickCaptureDto[]` + `meta` | 100 |
| GET | `/api/captures/{id}` | 详情（含已转换目标） | `id` | `CaptureDetailDto` | — |
| PATCH | `/api/captures/{id}` | 编辑/归档 | `rawText?`, `domain?`, `entryType?`, `projectId?`, `status?` | `QuickCaptureDto` | — |
| POST | `/api/captures/{id}/convert` | **确认转换** | `{target:"WORKLOG"\|"TASK"\|"RAID", payload:..., idempotencyKey: UUID}` | `{capture, entity}` 201；已转换 → 409 | — |
| GET | `/api/dashboard/today` | 今日总览（供移动端） | 无 | `TodayDashboardDto` | — |

**说明**：`/api/dashboard/today` 与 RSC 首页共用 `dashboardService.getToday()`，不重复实现逻辑。

---

## 3. 关键服务层接口签名（定死）

### 3.1 Project

```ts
// src/server/services/project-service.ts
export type CreateProjectInput = {
  name: string;
  code?: string;
  clientName?: string;
  description?: string;
  phase?: string;          // 允许自定义阶段名（≤50），不做 z.enum 白名单
  status?: ProjectStatus;
  plannedStartAt?: Date;
  plannedEndAt?: Date;
};

export type ProjectQuery = {
  status?: ProjectStatus;
  phase?: string;
  clientName?: string;
  q?: string;
  includeArchived: boolean;
  page: number;
  pageSize: number;
};

export const projectService = {
  list(query: ProjectQuery): Promise<Paginated<ProjectDto>>;
  getById(id: string): Promise<ProjectDetailDto>;       // 不存在抛 AppError.notFound()
  create(input: CreateProjectInput): Promise<ProjectDto>;
  update(id: string, patch: Partial<CreateProjectInput>): Promise<ProjectDto>;
  /** 只写 status=ARCHIVED + archivedAt；不删除任何子实体 */
  archive(id: string): Promise<ProjectDto>;
};
```

### 3.2 Task

```ts
// src/server/services/task-service.ts
export type CreateTaskInput = {
  title: string;
  projectId?: string;
  parentTaskId?: string;
  description?: string;
  priority?: TaskPriority;
  assigneeLabel?: string;
  plannedStartAt?: Date;
  dueAt?: Date;
  /** 用户输入的本地日期；服务端用 localTimeToUtc(date+1, 0, tz) - 1ms 转成 dueAt */
  dueLocalDate?: string;
  estimateMinutes?: number;
  tags?: string[];
  sourceCaptureId?: string;
};

export type TaskQuery = {
  projectId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  view: "today" | "week" | "all";
  q?: string;
  includeArchived: boolean;
  page: number;
  pageSize: number;
  timeZone: string;    // 由 withOwner 注入的 owner.timezone
  weekStartsOn: number;
};

export const taskService = {
  list(query: TaskQuery): Promise<Paginated<TaskDto>>;
  getById(id: string, timeZone: string): Promise<TaskDetailDto>;
  create(input: CreateTaskInput, ctx: ServiceContext): Promise<TaskDto>;
  update(id: string, patch: Partial<CreateTaskInput>, ctx: ServiceContext): Promise<TaskDto>;
  /** 唯一的状态变更入口：校验迁移 → 写 completedAt → 审计 + ActivityEvent */
  transitionStatus(
    id: string,
    input: { status: TaskStatus; reason?: string },
    ctx: ServiceContext,
  ): Promise<TaskDto>;
  archive(id: string, ctx: ServiceContext): Promise<TaskDto>;
};

/** 所有写操作统一上下文，避免每个方法重复传参 */
export type ServiceContext = {
  ownerId: string;
  timeZone: string;
  ipHash?: string;
  actor?: "OWNER" | "SYSTEM" | "AI_PROPOSAL";
};
```

> `ServiceContext` 定义在 `src/server/services/context.ts`，Phase 1 所有 service 统一使用。

### 3.3 Milestone

```ts
// src/server/services/milestone-service.ts
export type CreateMilestoneInput = {
  projectId: string;
  name: string;
  description?: string;
  plannedAt?: Date;
  forecastAt?: Date;
  completedAt?: Date;
  status?: MilestoneStatus;
  acceptanceCriteria?: string;
};

export const milestoneService = {
  list(query: { projectId?: string; status?: MilestoneStatus; page: number; pageSize: number }):
    Promise<Paginated<MilestoneDto>>;
  getById(id: string, timeZone: string): Promise<MilestoneDto>;
  create(input: CreateMilestoneInput, ctx: ServiceContext): Promise<MilestoneDto>;
  /**
   * 三日期独立：patch 里出现哪个字段就只写哪个字段。
   * 禁止任何"把 forecastAt 同步到 plannedAt"的逻辑；变更写审计。
   */
  update(id: string, patch: Partial<CreateMilestoneInput>, ctx: ServiceContext): Promise<MilestoneDto>;
  /** 只写 completedAt + status=ACHIEVED，绝不碰 plannedAt/forecastAt */
  complete(id: string, input: { completedAt?: Date }, ctx: ServiceContext): Promise<MilestoneDto>;
};
```

### 3.4 RAID

```ts
// src/server/services/raid-service.ts
export type CreateRaidInput = {
  type: RaidType;
  title: string;
  projectId?: string;
  description?: string;
  severity?: Severity;
  /** 仅 type=RISK 允许；其它类型传入 → AppError.validation */
  likelihood?: Likelihood;
  ownerLabel?: string;
  identifiedAt?: Date;
  targetResolutionAt?: Date;
  mitigation?: string;
  relatedTaskId?: string;
  relatedMilestoneId?: string;
};

export const raidService = {
  list(query: RaidQuery): Promise<Paginated<RaidItemDto>>;
  getById(id: string, timeZone: string): Promise<RaidItemDto>;
  create(input: CreateRaidInput, ctx: ServiceContext): Promise<RaidItemDto>;
  update(id: string, patch: Partial<CreateRaidInput>, ctx: ServiceContext): Promise<RaidItemDto>;
  /** status=CLOSED + closedAt + closureNote，审计 before/after */
  close(id: string, input: { closureNote: string }, ctx: ServiceContext): Promise<RaidItemDto>;
};
```

### 3.5 WorkLog

```ts
// src/server/services/work-log-service.ts
export type CreateWorkLogInput = {
  content: string;               // 原文，编辑时保留 rawText 供追溯（见 §5.6）
  occurredAt?: Date;
  projectId?: string;
  category?: WorkLogCategory;
  outcome?: string;
  blocker?: string;
  nextAction?: string;
  durationMinutes?: number;
};

export const workLogService = {
  list(query: {
    projectId?: string;
    fromLocalDate?: string;      // YYYY-MM-DD，服务端转 UTC 区间
    toLocalDate?: string;
    category?: WorkLogCategory;
    q?: string;
    page: number;
    pageSize: number;
    timeZone: string;
  }): Promise<Paginated<WorkLogDto>>;
  getById(id: string, timeZone: string): Promise<WorkLogDto>;
  create(input: CreateWorkLogInput, ctx: ServiceContext): Promise<WorkLogDto>;
  update(id: string, patch: Partial<CreateWorkLogInput>, ctx: ServiceContext): Promise<WorkLogDto>;
};
```

### 3.6 Capture 与转换

```ts
// src/server/services/capture-service.ts
export type CreateCaptureInput = {
  clientCaptureId: string;      // 客户端 crypto.randomUUID()
  rawText: string;
  domain: CaptureDomain;
  occurredAt?: Date;
  projectId?: string;
  entryType?: string;
};

export const captureService = {
  /** 幂等：重复 clientCaptureId 返回原记录 + created=false，不新建 */
  create(input: CreateCaptureInput, ctx: ServiceContext):
    Promise<{ capture: QuickCaptureDto; created: boolean }>;
  list(query: CaptureQuery): Promise<Paginated<QuickCaptureDto>>;
  getById(id: string, timeZone: string): Promise<CaptureDetailDto>;
  update(id: string, patch: Partial<CreateCaptureInput & { status: CaptureStatus }>, ctx: ServiceContext):
    Promise<QuickCaptureDto>;
};

// src/server/services/conversion-service.ts
export type ConvertCaptureInput = {
  captureId: string;
  target: "WORKLOG" | "TASK" | "RAID";
  payload: CreateWorkLogInput | CreateTaskInput | CreateRaidInput;
  /** 客户端生成的 UUID；配合 status=CONFIRMED 防止双击重复转换 */
  idempotencyKey: string;
};

export const conversionService = {
  /**
   * 单事务：
   * 1) 锁式条件更新 `updateMany where id=? AND status IN (DRAFT,PENDING_TRIAGE)`
   *    count=0 → 409 CONFLICT（已转换）
   * 2) 创建目标实体并写 sourceCaptureId
   * 3) capture.status=CONFIRMED, confirmedAt=now()
   * 4) AuditEvent(action="CAPTURE_CONVERTED") + ActivityEvent
   * 任一步失败整体回滚，rawText 永不丢失。
   */
  convert(input: ConvertCaptureInput, ctx: ServiceContext):
    Promise<{ capture: QuickCaptureDto; entityType: string; entity: unknown }>;
};
```

### 3.7 Dashboard

```ts
// src/server/services/dashboard-service.ts
export type TodayDashboardDto = {
  localDate: string;               // YYYY-MM-DD（owner 时区）
  timeZone: string;
  todayTasks: TaskDto[];           // dueAt 落在今天 或 plannedStartAt <= 今天，非 DONE/CANCELLED
  overdueTasks: TaskDto[];         // isTaskOverdue === true，最多 10 条
  upcomingMilestones: MilestoneDto[]; // 未来 14 天内的 plannedAt/forecastAt，最多 10 条
  attentionRaid: RaidItemDto[];    // 高风险/逾期/无责任方，最多 10 条
  recentWorkLogs: WorkLogDto[];    // 最近 10 条
  counts: { todayTasks: number; overdueTasks: number; attentionRaid: number };
};

export const dashboardService = {
  getToday(ctx: ServiceContext): Promise<TodayDashboardDto>;
};
```

> **没有数据时各数组为空、`counts` 全 0，但页面文案必须是"暂无记录"**，不显示健康分/完成率/进度条（Phase 0 §T07 硬约束延续）。

---

## 4. 业务规则纯函数清单

全部放 `src/modules/{work,capture}/rules/`，**零 IO、零 Prisma、零 Next 依赖**，可被单测直接 import。

### 4.1 任务状态迁移 `task-status.ts`

```ts
export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  TODO:        ["IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"],
  IN_PROGRESS: ["TODO", "BLOCKED", "DONE", "CANCELLED"],
  BLOCKED:     ["IN_PROGRESS", "CANCELLED"],       // 阻塞未解除不能直接完成
  DONE:        ["TODO", "IN_PROGRESS"],            // 显式重开
  CANCELLED:   ["TODO"],                           // 显式恢复
};

/** 非法迁移返回 null；同状态迁移也返回 null（避免无意义审计） */
export function nextTaskStatus(
  current: TaskStatus,
  target: TaskStatus,
): { status: TaskStatus; clearsCompletedAt: boolean; setsCompletedAt: boolean } | null;
```

**`completedAt` 规则（定死）**：

- 进入 `DONE`：`completedAt = now()`（`setsCompletedAt: true`）
- 从 `DONE` 重开到 `TODO`/`IN_PROGRESS`：**清空** `completedAt = null`（`clearsCompletedAt: true`）
- 其它迁移：不动 `completedAt`

**理由**：schema 只有一个 `completedAt` 字段，没有完成历史表。若重开后保留旧值，"完成时间"会与当前状态矛盾，任何按 `completedAt` 的统计都会把一个未完成任务算作已完成。清空能保证字段语义单一；旧值通过 `AuditEvent.beforeJson` 保留，历史不丢。

| 当前 | 目标 | 结果 | completedAt |
|---|---|---|---|
| TODO | IN_PROGRESS | 允许 | 不变 |
| TODO | DONE | 允许 | 写入 now |
| IN_PROGRESS | DONE | 允许 | 写入 now |
| BLOCKED | DONE | **拒绝**（400） | — |
| BLOCKED | IN_PROGRESS | 允许 | 不变 |
| DONE | TODO | 允许（重开） | 清空 |
| DONE | IN_PROGRESS | 允许（重开） | 清空 |
| DONE | DONE | 拒绝（无变化） | 不变 |
| CANCELLED | TODO | 允许（恢复） | 不变 |
| TODO | TODO | 拒绝（无变化） | 不变 |

### 4.2 逾期判定 `task-overdue.ts`

```ts
export type TaskDueState = "OVERDUE" | "DUE_TODAY" | "UPCOMING" | "NO_DUE_DATE" | "CLOSED";

/**
 * dueAt 是 UTC 时刻，直接比较即可；timeZone 只用于"今天到期"的判定与展示分组。
 * 终态（DONE / CANCELLED）永远不报逾期。
 */
export function taskDueState(
  input: { status: TaskStatus; dueAt: Date | null },
  now: Date,
  timeZone: string,
): TaskDueState;

export function isTaskOverdue(
  input: { status: TaskStatus; dueAt: Date | null },
  now: Date,
): boolean;  // = taskDueState(...) === "OVERDUE"

/** 日期输入框的 YYYY-MM-DD → 当日 23:59:59.999（用户时区）对应的 UTC 时刻 */
export function endOfLocalDayUtc(localDate: string, timeZone: string): Date;
```

> `endOfLocalDayUtc` 实现为 `localTimeToUtc(addLocalDays(localDate, 1), 0, timeZone)` 再减 1ms，复用 Phase 0 `src/lib/dates`，**不新增日期库**。

| 场景 | status | dueAt（UTC） | now（UTC） | timeZone | 期望 |
|---|---|---|---|---|---|
| 刚好到期 | TODO | 2026-12-01T00:00:00Z | 2026-12-01T00:00:00Z | UTC | `DUE_TODAY`，不算逾期 |
| 过期 1ms | TODO | 2026-11-30T23:59:59.999Z | 2026-12-01T00:00:00Z | UTC | `OVERDUE` |
| 已完成但日期已过 | DONE | 2026-11-01T00:00:00Z | 2026-12-01T00:00:00Z | UTC | `CLOSED`（不报逾期） |
| 已取消但日期已过 | CANCELLED | 2026-11-01T00:00:00Z | 2026-12-01T00:00:00Z | UTC | `CLOSED` |
| 无截止日 | IN_PROGRESS | null | 任意 | UTC | `NO_DUE_DATE` |
| 上海时区当天 23:59 已过 1 分钟 | TODO | 2026-12-01T15:59:00Z | 2026-12-01T16:00:00Z | Asia/Shanghai | `OVERDUE`（当地 23:59 已过 → 次日 00:00；**反例**：若按地历日期比较会误判为"今天到期"） |
| 上海时区当天 12:00 已过 1 小时 | TODO | 2026-12-01T04:00:00Z | 2026-12-01T05:00:00Z | Asia/Shanghai | `OVERDUE`（当地 13:00） |
| 上海时区今天剩余时刻 | TODO | 2026-12-02T10:00:00Z | 2026-12-01T16:00:00Z | Asia/Shanghai | `DUE_TODAY`（当地 12-02 18:00，落在当地 12-02 当天） |
| DST 春季前跳日 | TODO | `endOfLocalDayUtc("2026-03-08", tz)` | 同日稍后 | America/New_York | `OVERDUE`，且当日区间跨度 23 小时 |

> 逾期判定的唯一标准是 **`dueAt < now`（UTC 时刻严格比较）+ 状态非终态**；`timeZone` 只用于 `DUE_TODAY` 的区间判定与 `dueLocalDate` 展示。上表倒数第 3 行是"不要用地历日期比较"的反例测试。

### 4.3 父子关系与防循环 `task-parent.ts`

```ts
export type ParentCheckResult =
  | { ok: true }
  | { ok: false; code: "SELF_PARENT" | "CYCLE" | "DEPTH_LIMIT" | "PARENT_ARCHIVED" };

/**
 * depthCap 默认 1：v0.1 只允许一层子任务。
 * 即使 depthCap 放宽，也用祖先遍历阻止任意深度的环。
 */
export function checkTaskParent(input: {
  taskId?: string;                  // 新建时省略
  parentId: string | null;
  tasksById: ReadonlyMap<string, { id: string; parentTaskId: string | null; archivedAt: Date | null }>;
  depthCap?: number;                // 默认 1
}): ParentCheckResult;
```

**v0.1 层级决策：只允许一层。** 理由：PRD §5.3.2 明确"不要求完整甘特图和复杂依赖网络"，只写"支持子任务"；一层即可覆盖"大任务拆几步"，同时让列表、循环检测、UI 都保持平坦。父任务本身若有 `parentTaskId`，再挂子任务 → `DEPTH_LIMIT`（400）。

| 场景 | taskId | parentId | 父的 parentTaskId | depthCap | 期望 |
|---|---|---|---|---|---|
| 新建顶级 | — | null | — | 1 | ok |
| 新建子任务 | — | P | null | 1 | ok |
| 自引用 | A | A | null | 1 | `SELF_PARENT` |
| 父本身是子任务 | B | P | X | 1 | `DEPTH_LIMIT` |
| 已归档父 | B | P(archivedAt≠null) | null | 1 | `PARENT_ARCHIVED` |
| 放宽深度后的三代环 | A | C | A→B→C | 3 | `CYCLE` |

### 4.4 RAID 风险评分 `raid-score.ts`

```ts
export const SEVERITY_WEIGHT = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 } as const;
export const LIKELIHOOD_WEIGHT = { LOW: 1, MEDIUM: 2, HIGH: 3 } as const;

export type RiskScore = {
  score: number;            // 1..12
  band: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  /** 供 UI 展示"评分依据"的可读字符串，如 "严重度 HIGH(3) × 可能性 MEDIUM(2) = 6" */
  basis: string;
};

/**
 * 只有 type=RISK 且 severity/likelihood 都给出时才有分数；
 * ASSUMPTION / ISSUE / DEPENDENCY 一律返回 null —— 不得套用概率评分。
 */
export function computeRiskScore(input: {
  type: RaidType;
  severity: Severity | null;
  likelihood: Likelihood | null;
}): RiskScore | null;
```

| type | severity | likelihood | score | band | 备注 |
|---|---|---|---|---|---|
| RISK | CRITICAL | HIGH | 12 | CRITICAL | 最高 |
| RISK | HIGH | MEDIUM | 6 | MEDIUM | basis 含 3×2 |
| RISK | MEDIUM | HIGH | 6 | MEDIUM | 与上一行同分，band 一致 |
| RISK | LOW | LOW | 1 | LOW | 最低 |
| RISK | HIGH | null | null | — | 缺可能性不评分 |
| ISSUE | CRITICAL | HIGH | null | — | **非 RISK 禁止评分** |
| ASSUMPTION | HIGH | MEDIUM | null | — | 同上 |
| DEPENDENCY | HIGH | HIGH | null | — | 同上 |

`band` 分档：`1–3 LOW`、`4–6 MEDIUM`、`8–9 HIGH`、`12 CRITICAL`（乘积值域只有 `{1,2,3,4,6,8,9,12}`，无 5/7/10/11）。

---

## 5. DTO 与时间字段约定

### 5.1 时间字段输出规则

| 类别 | 数据库 | DTO 字段 | 类型 | 示例 |
|---|---|---|---|---|
| 时间戳 | `DateTime` | 原名（如 `createdAt`、`dueAt`、`occurredAt`、`plannedAt`、`forecastAt`、`completedAt`） | ISO 8601 UTC 字符串，`Z` 结尾 | `2026-12-01T16:00:00.000Z` |
| 用户日期 | `String` `YYYY-MM-DD` | 原名（如 `localDate`） | `YYYY-MM-DD` | `2026-12-02` |
| 派生本地日期 | 无 | `dueLocalDate`、`occurredLocalDate`、`plannedLocalDate` | `YYYY-MM-DD` | 服务端用 `toLocalDate(instant, ctx.timeZone)` 计算 |

### 5.2 规则

1. **DTO 里不出现 `Date` 对象**——统一转成字符串，避免 JSON 序列化歧义
2. `toXxxDto(model, timeZone)` 第二个参数必填；派生的 `xxxLocalDate` 由服务端算，前端不再做时区换算
3. 前端展示时刻用 `formatInTimeZone(new Date(dto.dueAt), owner.timezone, {...})`；展示"某天"直接用 `xxxLocalDate`
4. 写入时若用户输入的是日期（`dueLocalDate`），服务端用 `endOfLocalDayUtc()` 转成 `dueAt`；**禁止**把 `YYYY-MM-DD` 直接 `new Date()`（会按 UTC 午夜解析，差 8 小时）
5. `WorkLog` 列表按 `fromLocalDate` / `toLocalDate` 筛选时，服务端用 `localDayRange()` 得到 UTC 半开区间，生成 `occurredAt >= startUtc AND occurredAt < endUtcExclusive`
6. `AuditEvent.beforeJson/afterJson` 只放白名单字段的快照，**不含** `passwordHash`、Token、完整 `rawText`
7. 所有 DTO 转换函数显式列举字段（白名单），禁止 `...model` 展开

### 5.3 DTO 形状示例

```ts
// src/modules/work/dto/task.ts
export type TaskDto = {
  id: string;
  projectId: string | null;
  parentTaskId: string | null;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeLabel: string | null;
  plannedStartAt: string | null;
  dueAt: string | null;
  dueLocalDate: string | null;     // 派生
  completedAt: string | null;
  estimateMinutes: number | null;
  actualMinutes: number | null;
  tags: string[];                  // tagsJson 经 parseJsonText 解析
  sourceCaptureId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** 纯函数计算结果，前端直接渲染，不重复实现规则 */
  dueState: TaskDueState;
};

export function toTaskDto(
  task: TaskRecord,
  timeZone: string,
  now: Date = new Date(),
): TaskDto;
```

---

## 6. 页面与组件清单

### 6.1 路由与页面

| 路由 | 设备 | 内容 | 数据来源 |
|---|---|---|---|
| `/dashboard` | 桌面 + 移动 | 今日任务、逾期任务、近期里程碑、需关注 RAID、最近日志；空态文案 | `dashboardService.getToday()` |
| `/capture` | 桌面 + 移动 | 全局快速记录：原文 textarea（自动聚焦）、五领域 Select、可选项目、发生时间 | `POST /api/captures` |
| `/inbox` | 桌面 | 收件箱表格：领域/状态/时间/原文摘要，筛选 + 批量整理入口 | `GET /api/captures` |
| `/inbox` | 移动 | 卡片摘要：原文前 60 字 + 领域徽章 + 时间 | 同上 |
| `/work/projects` | 桌面 | 项目表格（状态/阶段/客户/计划结束）+ 筛选 + 新建 | `GET /api/projects` |
| `/work/projects` | 移动 | 项目卡片（名称 + 状态徽章 + 风险提示） | 同上 |
| `/work/projects/[id]` | 桌面 + 移动 | 详情标签页：概览 / 任务 / 里程碑 / RAID / 工作日志 | `GET /api/projects/{id}` |
| `/work/tasks` | 桌面 | 任务表格 + 今天/本周/全部分段 + 筛选 + 逾期红色文字+图标 | `GET /api/tasks` |
| `/work/tasks` | 移动 | 卡片 + 分段 Tab | 同上 |
| `/work/milestones` | 桌面 + 移动 | 里程碑列表，并排显示计划/预测/实际三列 | `GET /api/milestones` |
| `/work/raid` | 桌面 | RAID 表格 + 类型/状态/严重度筛选 + 风险分数列 | `GET /api/raid` |
| `/work/work-logs` | 桌面 + 移动 | 日志列表 + 日期范围/项目筛选 | `GET /api/work-logs` |

### 6.2 新增组件

| 组件 | 文件 | 说明 |
|---|---|---|
| `DataTable` | `src/components/ui/DataTable.tsx` | **新增**。轻量展示型表格：`columns: {key, header, render, className?}[]` + `rows`，支持 `renderMobileCard?` 在 `<md` 下切卡片；含分页 footer（复用 `PageMeta`）、空态（复用 `EmptyState`）。**不引入 TanStack Table**——5 个列表都是简单排序/筛选，服务端已排好序，客户端不需要排序引擎 |
| `FilterBar` | `src/components/ui/FilterBar.tsx` | **新增**。一行 Select/Input 的筛选容器，负责把筛选值写进 URL searchParams（服务端分页依赖 URL） |
| `PageHeader` | `src/components/ui/PageHeader.tsx` | **新增**。统一标题 + 主要操作按钮 |
| `CaptureForm` | `src/components/capture/CaptureForm.tsx` | 快速记录表单 |
| `ConvertDialog` | `src/components/capture/ConvertDialog.tsx` | 转换确认：展示原文 + 目标类型 + 字段表单；成功后显示来源关联 |
| `TaskStatusBadge` | `src/components/work/TaskStatusBadge.tsx` | 复用 `StatusBadge`，映射 5 状态配色 + 文字 |
| `RaidTypeBadge` | `src/components/work/RaidTypeBadge.tsx` | 四类徽章，颜色 + 文字双编码 |
| `RiskScoreBadge` | `src/components/work/RiskScoreBadge.tsx` | 显示分数 + band + 悬浮/展开显示 `basis` |
| `OverdueMark` | `src/components/work/OverdueMark.tsx` | 逾期标记：红色文字 + "逾期"字样 + 图标，不只靠颜色 |

### 6.3 复用 Phase 0 控件（不重写）

`Button` / `Input` / `Select` / `Field` / `Card` / `EmptyState` / `StatusBadge` / `Spinner` 全部直接使用。`Select` 是原生 `<select>`，移动端体验已验证，不要再自绘下拉。

### 6.4 `nav-items.tsx` 的替换清单

当前 `NAV_ITEMS` 中 `href: null` 的项必须在对应页面完成后**逐个替换**（不要一次性全放开，否则会出现点了 404 的链接）：

| key | 当前 | Phase 1 替换为 | 在哪个任务 |
|---|---|---|---|
| `capture` | `null` | `/capture` | T21 |
| `work` | `null` | `/work/projects`（侧栏一级入口指向项目列表） | T13 |
| `dashboard` | `/dashboard` | 不变（内容改为真实数据） | T23 |
| `fitness` | `null` | **保持 `null`**（Phase 2） | — |
| `learning` | `null` | **保持 `null`**（Phase 2） | — |
| `review` | `null` | **保持 `null`**（Phase 2） | — |
| `settings` | `/settings` | 不变 | — |

同时更新侧栏底部说明文案与 `UNIMPLEMENTED_HINT`（当前是 "Phase 1 提供"，Phase 1 之后应改成 "Phase 2 提供"）。`MOBILE_TAB_ITEMS` 从 `NAV_ITEMS` 派生，自动生效。

**工作模块二级导航**：新增 `src/components/layout/work-nav.tsx`，定义项目/任务/里程碑/RAID/工作日志五个子链接，`/work/*` 页面共用；不放进主 `NAV_ITEMS`（避免移动端 Tab 溢出）。

---

## 7. 时间字段与 DTO 约定（前端展示）

见 §5。补充两点：

1. **设置页时区变更后的即时性**：所有页面都是 `dynamic = "force-dynamic"`，服务端每次都从 `OwnerAccount` 读最新时区，DTO 的 `xxxLocalDate` 会随之变化；客户端不需要额外刷新逻辑
2. **"今天/本周"视图**：服务端用 `localDayRange(today, tz)` / `localWeekRange(today, tz, owner.weekStartsOn)` 计算 UTC 区间，绝不在前端用 `getDay()`

---

## 8. 测试策略

### 8.1 单元测试（`pnpm test`，纯函数，零 IO）

| 文件 | 覆盖 |
|---|---|
| `tests/unit/task-status.test.ts` | §4.1 全部 10 条迁移向量；completedAt 写入/清空/不变 |
| `tests/unit/task-overdue.test.ts` | §4.2 全部 8 条向量，含 DST 与" UTC 时刻严格比较"反例 |
| `tests/unit/task-parent.test.ts` | §4.3 全部 6 条向量 |
| `tests/unit/raid-score.test.ts` | §4.4 全部 8 条向量，重点验证非 RISK 返回 null |
| `tests/unit/pagination.test.ts` | pageSize 上限 100、page 下限 1、`totalPages` 向上取整、空列表 |
| `tests/unit/dto.test.ts` | ISO 字符串格式、`xxxLocalDate` 按 owner 时区、tagsJson 非法值降级 |

### 8.2 集成测试（`pnpm test:integration`，临时库 + 真实 service）

复用 `tests/helpers/test-db.ts`（临时 SQLite + `prisma migrate deploy`），每个 suite 独立建库、结束清理。

| 文件 | 用例 |
|---|---|
| `tests/integration/project-service.test.ts` | 创建/列表筛选/更新/归档；归档后子任务/RAID/日志仍在且未改 `archivedAt`；重名 code 冲突 409；空结果分页 meta 正确 |
| `tests/integration/task-service.test.ts` | 创建顶级+一层子任务；非法父子（自引用/深度/归档父）被拒；状态迁移写 completedAt 与 audit；重开清空 completedAt 且 audit 保留旧值；逾期视图按 owner 时区返回正确集合 |
| `tests/integration/milestone-service.test.ts` | 更新 `forecastAt` 三次后 `plannedAt` 原值不变；`complete()` 只写 completedAt；三个日期各有独立值可同时存在；审计三条记录 |
| `tests/integration/raid-service.test.ts` | 四类均可创建；非 RISK 传 likelihood 被拒；close 写 closedAt + closureNote + audit；筛选组合正确 |
| `tests/integration/work-log-service.test.ts` | 按 `fromLocalDate/toLocalDate` 在上海时区返回正确集合（含跨午夜边界）；按项目筛选；原文保留 |
| `tests/integration/capture-service.test.ts` | 同一 clientCaptureId 提交两次只有一行且 `created=false`；五领域枚举校验；列表筛选 |
| `tests/integration/conversion-service.test.ts` | 三种目标各转一次，`sourceCaptureId` 正确；重复转换 409；模拟目标创建失败（如无效 projectId）后原 Capture 仍为 DRAFT；转换写 audit |
| `tests/integration/dashboard-service.test.ts` | 造混合数据后各分区数量正确；空库返回空数组 + 0 计数（不造评分） |

### 8.3 E2E（`pnpm test:e2e`，Playwright）

在 Phase 0 的 `auth.spec.ts` 基础上新增 `tests/e2e/phase1-work.spec.ts`，链路：

1. 登录 → 创建项目 → 项目列表出现
2. 项目详情 → 添加任务（设截止日）→ 添加子任务 → 任务更新为 IN_PROGRESS → DONE
3. 添加里程碑（计划/预测/实际三日期）→ 改预测 → 验证计划未变
4. 添加 RAID（RISK + 评分依据）→ 非 RISK 不显示评分 → 关闭
5. 添加工作日志 → 按日期筛选可见
6. 首页看到今日任务、逾期任务、近期里程碑、需关注 RAID、最近日志
7. 手机视口（390px）快速记一条工作记录 → 收件箱可见 → 手工转换为 WorkLog → 原文仍可见且带来源关联
8. 360/390/430px 下新页面无横向溢出

**失败必须留日志与复现步骤，不得降低断言。**

---

## 9. 任务列表（T12–T23，共 12 个）

> 每个任务结束时 `pnpm lint && pnpm typecheck && pnpm test` 必须绿；涉及集成/E2E 的任务额外跑对应命令。

### T12 — 领域公共层 + Project 服务/API 最小闭环

| 项 | 内容 |
|---|---|
| 目标 | **先让一个完整领域从 schema 走到 API 并被测试证明**，同时把后续 10 个任务共用的基础件一次建好 |
| 涉及文件 | `src/lib/pagination.ts`、`src/server/services/context.ts`、`src/modules/work/enums.ts`、`src/modules/work/schemas/common.ts`、`src/modules/work/schemas/project.ts`、`src/modules/work/dto/project.ts`、`src/server/repositories/project-repository.ts`、`src/server/services/project-service.ts`、`src/app/api/projects/route.ts`、`src/app/api/projects/[id]/route.ts`、`src/app/api/projects/[id]/archive/route.ts`、`src/server/audit/audit-service.ts`（扩展 `AUDIT_ACTIONS`）、`src/lib/api/client.ts`（扩展 GET/DELETE）、`src/lib/api/error-messages.ts`（补新文案）、`tests/unit/pagination.test.ts`、`tests/integration/project-service.test.ts` |
| 要点 | `paginationSchema` 用 `z.coerce` + `.strict()`；`ok(data,{meta})` 返回分页；`Project.phase` 允许自定义字符串（见 C2）；审计动作新增 `PROJECT_STATUS_CHANGED` / `PROJECT_ARCHIVED` |
| 验收标准 | ① `pnpm test` + `pnpm test:integration` 绿；② curl：create 201、list 带 `meta`、重名 code 409、`/archive` 后 tasks/raid/workLogs 计数不变；③ 未登录访问 `/api/projects` 401；④ `pageSize=101` 返回 400 |
| 依赖 | 无（Phase 1 起点） |
| 优先级 | P0 |

### T13 — Project 页面、DataTable 与导航接入

| 项 | 内容 |
|---|---|
| 目标 | 第一个可见页面，同时建立后续所有列表共用的表格/卡片组件 |
| 涉及文件 | `src/components/ui/DataTable.tsx`、`src/components/ui/FilterBar.tsx`、`src/components/ui/PageHeader.tsx`、`src/app/(app)/work/projects/page.tsx`、`src/app/(app)/work/projects/[id]/page.tsx`、`src/components/layout/nav-items.tsx`（`work` → `/work/projects`，`UNIMPLEMENTED_HINT` 改 Phase 2）、`src/components/layout/work-nav.tsx`、`src/modules/work/dto/project.ts`（补 detail） |
| 验收标准 | ① 项目列表可筛选/分页，空态显示"暂无项目"；② 详情页五个标签页可切换且各自有空态（此时任务等无数据）；③ 侧栏"工作"变成真实链接、点进去非 404；健身/学习/复盘仍是 `aria-disabled`；④ 360/390/430/1440 无横向溢出；⑤ `pnpm build` 绿 |
| 依赖 | T12 |
| 优先级 | P0 |

### T14 — Task 规则纯函数 + 服务 + API

| 项 | 内容 |
|---|---|
| 目标 | 状态机、逾期、父子关系三条规则先以纯函数落地并测试，再接服务与 API |
| 涉及文件 | `src/modules/work/rules/task-status.ts`、`task-overdue.ts`、`task-parent.ts`、`src/lib/dates/range.ts`（新增 `endOfLocalDayUtc`）、`src/modules/work/schemas/task.ts`、`src/modules/work/dto/task.ts`、`src/server/repositories/task-repository.ts`、`src/server/services/task-service.ts`、`src/app/api/tasks/route.ts`、`src/app/api/tasks/[id]/route.ts`、`src/app/api/tasks/[id]/status/route.ts`、`src/app/api/tasks/[id]/archive/route.ts`、`tests/unit/task-status.test.ts`、`tests/unit/task-overdue.test.ts`、`tests/unit/task-parent.test.ts`、`tests/integration/task-service.test.ts` |
| 验收标准 | ① §4.1/4.2/4.3 全部测试向量通过；② `POST /api/tasks/{id}/status` 非法迁移 400、合法迁移写 completedAt/清空且有 audit；③ `dueLocalDate` 写入后 `dueAt` 等于当地 23:59:59.999；④ `view=today/week` 按 owner 时区返回正确集合；⑤ 自引用/深度超限被拒 |
| 依赖 | T12 |
| 优先级 | P0 |

### T15 — Task 页面与表单

| 项 | 内容 |
|---|---|
| 目标 | 任务可管理，逾期可见 |
| 涉及文件 | `src/app/(app)/work/tasks/page.tsx`、`src/components/work/TaskForm.tsx`、`TaskRow.tsx`、`TaskStatusBadge.tsx`、`OverdueMark.tsx`、`src/components/work/task-view-tabs.tsx`、`src/modules/work/enums.ts`（中文标签） |
| 验收标准 | ① 今天/本周/全部三视图切换，URL 可分享；② 逾期项显示红色文字 + "逾期"字样（不只颜色）；③ 子任务在父行下方缩进展示；④ 更改状态后列表即时刷新且完成时间显示正确；⑤ 390px 下卡片化无溢出 |
| 依赖 | T13、T14 |
| 优先级 | P0 |

### T16 — Milestone 服务、三日期独立与 API

| 项 | 内容 |
|---|---|
| 目标 | 计划/预测/实际三日期互不覆盖，并有测试证明 |
| 涉及文件 | `src/modules/work/schemas/milestone.ts`、`src/modules/work/dto/milestone.ts`、`src/server/repositories/milestone-repository.ts`、`src/server/services/milestone-service.ts`、`src/app/api/milestones/route.ts`、`src/app/api/milestones/[id]/route.ts`、`src/app/api/milestones/[id]/complete/route.ts`、`tests/integration/milestone-service.test.ts` |
| 验收标准 | ① 连续三次改 `forecastAt` 后 `plannedAt` 与首次写入完全一致；② `complete()` 只写 `completedAt` 与 status；③ 三日期可同时非空；④ 每次日期变化都有对应 audit；⑤ 归属已归档项目时创建被拒（409） |
| 依赖 | T12 |
| 优先级 | P0 |

### T17 — RAID 服务、风险评分与 API

| 项 | 内容 |
|---|---|
| 目标 | 四类 RAID 可用，评分只作用于 RISK 且展示依据 |
| 涉及文件 | `src/modules/work/rules/raid-score.ts`、`src/modules/work/schemas/raid.ts`、`src/modules/work/dto/raid.ts`、`src/server/repositories/raid-repository.ts`、`src/server/services/raid-service.ts`、`src/app/api/raid/route.ts`、`src/app/api/raid/[id]/route.ts`、`src/app/api/raid/[id]/close/route.ts`、`tests/unit/raid-score.test.ts`、`tests/integration/raid-service.test.ts` |
| 验收标准 | ① §4.4 八条向量通过；② 非 RISK 传 likelihood → 400；③ `close` 必须带 closureNote，写 closedAt + audit；④ DTO 的 `risk.basis` 非空（RISK）；⑤ 四类型筛选正确 |
| 依赖 | T12 |
| 优先级 | P0 |

### T18 — WorkLog 服务与按日期查询

| 项 | 内容 |
|---|---|
| 目标 | 日志可记录、编辑、按用户时区日期范围与项目筛选 |
| 涉及文件 | `src/modules/work/schemas/work-log.ts`、`src/modules/work/dto/work-log.ts`、`src/server/repositories/work-log-repository.ts`、`src/server/services/work-log-service.ts`、`src/app/api/work-logs/route.ts`、`src/app/api/work-logs/[id]/route.ts`、`tests/integration/work-log-service.test.ts` |
| 验收标准 | ① 上海时区 `fromLocalDate=2026-12-01&toLocalDate=2026-12-01` 只返回当地 12-01 的记录（UTC 11-30T16:00 起算）；② 编辑后原文仍可从 `audit`/原记录追溯；③ 项目筛选与 q 搜索组合正确；④ 分页上限生效 |
| 依赖 | T12 |
| 优先级 | P0 |

### T19 — 工作管理 UI 整合（里程碑 / RAID / 日志 + 项目详情接真实数据）

| 项 | 内容 |
|---|---|
| 目标 | 三个剩余工作页面可用，项目详情标签页显示真实数据 |
| 涉及文件 | `src/app/(app)/work/milestones/page.tsx`、`src/app/(app)/work/raid/page.tsx`、`src/app/(app)/work/work-logs/page.tsx`、`src/components/work/MilestoneForm.tsx`、`RaidForm.tsx`、`WorkLogForm.tsx`、`RaidTypeBadge.tsx`、`RiskScoreBadge.tsx`、`src/app/(app)/work/projects/[id]/page.tsx`（接真实数据） |
| 验收标准 | ① 里程碑列表同时显示计划/预测/实际三列；② RAID 表格显示类型/评分依据/责任方/目标日，可筛选可关闭；③ 日志可按日期与项目筛选；④ 项目详情五个标签页都显示真实数据或明确空态；⑤ 360/390/430 无横向溢出 |
| 依赖 | T13、T16、T17、T18 |
| 优先级 | P0 |

### T20 — QuickCapture 服务与幂等 API

| 项 | 内容 |
|---|---|
| 目标 | 原文先存下来，重复提交不产生重复数据 |
| 涉及文件 | `src/modules/capture/schemas.ts`、`src/modules/capture/dto.ts`、`src/modules/capture/rules/idempotency.ts`、`src/server/repositories/capture-repository.ts`、`src/server/services/capture-service.ts`、`src/app/api/captures/route.ts`、`src/app/api/captures/[id]/route.ts`、`tests/integration/capture-service.test.ts` |
| 验收标准 | ① 同一 `clientCaptureId` 连发两次，DB 只有一行，第二次返回 200 + `created:false`；② 五领域枚举与 5000 字上限生效；③ 并发提交（Promise.all 两次）仍只有一行（唯一索引兜底，P2002 转查既有）；④ 列表按领域/状态筛选正确；⑤ `rawText` 原样保存，未被任何转换逻辑改写 |
| 依赖 | T12 |
| 优先级 | P0 |

### T21 — 快速记录页面、收件箱与导航开放

| 项 | 内容 |
|---|---|
| 目标 | 手机上能低摩擦记录，桌面能查看收件箱 |
| 涉及文件 | `src/app/(app)/capture/page.tsx`、`src/app/(app)/inbox/page.tsx`、`src/components/capture/CaptureForm.tsx`、`src/components/layout/nav-items.tsx`（`capture` → `/capture`） |
| 验收标准 | ① 打开 `/capture` 输入框自动聚焦；② 390px 下单屏可见"原文 + 领域 + 保存"，10–20 秒可完成一次记录；③ 保存后显示"已保存"而非"待同步"（Phase 3 才有离线状态）；④ 收件箱桌面表格 / 移动卡片两种呈现；⑤ 侧栏"快速记录"变为真实链接，健身/学习/复盘仍禁用 |
| 依赖 | T13、T20 |
| 优先级 | P0 |

### T22 — Capture 转换确认流

| 项 | 内容 |
|---|---|
| 目标 | 手工转换可用，失败不丢原文，来源可追溯 |
| 涉及文件 | `src/server/services/conversion-service.ts`、`src/app/api/captures/[id]/convert/route.ts`、`src/components/capture/ConvertDialog.tsx`、`src/components/capture/conversion-forms.tsx`、`tests/integration/conversion-service.test.ts` |
| 验收标准 | ① 三种目标各转成功一次，目标实体 `sourceCaptureId` 指向原 Capture；② 第二次转换返回 409；③ 故意传无效 projectId 使事务失败后，Capture 仍为 DRAFT 且 `rawText` 未变；④ 转换写 `CAPTURE_CONVERTED` audit；⑤ 用户可拒绝/关闭对话框，不做任何写入 |
| 依赖 | T20 |
| 优先级 | P0 |

### T23 — 今日总览接真实数据 + 整体验收

| 项 | 内容 |
|---|---|
| 目标 | 首页展示真实工作数据；跑通 PRD §11 的 Phase 1 链路 |
| 涉及文件 | `src/server/services/dashboard-service.ts`、`src/app/api/dashboard/today/route.ts`、`src/app/(app)/dashboard/page.tsx`、`tests/integration/dashboard-service.test.ts`、`tests/e2e/phase1-work.spec.ts`、`CHANGELOG.md`、`docs/architecture/phase1-acceptance-report.md` |
| 验收标准 | ① 造混合数据后首页五个分区数量与 DB 一致；② 空库时显示"暂无记录"，无任何评分/进度条；③ `pnpm verify` 全绿；④ `pnpm test:e2e` 全绿（§8.3 八条链路）；⑤ 验收报告逐条对应 04 号 B/C 两节，状态只能是 PASS/FAIL/NOT RUN；⑥ 360/390/430px 首页无溢出 |
| 依赖 | T13、T15、T19、T21、T22 |
| 优先级 | P0 |

### 9.1 任务依赖图

```mermaid
graph TD
    T12[T12 公共层 + Project 闭环]
    T13[T13 Project 页面 + DataTable + 导航]
    T14[T14 Task 规则/服务/API]
    T15[T15 Task 页面]
    T16[T16 Milestone 三日期]
    T17[T17 RAID + 风险评分]
    T18[T18 WorkLog 日期查询]
    T19[T19 工作 UI 整合]
    T20[T20 Capture 幂等]
    T21[T21 快速记录 + 收件箱]
    T22[T22 转换确认流]
    T23[T23 今日总览 + 验收]

    T12 --> T13
    T12 --> T14
    T13 --> T15
    T14 --> T15
    T12 --> T16
    T12 --> T17
    T12 --> T18
    T13 --> T19
    T16 --> T19
    T17 --> T19
    T18 --> T19
    T12 --> T20
    T13 --> T21
    T20 --> T21
    T20 --> T22
    T13 --> T23
    T15 --> T23
    T19 --> T23
    T21 --> T23
    T22 --> T23
```

**关键路径**：T12 → T13 → T15 → T23（或 T12 → T13 → T19 → T23）。T16/T17/T18/T20 可在 T13 完成后**并行**推进。

---

## 10. 审计动作扩展清单（T12 一次做完）

现有 `AUDIT_ACTIONS` 只有 5 个认证动作，Phase 1 需追加（全部是字符串，不改 schema）：

```ts
export const AUDIT_ACTIONS = [
  // Phase 0 已有
  "OWNER_CREATED", "LOGIN_SUCCEEDED", "LOGIN_FAILED", "PASSWORD_CHANGED", "LOGOUT",
  // Phase 1 新增
  "PROJECT_STATUS_CHANGED", "PROJECT_ARCHIVED",
  "TASK_STATUS_CHANGED", "TASK_ARCHIVED",
  "MILESTONE_DATE_CHANGED", "MILESTONE_COMPLETED",
  "RAID_STATUS_CHANGED", "RAID_CLOSED",
  "CAPTURE_CONVERTED",
] as const;
```

写入约定：

| 事件 | entityType | beforeJson / afterJson |
|---|---|---|
| `PROJECT_STATUS_CHANGED` | `Project` | `{status}` 前后 |
| `PROJECT_ARCHIVED` | `Project` | `{archivedAt}` |
| `TASK_STATUS_CHANGED` | `Task` | `{status, completedAt}` 前后（重开时 before 保留旧 completedAt） |
| `MILESTONE_DATE_CHANGED` | `Milestone` | 只放实际变化的日期字段 |
| `RAID_STATUS_CHANGED` / `RAID_CLOSED` | `RaidItem` | `{status, closedAt, closureNote?}`（closureNote 属业务文本，允许；不放 rawText 全文） |
| `CAPTURE_CONVERTED` | `QuickCapture` | `{target, entityId}`；**不放 rawText 全文** |

`ActivityEvent` 在创建/状态变更/转换时写入，`summary` 截断到 200 字，`entityType/entityId` 指向业务实体。Phase 1 不实现时间线 UI，但数据从第一天开始积累。

---

## 11. 复杂度与性能约束

- 所有列表 `take <= 100`；`count` 与 `findMany` 用 `prisma.$transaction([...])` 保证同一次快照
- 项目详情的 5 个子列表各 `take: 5`，不做深层 include
- 今日总览最多 5 个查询（可并行 `Promise.all`），不返回全部历史数据
- `q` 搜索字段：`Project.name/code/clientName`、`Task.title/description`、`RaidItem.title/description`、`WorkLog.content`、`QuickCapture.rawText`；SQLite `contains` 大小写敏感，中文搜索无碍，英文搜索需 `mode: "insensitive"`（Prisma SQLite 不支持该 mode，故**不区分大小写的英文搜索作为已知限制**，见 §12 C6）
- 不使用 `select *`：Repository 显式列举字段；DTO 再次白名单

---

## 12. 风险、冲突与待拍板事项

### 12.1 与 PRD/架构的冲突（都已给出不阻塞的解法）

| # | 冲突 | 影响 | 默认解法 |
|---|---|---|---|
| C1 | PRD 5.3.4 要求"风险评分由严重程度×可能性计算，**但允许用户调整**"；schema 的 `RaidItem` 只有 `severity`/`likelihood`，**没有 `riskScoreOverride` 列** | 不能直接改分数 | **不改 schema**：用户通过修改 severity/likelihood 来调整评分（UI 明示"调整依据即调整评分"），DTO 的 `basis` 展示公式。若用户坚持输入任意分数，最小改动是新增 `riskScoreOverride Int?` 一列 + 一个 additive migration（service/DTO/测试改 4 处），需拍板后再做 |
| C2 | PRD 5.3.1 要求"允许用户**自定义阶段名称**，默认阶段必须可用"；若用 `z.enum` 白名单会拒绝自定义 | 项目阶段无法自定义 | `phase` 用 `z.string().min(1).max(50)`，默认阶段作为 `DEFAULT_PROJECT_PHASES` 常量喂给 `<datalist>`，`status` 仍用 `z.enum` |
| C3 | 04 号 C 节要求"逾期判定按用户时区"；但 `Task.dueAt` 是 UTC 时刻，时刻比较本身与时区无关 | 理解偏差会导致错误实现 | 时区只作用于两处：① 用户输入**日期**时用 `endOfLocalDayUtc(d, tz)` 转成时刻；② "今天到期"用 `localDayRange(today, tz)` 判定。`isTaskOverdue` 只做 UTC 时刻比较，纯函数签名保留 `timeZone` 供 `taskDueState` 使用 |
| C4 | `WorkLog` 没有 `archivedAt` 列，PRD 原则要求"优先软删除" | 无法软删除日志 | **Phase 1 不提供 DELETE 端点**（只 create/update/list）；物理删除留到 Phase 3 配合备份/确认短语一起做 |
| C5 | `QuickCapture` 的 `suggestionJson` 字段存在，但 Phase 1 无 AI | 字段空置 | 不写、不展示；Phase 4 才用。转换走 `conversionService` 的**手工 payload**，与 AI 建议无关 |
| C6 | Prisma SQLite 不支持 `mode: "insensitive"` | 英文搜索大小写敏感 | 作为已知限制写进 README 与验收报告；中文搜索不受影响 |
| C7 | 02 号文档 §6 的 `POST /api/captures/{id}/suggest` 与 `/confirm` 草案 | 那是 AI 建议流（Phase 4） | Phase 1 只实现 `/convert`（手工确认转换），路径不与 Phase 4 冲突 |
| C8 | `src/lib/api/client.ts` 只有 `postJson` / `patchJson` | GET/DELETE 无法调用 | T12 扩展 `getJson<T>()` / `deleteJson()`；错误文案表同步扩展（用现有 ErrorCode，不新增码） |
| C9 | PRD 5.3.2 提到"前置任务引用作为 P1" | schema 无 `predecessorTaskId` | Phase 1 实现 `parentTaskId`（子任务）即可；前置依赖明确不做，不建字段 |

> **C1 决议补记（T23 收尾，2026-12-02）**：上表"默认解法"是**不改 schema**，但 C1 最终**经拍板改走
> 了第二条路**——T12 加了 `riskScoreOverride Int?`（1 个 additive migration，表数仍 19），
> RAID 表单与 `RaidRow` 都提供 1–12 的人工评分入口；有覆盖时以它作为最终分，`basis` 写「人工调整」
> 并保留 `formulaScore` 对照。因此 §12.2 第 1 条（"是否允许直接输入任意分数"）**已关闭为"允许"**；
> §0.3 的补记与 `phase1-acceptance-report.md` §4 记录的是同一件事。

### 12.2 需要拍板的事项（都有默认建议，不阻塞开工）

| # | 事项 | 默认建议 | 若改动的影响 |
|---|---|---|---|
| 1 | RAID 评分是否允许直接输入任意分数 | **不允许**，通过 severity/likelihood 调整（见 C1） | 允许则需加一列 + 一次 migration，约 +0.5 天 |
| 2 | 子任务层级 | **只允许一层** | 允许多层则需递归 UI 与更完整的环检测（纯函数已预留），约 +1 天 |
| 3 | 重开任务时 `completedAt` | **清空**，旧值留在 AuditEvent | 保留则需新增 `lastCompletedAt` 列（schema 变更） |
| 4 | WorkLog 删除 | **Phase 1 不提供** | 需要则做硬删除 + 二次确认短语（建议与 Phase 3 备份一起） |
| 5 | 是否引入 TanStack Table | **不引入**，自建 `DataTable` 展示组件 | 引入会带来 ~40KB bundle 与新的类型系统，当前 5 个列表不需要 |
| 6 | `clientCaptureId` 生成方 | **客户端 `crypto.randomUUID()`** | 若改服务端生成则无法做离线幂等（Phase 3 需要） |
| 7 | 项目归档后是否允许恢复 | **Phase 1 不提供恢复**，只能新建 | 需要则加 `POST /api/projects/{id}/unarchive`，成本很低 |

---

## 13. Phase 1 完成判定

对照 04 号文档 **B 节（快速记录）+ C 节（工作交付管理）**逐项标记 PASS/FAIL/NOT RUN，并附证据（截图 / 测试输出 / curl 记录）。

硬性前置：`pnpm verify` 与 `pnpm test:e2e` 全部实际执行且通过。任何未执行项必须写 NOT RUN，**不得写 PASS**。

阶段报告格式沿用 03 号文档 §10：状态、完成内容、修改文件、数据库变化（本阶段应为"无 schema 变化"）、测试执行、手工验证、安全检查、已知问题、下一阶段建议。

# Personal OS v0.1 — Phase 2 施工图（健身 / 学习 / 时间线 / 复盘）

> 版本 v1.0｜编写时间 2026-12-03 09:30 (UTC+8)｜对应 PRD §5.4–5.7
> 上游文档：`docs/product/01_Personal_OS_v0.1_PRD.md`、`docs/product/04_Personal_OS_v0.1_Acceptance_Checklist.md` D 节
> 前置阶段：Phase 0（工程底座）、Phase 1（工作闭环，T12–T24 已交付并推送）

---

## 0. 开工前的事实核对

### 0.1 数据表已全部就绪，Phase 2 **不需要任何 migration**

`prisma/schema.prisma` 在 T02 一次性建好了 19 张表，Phase 2 需要的 8 张表**全部已存在**：

| 领域 | 表 | 关键字段 |
|---|---|---|
| 健身 | `workout_session` | `workoutType` / `occurredAt` / `durationMinutes` / `perceivedEffort`(1–10) / `notes` |
| 健身 | `exercise` | `name`（唯一）/ `category` / `isCustom` |
| 健身 | `exercise_set` | `sessionId`(Cascade) / `exerciseId`(Restrict) / `exerciseNameSnapshot` / `setOrder` / `weight`+`weightUnit` / `reps` / `durationSeconds` / `distance`+`distanceUnit` |
| 健身 | `body_metric` | `metricType` / `value` / `unit` / `measuredAt` / `method` |
| 学习 | `learning_goal` | `title` / `subject` / `status` / `startAt` / `targetAt` |
| 学习 | `study_session` | `goalId`(SetNull) / `occurredAt` / `durationMinutes`(必填) / `content` |
| 复盘 | `daily_review` | `localDate`(唯一) / `timezone` / 四个文本字段 / `aiDraft` / `finalText` |
| 复盘 | `weekly_review` | `weekStartLocalDate`(唯一) / `timezone` / `factsJson` / `aiDraft` / `finalText` |

**因此 Phase 2 的边界与 Phase 1 完全一致：只写 `modules/` + 仓储 + 服务 + 路由 + 组件 + 页面，不碰 `prisma/schema.prisma`、不加 migration。**
若实施中发现字段确实不够（例如复盘需要新列），必须停下来按 C-决策流程拍板，不得自行加列。

### 0.2 可直接复用的 Phase 1 资产

| 资产 | 位置 | 复用方式 |
|---|---|---|
| 服务上下文 | `src/server/services/context.ts` | 每个 service 方法收可选 `ctx`（时区 / 可注入 prisma / 时钟 / 审计） |
| 分页与查询 | `src/lib/pagination.ts` | `paginationFields`（pageSize ≤ 100）、`pageOffset` |
| 日期与时区 | `src/lib/dates/`、`src/modules/work/rules/task-overdue.ts` | `localDayRange` / `toLocalDate` / `endOfLocalDayUtc` / `addLocalDays` |
| 响应包络 | `src/lib/api/response.ts`、`handler.ts` | `ok/fail`、`withOwner`、`readJsonBody` |
| UI 基础件 | `src/components/ui/` | `DataTable`（桌面表格 / 移动卡片）、`FilterBar`、`EmptyState`、`StatusBadge`、`Button`(含 `danger`)、`Field`、`PageHeader` |
| API 客户端 | `src/lib/api/client.ts` | `getJson/patchJson/postJson/deleteJson`、`fieldErrors` |
| 导航 | `src/components/layout/nav-items.tsx` | 把 `fitness` / `learning` / `review` 的 `href` 从 `null` 改为真实路径 |

### 0.3 沿用 Phase 1 的硬约定（不重复讨论）

1. **后端 zod 是校验唯一事实源**；前端只展示服务端 `fieldErrors`，不自己编校验文案。
2. **时区只认 owner**：所有 `xxxLocalDate` 由服务端按 `owner.timezone` 计算，前端不读浏览器时区。
3. **审计与业务同事务**：需要可追溯的关键变更，在 `$transaction` 内直接写 `tx.auditEvent`（`auditService.record()` 用全局单例，进不了事务）。
4. **移动端 360/390/430px 无横向溢出**，可点元素 ≥44px；`DataTable` 自动切卡片。
5. **流水类数据不逐条写审计**（与 WorkLog 一致），只给"状态迁移 / 复盘保存"这类关键动作写审计。

---

## 1. 范围与非目标

### 1.1 范围内（Phase 2）

| PRD | 能力 | 交付 |
|---|---|---|
| 5.4.1 | 训练记录：力量 / 有氧 / 骑行 / 自定义，会话 + 动作组，动作库，复制历史训练 | `/fitness` |
| 5.4.2 | 身体指标：体重 / 体脂 / 腰围 / 胸围 / 自定义，按日期趋势 | `/fitness/metrics` |
| 5.5 | 学习目标 + 学习记录 + 多目标 + 累计时长 | `/learning` |
| 5.6 | 日历与时间线：按日期聚合任务 / 里程碑 / 工作日志 / 训练 / 学习 / 快速记录 | `/timeline` |
| 5.7 | 日复盘、周复盘；**事实统计与用户评价分离** | `/review/daily`、`/review/weekly` |

### 1.2 非目标（明确不做）

| 不做 | 原因 |
|---|---|
| AI 生成复盘草稿 / 学习建议 | Phase 4；本阶段 `aiDraft` 字段保持 `null`，不读不写 |
| 第三方日历双向同步 | PRD 5.6 明确 v0.1 不做 |
| 训练计划模板、动作库预置数据、1RM 计算、医疗建议 | PRD 5.4 只要求"记录执行与趋势，不提供处方" |
| IELTS 词汇/语法训练引擎、外部学习 App 集成 | PRD 5.5 明确排除 |
| 身体指标图表库（引入 recharts 等） | 用原生 SVG 折线即可满足"时间趋势"，避免为一张图加依赖 |
| 首页（`/dashboard`）扩展健身/学习分区 | 会破坏 Phase 1 的"五分区 + 无评分/健康度"承诺与既有 E2E；如需扩展单开任务（见 §9 D5） |
| WorkLog / Capture 的删除（已归档能力） | 不属于 Phase 2 范围 |

---

## 2. 领域模型与 DTO 约定

### 2.1 枚举（新增，放在各模块 `schemas.ts` 或 `enums.ts`）

```ts
// 健身
WORKOUT_TYPES = ["STRENGTH", "CARDIO", "CYCLING", "CUSTOM"]
WORKOUT_TYPE_LABELS = { STRENGTH: "力量", CARDIO: "有氧", CYCLING: "骑行", CUSTOM: "自定义" }
PERCEIVED_EFFORT_RANGE = [1, 10]           // 主观强度
WEIGHT_UNITS = ["kg", "lb"]
DISTANCE_UNITS = ["km", "mi", "m"]
BODY_METRIC_TYPES = ["WEIGHT", "BODY_FAT", "WAIST", "CHEST", "CUSTOM"]

// 学习
LEARNING_GOAL_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "PAUSED", "DONE", "ARCHIVED"]
// 允许的迁移：NOT_STARTED→IN_PROGRESS/PAUSED/ARCHIVED；IN_PROGRESS→PAUSED/DONE/ARCHIVED；
//            PAUSED→IN_PROGRESS/ARCHIVED；DONE→ARCHIVED；ARCHIVED 为终态
```

### 2.2 时间字段约定（沿用 Phase 1 §5.2）

| 场景 | 存储 | DTO |
|---|---|---|
| 训练 / 学习 / 指标的"发生在哪天" | `occurredAt` / `measuredAt`（UTC 时刻） | 额外给 `occurredLocalDate` / `measuredLocalDate`（`YYYY-MM-DD`，owner 时区） |
| 用户输入的日期 | 只收 `YYYY-MM-DD` | 服务端用 `endOfLocalDayUtc(localDate, tz)` 转成当日 23:59:59.999 的 UTC 时刻落库 |
| 复盘的日期键 | 字符串 `localDate` / `weekStartLocalDate` | 原样返回（它本身就是 owner 时区的日期） |

**禁止**前端自己把 `YYYY-MM-DD` 转成 `new Date(...)` 再提交——那会用浏览器时区，跨时区会偏一天。

### 2.3 单位默认值

`exercise_set.weightUnit` / `distanceUnit` 是逐条字段，schema 无"用户偏好单位"列。
**决策 D2**：应用层常量 `DEFAULT_WEIGHT_UNIT = "kg"`、`DEFAULT_DISTANCE_UNIT = "km"`；表单默认选中该值，用户可逐条切换。不新增配置列（见 §9 D2）。

---

## 3. 服务与 API 设计

### 3.1 健身（T25）

**模块**：`src/modules/fitness/{schemas.ts, dto.ts, rules/workout.ts}`

**schemas 要点**
- `createWorkoutSessionSchema`：`{ workoutType, occurredLocalDate, durationMinutes?(1..1440), perceivedEffort?(1..10), notes?(≤1000), sets: ExerciseSetInput[] }`
- `ExerciseSetInput`：`{ exerciseId?(uuid) | exerciseName?(1..80), setOrder(1..100), weight?(≥0), weightUnit?, reps?(1..1000), durationSeconds?(0..86400), distance?(≥0), distanceUnit?, notes?(≤500) }`
  - **二选一**：给了 `exerciseId` 用库里动作；只给 `exerciseName` 则按名称 upsert 动作库（`isCustom=true`）
  - `exerciseNameSnapshot` 由服务端写（取动作库名称或输入名），客户端不可传
- `createBodyMetricSchema`：`{ metricType, value, unit(1..10), measuredLocalDate, method?(≤100), notes?(≤500) }`
- 全部 `.strict()`；列表查询复用 `paginationFields`

**服务**
- `workoutService.create(input, ctx)`：单事务写 `session` + N 条 `exercise_set`；每组 `setOrder` 去重校验；`exerciseName` 自动 upsert 动作库
- `workoutService.list(query, ctx)`：`workoutType` / 日期区间 / 分页；返回 `setsCount` 与 `totalVolume`（重量×次数之和，仅力量）
- `workoutService.getById(id, tz, ctx)`：含 sets（按 `setOrder`）
- `workoutService.update(id, patch, ctx)`：允许改头部字段；**sets 整体替换**（删旧插新，同事务），避免逐组 diff 的复杂度
- `workoutService.remove(id, ctx)`：硬删除；`exercise_set` 由 schema `onDelete: Cascade` 级联
- `workoutService.duplicate(id, occurredLocalDate, ctx)`：复制历史训练到指定日期，`exerciseNameSnapshot` 原样带过来（动作库改名不影响历史）
- `exerciseService.list(query)` / `create({name, category})`：动作库，名称唯一冲突 → 409
- `bodyMetricService.create/list/remove`：按 `metricType` + 日期区间筛选；`trend(metricType, ctx)` 返回按时间升序的 `[{ localDate, value }]`（给 SVG 折线用）

**API**
| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` / `POST` | `/api/fitness/sessions` | 列表（筛选 + 分页）/ 新建 |
| `GET` / `PATCH` / `DELETE` | `/api/fitness/sessions/[id]` | 详情 / 改头部+替换组 / 删除 |
| `POST` | `/api/fitness/sessions/[id]/duplicate` | 复制到指定日期 |
| `GET` / `POST` | `/api/fitness/exercises` | 动作库列表 / 新建 |
| `GET` / `POST` | `/api/fitness/metrics` | 指标列表 / 新建 |
| `DELETE` | `/api/fitness/metrics/[id]` | 删除指标 |
| `GET` | `/api/fitness/metrics/trend` | `?metricType=WEIGHT` → 趋势点 |

### 3.2 学习（T27）

**模块**：`src/modules/learning/{schemas.ts, dto.ts, rules/goal-status.ts}`

- `goal-status.ts` 纯函数：`canTransition(from, to)`、`assertTransition`，非法迁移抛 400（与 Phase 1 的 `task-status` 同一写法）
- `learningGoalService`：`create` / `list`（status / subject / q）/ `getById` / `update`（不改 status）/ `changeStatus`（唯一状态入口，写审计 `LEARNING_GOAL_STATUS_CHANGED`）/ `archive`
- **累计统计**：`getById` 与 `list` 返回 `studyCount`、`totalMinutes`（`study_session` 聚合，`durationMinutes` 求和）
- `studySessionService`：`create`（`goalId` 可空，`durationMinutes` 必填 1..1440，`content` 必填）/ `list`（`goalId` / 日期区间 / 分页）/ `update` / `remove`（硬删除）

**API**：`/api/learning/goals`（GET/POST）、`/api/learning/goals/[id]`（GET/PATCH）、`/api/learning/goals/[id]/status`（POST）、`/api/learning/goals/[id]/archive`（POST）、`/api/learning/sessions`（GET/POST）、`/api/learning/sessions/[id]`（PATCH/DELETE）

### 3.3 时间线（T29）

**模块**：`src/modules/timeline/{schemas.ts, dto.ts}`

**决策 D1：实时聚合 6 张源表，不依赖 `ActivityEvent`。** 理由见 §9 D1。

- `timelineService.list({ fromLocalDate, toLocalDate, types?, page?, pageSize? }, ctx)`
- 源与时间字段：

| type | 表 | 时间字段 | 标题 | 副标题 |
|---|---|---|---|---|
| `TASK` | `task` | `dueAt`（无则 `createdAt`） | 任务标题 | 状态 |
| `MILESTONE` | `milestone` | `plannedAt` | 里程碑名 | 项目名 |
| `WORK_LOG` | `work_log` | `occurredAt` | 内容摘要（60 字） | 项目名 |
| `WORKOUT` | `workout_session` | `occurredAt` | 训练类型 | 时长 / 组数 |
| `STUDY` | `study_session` | `occurredAt` | 学习内容摘要 | 目标名 / 时长 |
| `CAPTURE` | `quick_capture` | `occurredAt` | 原文摘要 | 领域 |

- 查询：每类按区间取（`take` 上限 200），在服务层归并、按 `occurredAt desc, id asc` 排序，再按 `localDate` 分组；**分页以"天"为单位**（`page` = 第几页天，`pageSize` = 每页天数，默认 14）
- 空区间返回 `[]`，不返回假数据
- 时区：区间按 owner 时区切日（`localDayRange`），返回 `localDate` 分组键

**API**：`GET /api/timeline?fromLocalDate=&toLocalDate=&types=TASK,WORKOUT`

### 3.4 复盘（T31）

**模块**：`src/modules/review/{schemas.ts, dto.ts, rules/week.ts}`

- `week.ts`：`weekStartLocalDate(localDate, weekStartsOn)`（0=周日 / 1=周一）、`weekRange(weekStart)`；**周键必须是按用户 `weekStartsOn` 算出的周一或周日**，不能硬编码周一
- `dailyReviewService`
  - `get(localDate, ctx)`：不存在返回 `null`（页面显示空表单 + 事实摘要）
  - `upsert({ localDate, highlights?, unfinished?, reasons?, personalNote? }, ctx)`：按 `localDate` 唯一键 upsert；`aiDraft` 始终 `null`
  - `facts(localDate, ctx)`：**事实统计**（只数数，不给评价）：
    - 当日完成任务数 / 新建任务数 / 逾期任务数
    - 当日工作日志条数
    - 当日训练次数、总时长
    - 当日学习总分钟数
    - 当日快速记录条数
- `weeklyReviewService`
  - `facts(weekStartLocalDate, ctx)`：任务完成 / 逾期、里程碑达成、RAID 新增与关闭、日志条数、训练次数与总时长、学习总时长
  - `upsert({ weekStartLocalDate, factsJson, finalText }, ctx)`：`factsJson` 由**服务端重算后写入**（客户端传的快照只用于对照，不直接采信），防止前端伪造统计
  - `get(weekStartLocalDate, ctx)`

**API**：`GET /api/reviews/daily?localDate=`、`PUT /api/reviews/daily`、`GET /api/reviews/daily/facts?localDate=`、`GET /api/reviews/weekly?weekStartLocalDate=`、`PUT /api/reviews/weekly`、`GET /api/reviews/weekly/facts?weekStartLocalDate=`

---

## 4. UI 规范

### 4.1 新页面

| 路径 | 内容 | 关键交互 |
|---|---|---|
| `/fitness` | 训练列表（日期 / 类型 / 时长 / 组数 / 总容量）+ 新建/复制 | 「新建训练」展开表单：类型、日期、时长、主观强度、动态加动作组；行内「复制」「删除」（删除二次确认） |
| `/fitness/metrics` | 身体指标列表 + 单指标趋势折线（原生 SVG） | 「记录指标」表单：类型、数值、单位、日期；按类型切换趋势 |
| `/learning` | 目标列表（状态、累计时长、记录数）+ 学习记录列表 | 目标状态切换（走 `/status`）、新建目标、记一条学习、删除记录（二次确认） |
| `/timeline` | 按日期分组的混合时间线（**流式列表，不套 `DataTable`**，见 §4.2 第 1 条例外条款） | 类型徽章、日期范围筛选、类型多选；默认最近 14 天 |
| `/review/daily` | 日复盘 | 左「事实统计」右/下「我的记录」四个文本框；保存后 `role="status"` 提示「已保存」 |
| `/review/weekly` | 周复盘 | 顶部周切换（按 `weekStartsOn`），事实统计表 + 「下周重点」文本框 |

### 4.2 硬性要求（与 Phase 1 一致，验收会逐条查）

1. 桌面表格 / 移动卡片由 `DataTable` 切换，断点与 Phase 1 相同。
   **例外**：`/timeline` 是**流式时间线列表**（按日期分组的 `<section>` + `<ol>`），不是表格语义，
   不套 `DataTable`。理由：`DataTable` 会同时渲染桌面 `<table>` 与移动 `<ul>` 两套 DOM，
   而时间线的移动端本来就该是同一条竖向流，套上去只多一份重复 DOM，且会让 E2E 命中双节点触发
   strict mode 冲突。这类页面仍必须满足第 2 条的响应式要求。
2. 360 / 390 / 430px 无横向溢出；所有可点元素 ≥44px
3. 表单错误只用服务端 `fieldErrors`；空态一律 `EmptyState`
4. **删除类操作必须有二次确认**（吸取 B7 教训：清单要求删除就必须真做删除，不能只做归档）
5. 复盘页必须把「事实统计」与「我的记录」在视觉上分开，不得混成一段结论

---

## 5. 审计动作

新增 3 个（`AUDIT_ACTIONS` 由 15 → 18）：

| action | 触发 | beforeJson / afterJson |
|---|---|---|
| `LEARNING_GOAL_STATUS_CHANGED` | 目标状态迁移 | `{ status }` → `{ status }` |
| `DAILY_REVIEW_SAVED` | 日复盘保存 | 首次 `null` → `{ localDate }` |
| `WEEKLY_REVIEW_SAVED` | 周复盘保存 | 首次 `null` → `{ weekStartLocalDate }` |

**不写审计**：训练 / 学习记录 / 身体指标的增删改（流水数据，与 WorkLog 一致）。
`tests/integration/project-service.test.ts` 的 `AUDIT_ACTIONS` 数量断言需同步为 `5 + 13`。

---

## 6. 任务分解

| 任务 | 内容 | 依赖 | 交付物 |
|---|---|---|---|
| **T25** | 健身服务与 API | — | `modules/fitness/*`、3 个仓储、3 个服务、7 个路由、集成测试（≥12 例） |
| **T26** | 健身 UI | T25 | `/fitness`、`/fitness/metrics`、组件（SessionForm / SetEditor / MetricForm / TrendChart） |
| **T27** | 学习服务与 API | — | `modules/learning/*`、2 个服务、6 个路由、集成测试（≥10 例） |
| **T28** | 学习 UI | T27 | `/learning`、组件（GoalForm / GoalRow / StudySessionForm / StudySessionRow） |
| **T29** | 时间线服务与 API | T25、T27 | `modules/timeline/*`、`timeline-service`、`/api/timeline`、集成测试（≥8 例） |
| **T30** | 时间线 UI | T29 | `/timeline`、`TimelineDay` / `TimelineItem` 组件 |
| **T31** | 复盘服务与 API | T25、T27 | `modules/review/*`、`daily-review-service`、`weekly-review-service`、6 个路由、集成测试（≥10 例） |
| **T32** | 复盘 UI | T31 | `/review/daily`、`/review/weekly`、事实统计组件 |
| **T33** | 导航开放 + Phase 2 验收 | T26、T28、T30、T32 | `nav-items` 开放 4 项、`phase2-personal.spec.ts`（6 条链路）、`phase2-acceptance-report.md`、CHANGELOG / HANDOFF |

**节奏**：与 Phase 1 相同，一次一个 T 编号；每个 T 收尾跑 `pnpm verify` + 相关 E2E，提交 `feat(T##): 中文摘要`，并更新 HANDOFF §5 台账。

---

## 7. 逐任务验收标准

### T25 健身服务与 API

1. 建训练（3 组）→ 会话 1 行 + `exercise_set` 3 行，`setOrder` 连续；`exerciseNameSnapshot` 已写
2. 只传 `exerciseName` 时自动建动作库（`isCustom=true`）；同名动作复用同一 `exerciseId`
3. `setOrder` 重复 → 400 字段错误；`perceivedEffort=11` → 400
4. 改训练时**整体替换** sets：旧组删除、新组写入，同事务（失败则旧组仍在）
5. 删除会话 → `exercise_set` 级联清空（`onDelete: Cascade`）
6. 复制训练到新日期 → 新会话 id 不同、组数与快照一致、原会话不动
7. 身体指标按类型与日期区间筛选；趋势点按时间升序且 `localDate` 与 owner 时区一致
8. 未登录所有端点 401

### T26 健身 UI

1. 390px 下「新建训练」可在首屏完成：类型、日期、时长、强度 + 至少 1 个动作组
2. 动态增删动作组，组号自动重排
3. 列表显示时长 / 组数 / 总容量；空态「暂无训练记录」
4. 删除需二次确认，取消后记录仍在
5. 指标趋势用原生 SVG，无第三方图表依赖；无数据时显示「暂无数据」
6. 360/390/430 无横向溢出、可点元素 ≥44px

### T27 学习服务与 API

1. 建目标 → 状态默认 `NOT_STARTED`；`title` / `subject` 必填
2. 状态迁移合法路径通过、`DONE → IN_PROGRESS` 400、同状态迁移 400 且不写审计
3. 记学习（`durationMinutes=30`）→ 目标 `totalMinutes` 累加、`studyCount` 加 1
4. 删除学习记录 → 目标累计同步减少；删目标用归档（`status=ARCHIVED`），不硬删
5. `goalId` 指向不存在的目标 → 400 字段错误（外键映射，沿用 T22 的做法）
6. 未登录 401

### T29 时间线服务与 API

1. 六类源数据混合 → 按 `localDate` 分组、组内按时间倒序
2. 区间边界：当地 00:00 与 23:59:59 的记录分别落在正确日期（不按 UTC 切日）
3. `types` 过滤只返回指定类型；空区间返回空数组
4. 分页以"天"为单位，`pageSize` 上限 31
5. 单类超过 200 条时不拖垮查询（截断并计数）

### T31 复盘服务与 API

1. 日复盘 upsert：同日保存两次仍 1 行，文本被覆盖、`aiDraft` 始终 `null`
2. `facts` 数字与 DB 一致（完成任务 / 逾期 / 日志 / 训练次数与时长 / 学习时长 / 快速记录）
3. 周复盘周键按 `weekStartsOn=1` 得周一、`=0` 得周日；跨月/跨年边界正确
4. `PUT /weekly` 的 `factsJson` 由服务端重算，客户端传伪造数字不入库
5. 保存写 `DAILY_REVIEW_SAVED` / `WEEKLY_REVIEW_SAVED` 审计
6. 未登录 401

### T33 验收（Phase 2 E2E 六条链路）

1. 新建训练（力量 + 2 动作 × 3 组）→ 列表出现，组数与时长正确
2. 复制该训练到昨天 → 昨天多一条，原记录不变
3. 身体指标录体重 → 趋势图出现该点
4. 建学习目标 → 记 30 分钟 → 目标累计 30 分钟
5. 首页/时间线：`/timeline` 今天出现训练、学习、任务、日志条目
6. 日复盘：事实统计显示今日训练 1 次、学习 30 分钟 → 填反思 → 保存后刷新仍在
7. 周复盘：事实统计含本周训练次数与学习时长 → 保存成功
8. 360/390/430 × 6 个新页面无横向溢出、可点元素 ≥44px

---

## 8. 冲突与决策（需主理人确认）

| 编号 | 问题 | 决策 | 理由 |
|---|---|---|---|
| **D1** | 时间线用 `ActivityEvent` 还是实时聚合？ | **实时聚合 6 张源表** | `ActivityEvent` 是"展示索引"，Phase 1 只写了状态变更与转换事件，用它做时间线会漏掉"当天写了日志、练了 1 小时"这类事实。实时聚合慢一点但准确，且不依赖历史事件是否记全 |
| **D2** | 重量/距离单位怎么"可配置"？ | 应用层默认 `kg` / `km`，逐条记录可切换；**不加配置列** | schema 无偏好字段；逐条可选已满足 PRD"可配置"，批量偏好属体验优化，留 Phase 3 |
| **D3** | 周复盘按周几切？ | 读 `OwnerAccount.weekStartsOn`（0=周日 / 1=周一，默认 1） | 与 Phase 1 任务视图 `view=week` 同一来源，避免两处周界不一致 |
| **D4** | 周复盘 `factsJson` 谁生成？ | **服务端重算后写入** | 客户端传来的统计可被篡改；事实统计必须是"来自数据库记录的数量和时长"（PRD 5.7） |
| **D5** | 首页要不要加健身/学习分区？ | **本期不加** | 会破坏 Phase 1 的"五分区 + 无评分/健康度"承诺与 E2E 断言；健身/学习通过 `/timeline` 与各自页面呈现。若确需首页展示，单开任务并同步改 E2E |
| **D6** | 训练/学习记录能否删除？ | **可以，且 UI 必须有二次确认** | Phase 1 的 B7 就是因为"清单要删除、实现只有归档"而判 FAIL。这次从一开始就把删除纳入验收 |
| **D7** | 学习目标删除还是归档？ | **只归档（`status=ARCHIVED`），不硬删** | `study_session.goalId` 是 `SetNull`，硬删会让历史学习记录失去归属；归档保留可追溯性 |
| **D8** | 是否需要图表库？ | **不需要**，趋势用原生 SVG 折线 | 只为一条折线引入 recharts（+100KB）不值；Phase 1 已确立"不引入 TanStack Table"的同类取舍 |

---

## 9. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 训练表单动态组复杂，移动端易溢出 | T26 验收不过 | 组用纵向卡片而非表格；`min-w-0` + `break-words`；390px 实测 |
| 时间线聚合 6 张表性能 | 首页式慢查询 | 每类 `take 200` 截断 + 索引已存在（各表 `occurredAt` 均有索引）；分页按天 |
| 周界计算（weekStartsOn / 跨年） | 复盘归属错周 | 纯函数 + 单测覆盖 0/1 两种起点与 12-31 / 01-01 边界 |
| 复盘统计口径与首页不一致 | 同一数字两处不同 | 复用 `dashboard-service` 的时间谓词思路（UTC 时刻比较 + owner 时区日范围），并抽公共纯函数 |
| 删除能力再次遗漏 | 重蹈 B7 | D6 写进每个 UI 任务的验收标准，E2E 覆盖删除取消/确认 |

---

## 10. 完成定义（Phase 2 收尾）

1. `pnpm verify` 退出码 0，单测 / 集成测试数量只升不降
2. `pnpm test:e2e` 全绿（Phase 0 8 条 + Phase 1 9 条 + Phase 2 ≥6 条）
3. `docs/architecture/phase2-acceptance-report.md` 逐条对应验收清单 D 节，状态只用 PASS / FAIL / NOT RUN
4. `nav-items.tsx` 中健身 / 学习 / 复盘 / 时间线全部为真实链接，无 `aria-disabled` 残留（除确实未实现的项）
5. `AUDIT_ACTIONS` 数量断言同步，HANDOFF §2/§4/§5/§6 更新
6. 零 migration、零 schema 变更

---

_本施工图与 `phase1-design.md` 的关系：结构对齐（枚举 → DTO → 服务 → UI → 任务 → 验收），但不重复 Phase 1 已定的通用规范，只写 Phase 2 增量。实施中发现与本文冲突，先停下拍板，再改文档。_

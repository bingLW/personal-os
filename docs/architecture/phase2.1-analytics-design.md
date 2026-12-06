# Phase 2.1 数据分析中心 — 设计文档

- **阶段**：Phase 2.1（Analytics & Insights）
- **基线**：Phase 0 / 1 / 2 已交付；Phase 2 验收报告记录 E3（首页今日健身/学习）为 FAIL
- **本文范围**：独立 `/analytics` 页面、可复用图表组件、首页今日健身/学习摘要（关闭 E3）
- **结论先行**：**零 migration、零 schema 变更、零新增依赖**；统计只来自数据库真实记录

---

## 1. 开工审计（A01）

### 1.1 可复用的真实数据与口径

| 领域 | 表 / 字段 | 可用指标 | 日期与状态口径 |
|---|---|---|---|
| 工作 | `Project.status` / `archivedAt` | 项目状态分布、活跃项目数 | 当前快照；排除 `archivedAt` 非空；活跃 = 非 DONE/ARCHIVED |
| 工作 | `Task.status` / `createdAt` / `completedAt` / `dueAt` / `archivedAt` | 任务状态分布、每周新建/完成、逾期数 | 新建按 `createdAt`、完成按 `completedAt` 落入区间；逾期为当前快照且 `dueAt < now` |
| 工作 | `Milestone.status` / `plannedAt` / `completedAt` | 区间完成、当前即将到期、当前逾期 | `ACHIEVED` + `completedAt` 区间；未关闭且 `plannedAt` 与 now 比较 |
| 工作 | `RaidItem.type` / `severity` / `status` / `identifiedAt` | 类型/状态/严重度分布、未关闭年龄 | 未关闭 = 状态非 `CLOSED`/`ACCEPTED`；严重度只统计 `type = RISK` |
| 工作 | `WorkLog.occurredAt` | 日志记录条数 | 只有发生时间，**无耗时字段** |
| 健身 | `WorkoutSession.occurredAt` / `durationMinutes` / `workoutType` | 每周次数/分钟、类型分布 | 区间事件；分钟只累加非空 `durationMinutes` |
| 健身 | `ExerciseSet.weight` / `weightUnit` / `reps` | 力量容量 | `Σ(weight × reps)`；lb → kg；缺重量/次数计入排除组 |
| 健身 | `BodyMetric.metricType` / `value` / `unit` / `measuredAt` | 身体指标趋势 | 按“类型 + 单位”分系列；不插值 |
| 学习 | `StudySession.occurredAt` / `durationMinutes` / `goalId` | 每周时长/记录数、按目标分布 | 区间事件；`goalId` 为空归“未归属目标” |
| 学习 | `LearningGoal.status` / `title` | 目标状态分布、累计学习 | 状态为当前快照；累计学习为全量历史 |

### 1.2 不可计算 / 明确不做

| 指标 | 原因 |
|---|---|
| 工作时长、跨领域时间占比 | `WorkLog` 没有耗时字段；用任务预估时长顶替会造成假工时 |
| 项目健康度、任务完成率、综合评分 | 需产品定义的权重模型；任务完成率不能推断项目健康度 |
| 跨领域综合投入排名 | 次数、分钟、kg 等量纲不同，合并即误导 |
| 工作/健身/学习“计划 vs 实际” | 当前没有计划实体（Phase 3/4 再议），不伪造计划 |
| 缺失日期插值/预测 | 违反“只展示真实记录”的产品原则 |

### 1.3 文档一致性审计结论

- `README.md` 仍描述 Phase 0 空壳 → 本阶段更新；
- `CHANGELOG.md` 最新为 Phase 2 → 本阶段新增 Phase 2.1 条目；
- PRD 没有明确的数据分析需求（仅“隐含愿景”）→ 本阶段新增场景、导航、5.10 与验收；
- 验收清单没有分析中心条目，E3 尚未关闭 → 本阶段新增 I 节并把 E3 变为可验收；
- 导航缺少 `/analytics`，图表只有身体指标 `TrendChart` → 本阶段补齐。

### 1.4 Migration 结论

**不需要。** 所有指标均能从现有 19 张表与字段算出；未新增表、列、索引或枚举。`prisma/schema.prisma` 与 `prisma/migrations/` 在 Phase 2.1 中未改动。

---

## 2. 总体架构

```text
/analytics (RSC, force-dynamic)
  ├─ requireOwner()                       # 会话 + owner 时区
  ├─ analyticsQuerySchema.safeParse(...)  # range/from/to/domain，strict
  ├─ analyticsService.get(query, ctx, { weekStartsOn })
  │    ├─ resolveAnalyticsRange()         # 预设/自定义 → 本地日期 + UTC 半开区间
  │    ├─ buildWeekBuckets()              # 与周复盘同源，按 Owner 周起始日切周
  │    ├─ Promise.all(16 条查询)           # 快照 groupBy/count + 区间明细 findMany
  │    └─ 纯函数聚合                       # 周分桶、分布、容量、身体指标分系列
  ├─ KpiCard / CategoryBarChart / LineChart / DistributionBars / ChartTable
  └─ 空态 / 真实 0 / 错误重试 三态
```

**没有新增 HTTP API。** 页面是服务端组件，直接调用服务层；绕一层内部 HTTP 只会多一次鉴权与序列化，并可能丢失 `null` 语义。将来若外部消费，再补 `/api/analytics`。

### 2.1 文件结构

| 层 | 文件 |
|---|---|
| 查询 schema | `src/modules/analytics/schemas.ts` |
| 区间规则 | `src/modules/analytics/rules/range.ts` |
| 周分桶 | `src/modules/analytics/rules/weeks.ts` |
| 分布 / 年龄 | `src/modules/analytics/rules/aggregate.ts` |
| 力量容量 | `src/modules/analytics/rules/volume.ts` |
| DTO | `src/modules/analytics/dto.ts` |
| 服务层 | `src/server/services/analytics-service.ts` |
| 页面 | `src/app/(app)/analytics/page.tsx` |
| 筛选 | `src/components/analytics/AnalyticsFilters.tsx` |
| 图表 | `CategoryBarChart` / `LineChart` / `DistributionBars` / `ChartTable` |

---

## 3. 区间、时区与周

### 3.1 查询参数

```ts
{
  range: "7" | "30" | "90" | "custom" = "30",
  fromLocalDate?: "YYYY-MM-DD",
  toLocalDate?: "YYYY-MM-DD",
  domain: "all" | "work" | "fitness" | "learning" = "all"
}
```

- 预设区间以 **owner 时区的今天** 为终点、含首尾：7 → `today-6`，30 → `today-29`，90 → `today-89`；
- 自定义必须同时给起止日；含首尾最多 **365 天**；结束早于开始、超过 365 天、缺日期均为 400；
- 非 `custom` 时 URL 上残留的日期**忽略**，不参与校验；
- `domain` 只影响页面展示，不改变服务层统计结果。

### 3.2 UTC 边界

统一使用 `@/lib/dates` 的 `localDayRange()`：

```text
[startUtc, endUtcExclusive) = [起始日 00:00 本地时间, 结束日次日 00:00 本地时间)
```

- 半开区间在 DST 23/25 小时日仍正确；
- 不读浏览器时区，不拼 `new Date("YYYY-MM-DD")`；
- 预设区间跨 DST 时，UTC 时长可能是 167/169 小时，日历天数不变。

### 3.3 周分桶

- `weekStartsOn` 来自 `OwnerAccount.weekStartsOn`（0–6），经 `normalizeWeekStartsOn` 归一；
- 周键与周复盘一致：`weekStartLocalDate`；
- 首尾桶按所选区间裁剪，只统计区间内事件；桶的分母是区间，不是自然周；
- 周标签展示 `startLocalDate ~ endLocalDate`，避免跨年周歧义。

---

## 4. 指标口径

### 4.1 总体概览

| 键 | 类型 | 定义 |
|---|---|---|
| `activeProjects` | 当前快照 | 未归档项目中状态不属于 `DONE` / `ARCHIVED` 的数量 |
| `completedTasks` | 区间事件 | `completedAt ∈ [start, end)` 的任务数（不管现在是否归档） |
| `overdueTasks` | 当前快照 | 未归档、状态非 `DONE`/`CANCELLED`、`dueAt < now` |
| `openRaidItems` | 当前快照 | 状态非 `CLOSED`/`ACCEPTED` 的 RAID 数 |
| `workLogs` | 区间事件 | `occurredAt` 落入区间的日志条数（**只叫条数**） |
| `workoutCount` / `workoutMinutes` | 区间事件 | 训练会话数 / `durationMinutes` 求和（空值按 0） |
| `studySessions` / `studyMinutes` | 区间事件 | 学习记录数 / `durationMinutes` 求和 |

每个 KPI 卡片同时显示“当前快照”或“区间事件”标签与计算口径，并链接到对应明细页。

### 4.2 工作

1. **项目状态分布**：当前快照，排除 `archivedAt` 非空；固定保留全部状态键（0 也显示）。
2. **任务新建/完成周趋势**：新建按 `createdAt`、完成按 `completedAt`，各自归周；逾期数**不**并入完成；图例与标题都写“按发生日期”。
3. **任务状态分布**：当前快照，排除归档任务。
4. **里程碑**：
   - `achievedInRange`：状态 `ACHIEVED` 且 `completedAt ∈ 区间`；
   - `upcoming`：未关闭且 `plannedAt ≥ now`；
   - `overdue`：未关闭且 `plannedAt < now`；
   - 计划/预测/实际字段互不覆盖，页面只引用现有字段。
5. **RAID**：
   - 类型分布：只统计未关闭事项；
   - 状态分布：全部 RAID（含已关闭/已接受历史）；
   - 严重度分布：**只统计 `type = RISK`**，直接取 severity 原值，不套用评分公式；
   - 老化：未关闭事项按 `identifiedAt → now` 的整天数分 `0-7 / 8-30 / 31-90 / 90+`；未来时间按 0 天。

### 4.3 健身

1. **每周训练次数**与**每周训练时长**分成两张图：单位分别是“次”和“分钟”，不共用纵轴。
2. **训练类型分布**：固定四类（力量/有氧/骑行/自定义），次数与分钟分列；0 保留。
3. **力量容量**：
   - 公式 `Σ(weight × reps)`；
   - `lb` 按 `1 lb = 0.45359237 kg` 换算，结果保留 1 位小数；
   - 缺 `weight` 或 `reps` 的动作组不计入容量，计入 `excludedSets`；
   - 页面显示“纳入组数 / 排除组数”，避免误读。
4. **身体指标**：系列键为 `${metricType}|${unit}`，kg / lb / % / cm 永不共用纵轴；缺失日期不补点、不插值；同值序列在图表中居中显示，不伪造波动。

### 4.4 学习

1. **每周学习时长**与**每周学习记录数**分开成图。
2. **按目标分布（区间内）**：按分钟降序；`goalId = null` 单列“未归属目标”；归档目标保留其历史归属并标记。
3. **学习目标状态分布**：当前快照，包含已归档目标；固定保留全部状态键。
4. **目标累计学习（全量历史）**：不受区间影响，标题明确标注；仍把“未归属目标”放在排序前参与排序，避免 0 分钟目标插队。

### 4.5 跨领域

- 只画工作日志、训练、学习的**记录条数**，三条系列单位一致（条）；
- 训练分钟与学习分钟各自单独成图；
- 页面显式说明“不比较时间投入”的原因（工作日志无耗时字段），不生成占比/综合分。

---

## 5. 页面与组件

### 5.1 页面结构

1. 页头：标题“数据分析” + 说明；
2. 筛选卡：区间、开始/结束日期、领域、应用/重置；下方摘要：统计区间、时区、周起始、领域；
3. 警告区（非法筛选时）；
4. 总体概览 KPI 网格；
5. 工作交付分析；
6. 健身分析；
7. 学习分析；
8. 跨领域活动（仅 `domain=all`）。

桌面卡片网格、手机单列；图表 `w-full` + 固定 `viewBox`，不出现页面级横向滚动。

### 5.2 图表组件

| 组件 | 形态 | 关键约束 |
|---|---|---|
| `CategoryBarChart` | 分组柱状图 | 从 0 起坐标；系列图例用文字；x 轴标签稀疏；全 0 → 空态；`role="img"` + aria-label 含标题、单位、类目数与说明 |
| `LineChart` | 单指标折线 | 单点居中；全平序列居中并只标一个值；不插值；数据表替代 |
| `DistributionBars` | 横向分布条 | 固定枚举键、0 也列出；显示总数；全 0 → 空态 |
| `ChartTable` | `<details>` + `<table>` | 默认收起；caption/表头/行完整；容器 `overflow-x-auto` 仅限表格自身 |

无障碍：图表是装饰性可视化，语义由标题 + aria-label + 数据表共同承担；颜色不是唯一编码，系列有文字图例。

### 5.3 三态

| 状态 | 表现 |
|---|---|
| 真实 0 | 显示 `0`（KPI/分布行） |
| 无趋势数据 | `EmptyState`“暂无数据”，并说明可去哪个页面录入 |
| 查询失败 | `Card`“统计数据加载失败”，说明原因并提供“重新加载”链接；不把 500 吞成空列表 |

筛选出错两级降级：

1. `safeParse` 失败 → 中文警告（日期类错误直接显示 schema 文案，其它用通用文案）+ 完全默认查询（`page` 语义不适用，此处为区间/领域全默认）；
2. 服务层抛 `AppError 400`（如 365 天上限）→ 原文警告 + 默认查询重查；
3. 其余错误向上抛，由错误边界处理。

### 5.4 领域筛选

- `all`：概览全部 + 四个分区；
- `work` / `fitness` / `learning`：概览只保留对应 KPI，只显示对应分区；跨领域区仅 `all` 显示；
- 服务层始终计算全部数据，筛选只发生在视图层，保证切换领域不改变统计口径。

---

## 6. 首页 E3（A08）

在现有工作五分区之后新增 `<section aria-labelledby="dashboard-personal-today">`：

- **今日训练**：当天 `[00:00, 次日 00:00)` 的训练会话，显示类型标签与分钟；无记录为空态；
- **今日学习**：当天学习记录条数、总分钟、每条关联目标标题（无目标显示“未关联目标”）；无记录为空态；
- 汇总值与列表来自同一批查询，避免“卡片 45 分钟、列表 30 分钟”；
- 不加计划、评分、完成率、预测；底部链接到 `/fitness`、`/learning` 与 `/analytics`；
- 数据分析链接触控高度 ≥44px，满足现有移动端可点元素门禁。

---

## 7. 性能与安全

- **查询预算**：每次页面加载 16 条 SQL，全部在一个 `Promise.all` 中并发；无 N+1，无深层 `include`；
- **内存聚合**：区间明细只取必要字段，按周/类型在内存分桶；区间上限 365 天，个人数据量下可接受；
- **鉴权**：`requireOwner()`；页面 `force-dynamic`；未登录由 proxy 重定向；
- **输入**：只接受 4 个查询参数，Zod `.strict()`；其它 URL 键不传入 schema；
- **无新暴露面**：不新增 API/Route Handler，不新增加密/密钥逻辑；
- **输出**：React 默认转义；图表 aria-label 由服务端常量与数字组成，不拼接用户 HTML。

不做压测结论：Phase 2.1 未做负载测试；以上是查询预算与静态复杂度结论，真实性能以个人数据量实测为准。

---

## 8. 决策记录

| 编号 | 决策 | 理由 | 代价 |
|---|---|---|---|
| D1 | 零 migration | 现有字段足够；避免动用户库 | 工作时长等指标无法计算 |
| D2 | 原生 SVG，不引图表库 | 包体积、可访问性与可控性；现有 TrendChart 已用 SVG | 无 Tooltip/缩放，靠数据表 |
| D3 | 不生成综合评分/跨领域占比 | 不同量纲合并会误导 | 用户需自行解读各图 |
| D4 | 快照与区间事件显式分离 | 项目/任务状态是“现在”，趋势是“区间”，混在一起会错 | 页面文案更长 |
| D5 | 时区/周起始只取 Owner | 与复盘、时间线一致 | 不支持临时切浏览器时区 |
| D6 | 明细一次取出、内存分桶 | 避免按周 N 条 SQL | 365 天上限 + 个人数据量约束 |
| D7 | 每图配可展开数据表 | 数值可核对、可复制；不依赖 hover | 页面略长 |
| D8 | 页面直调服务层 | 少一层鉴权/序列化，`null` 语义不丢 | 无外部 JSON API |
| D9 | 非法筛选警告 + 默认重查 | 手改 URL 不白屏；避免半个筛选条件 | 用户需重新选条件 |

---

## 9. 测试策略

| 层 | 文件 | 覆盖 |
|---|---|---|
| 单元（21） | `tests/unit/analytics-rules.test.ts` | 区间预设/自定义/365 上限、DST 23/25h、周起始 0/1、跨年/闰日、时区切周、混合单位、容量边界、归档目标、分桶边界 |
| 集成（8） | `tests/integration/analytics-service.test.ts` | 临时 SQLite + 真实 migration；快照 vs 事件、归档过滤、里程碑、RAID 严重度只算 RISK、kg/lb 分系列、归档/未归属学习、空库全 0 |
| 集成（7，含 E3） | `tests/integration/dashboard-service.test.ts` | 首页五分区 + `personalToday` 今日训练/学习、跨日排除 |
| E2E（10） | `tests/e2e/phase2.1-analytics.spec.ts` | 未登录、导航、默认 30 天、7/90/自定义、三领域真实数据、领域筛选、空区间、非法区间、360/390/430、首页 E3 |

测试数据全部在 `os.tmpdir()` 临时库中构造；不触碰 `~/.personal-os-data/personal-os.db`、真实 uploads/backups。

---

## 10. 已知限制

1. 没有工作时长，因此没有跨领域时间占比/工时图；
2. 没有计划实体，首页与分析页都不展示“计划 vs 实际”；
3. 图表无 Tooltip、无缩放、无导出图片；数据表可复制；
4. 365 天上限是产品/性能折中，不是数据库限制；
5. 没有独立 `/api/analytics`；外部消费需后续增加；
6. E2E 依赖系统 Chrome 与 dev server，且曾出现 `/setup` hydration 竞态（清理 `.next` 后通过），证据见验收报告。

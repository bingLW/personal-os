# Phase 2.1 数据分析中心 — 验收报告

- **日期**：2026-12-06
- **代码基线**：`c67c91c`（分析中心 `2e9ea48`、首页 E3 `421578d`、E2E `c67c91c`；本文档提交紧随其后）
- **环境**：macOS Darwin arm64；Node v24.22.1；pnpm 9.15.9（corepack）；Playwright `channel: "chrome"`；E2E 端口 3400；所有测试使用 `os.tmpdir()` 临时 SQLite 与真实 migration
- **真实数据保护**：`~/.personal-os-data/personal-os.db` 在全部测试前后 mtime 均为 `2026-12-06 09:36:53`（测试时段 13:50–22:20），未被触碰

---

## 1. 交付结论

**READY FOR PERSONAL USE（Phase 2.1 范围）**。

- `/analytics` 可访问，桌面导航有真链接，移动端有首页次级入口；
- 工作、健身、学习、跨领域均有真实数据视图，区间/领域筛选生效；
- 首页 E3 已关闭：今日健身与学习摘要展示当天真实记录；
- 零 migration、零 schema 变更、零新增依赖；
- 六个门禁命令本次全部实际执行并通过。

---

## 2. 任务完成情况（A01–A11）

| 任务 | 交付 | 证据 |
|---|---|---|
| A01 审计 | 数据字段矩阵、可算/不可算指标、文档不一致清单、migration 结论 | `phase2.1-analytics-design.md` §1 |
| A02 DTO / schema / 服务 | `modules/analytics/*`、`analytics-service.ts`、16 条并发查询 | 单测 21 + 集成 8 |
| A03 图表组件 | `CategoryBarChart` / `LineChart` / `DistributionBars` / `ChartTable` | 组件文件 + E2E 可访问名称断言 |
| A04 概览与工作 | 9 个 KPI、项目/任务/里程碑/RAID | 集成测试 + E2E |
| A05 健身 | 每周次数/时长、类型、容量、身体指标 | 集成测试 + E2E |
| A06 学习 | 每周时长/记录数、按目标、状态、累计 | 集成测试 + E2E |
| A07 跨领域与筛选 | 记录条数三系列、时长分图、领域筛选与重置 | E2E |
| A08 首页 E3 | 「今日健身与学习」区 + `personalToday` | 集成 E3 用例 + E2E 首页用例 |
| A09 导航与空态 | 侧栏 `analytics` 真链接；三态与响应式 | E2E 导航/空态/溢出 |
| A10 测试与核验 | 单测/集成/E2E/门禁；查询预算与安全检查 | 本报告 §3–§5 |
| A11 文档 | README / CHANGELOG / PRD / Checklist / 设计 / 验收 / Phase 2 追加说明 | 各文档 diff |

---

## 3. 门禁实测

### 3.1 全量命令

| 命令 | 退出码 | 结果 |
|---|---|---|
| `pnpm lint` | 0 | ESLint 无告警 |
| `pnpm typecheck` | 0 | `tsc --noEmit` 通过 |
| `pnpm test` | 0 | **20 文件 / 229 例通过** |
| `pnpm test:integration` | 0 | **20 文件 / 266 例通过** |
| `pnpm build` | 0 | 构建成功；产物含 `.next/server/app/(app)/analytics` |
| `pnpm test:e2e` | 0 | **44 例通过**（Phase 0–2.1 全套） |

### 3.2 针对性用例

| 命令 | 结果 |
|---|---|
| `vitest run tests/unit/analytics-rules.test.ts` | 1 文件 / **21 例通过** |
| `vitest run --config vitest.integration.config.ts tests/integration/analytics-service.test.ts tests/integration/dashboard-service.test.ts` | 2 文件 / **15 例通过**（8 + 7） |
| `playwright test tests/e2e/auth.spec.ts`（清理 `.next` 后） | **8 例通过** |
| `playwright test tests/e2e/phase2.1-analytics.spec.ts --grep-invert "三个领域\|首页 E3"` | **8 例通过**（自足子集） |

### 3.3 E2E 重试与失败记录（如实）

| 轮次 | 结果 | 根因 | 处置 |
|---|---|---|---|
| 全量 #1 | 11 pass / 5 fail / 28 not run | `/setup` 点击后退化为原生 GET `/setup?email=&password=`，owner 未创建，后续 4 例级联失败 | 判定为 dev server hydration 竞态；先按策略原样重跑 |
| 全量 #2（未改代码） | 36 pass / 2 fail / 6 not run | auth 通过；新分析 spec 两个断言问题：`学习时长` 图表重名（strict mode）、首页 `/analytics` 链接高度 15px | 修测试选择器；把链接触控高度改为 `min-h-11` |
| 定向 auth + 清理 `.next` | 8 pass | 排除生产构建产物与 dev 缓存混用因素 | 全量前清理 `.next` |
| 全量 #3 | 38 pass / 1 fail / 5 not run | 跨领域说明文案断言与页面实际文案不一致 | 按页面真实文案修正断言 |
| 全量 #4 | **44 pass** | — | 最终门禁 |

说明：全量 #1/#2 的失败均未通过放宽产品逻辑或删除断言来掩盖；第 2 轮修复的 15px 链接是真实的移动端可点性缺陷，已改为 44px。

---

## 4. 页面与指标核对

### 4.1 路由与导航

- `/analytics`：`force-dynamic` + `requireOwner()`；
- 桌面侧栏：今日、快速记录、工作、健身、学习、**数据分析**、复盘、时间线、设置，全部真链接；
- 移动端：底部 5 Tab 未改；首页「今日健身与学习」区底部提供 `/analytics` 入口。

### 4.2 指标定义、来源与口径

| 页面区块 / 图表 | 数据来源 | 口径 |
|---|---|---|
| 活跃项目数 | `Project` | 当前快照；未归档且状态非 DONE/ARCHIVED |
| 区间完成任务数 | `Task.completedAt` | 区间事件，半开区间 |
| 逾期未完成任务数 | `Task.dueAt` | 当前快照；未归档、非 DONE/CANCELLED、`dueAt < now` |
| 未关闭 RAID 数 | `RaidItem.status` | 当前快照；非 CLOSED/ACCEPTED |
| 工作日志条数 | `WorkLog.occurredAt` | 区间事件；只叫条数，无耗时 |
| 训练次数 / 分钟 | `WorkoutSession` | 区间事件；分钟只加 `durationMinutes` |
| 学习记录数 / 分钟 | `StudySession` | 区间事件；分钟只加 `durationMinutes` |
| 项目状态分布 | `Project.status` | 当前快照；排除归档 |
| 任务新建 / 完成周趋势 | `Task.createdAt` / `completedAt` | 按 owner 周起始日分桶；逾期不并入完成 |
| 任务状态分布 | `Task.status` | 当前快照；排除归档任务 |
| 里程碑三态 | `Milestone` | 区间完成 / 当前即将到期 / 当前逾期；计划/预测/实际独立 |
| RAID 类型 / 状态 | `RaidItem` | 类型只统计未关闭；状态含全部历史 |
| RAID 严重度 | `RaidItem.severity` | **仅 `type = RISK`**，取原值，不套评分 |
| RAID 老化 | `RaidItem.identifiedAt` | 未关闭；0-7 / 8-30 / 31-90 / 90+ 天；未来按 0 |
| 每周训练次数 / 时长 | `WorkoutSession` | 两张图，单位分别为次/分钟 |
| 训练类型分布 | `workoutType` | 次数与分钟分列，固定四类 |
| 力量容量 | `ExerciseSet` | `Σ(weight×reps)`；lb→kg；缺重量/次数计入排除 |
| 身体指标趋势 | `BodyMetric` | 按 `metricType|unit` 分系列；不插值 |
| 每周学习时长 / 记录数 | `StudySession` | 两张图，单位分别为分钟/条 |
| 按目标分布 | `StudySession.goalId` | 区间内；未关联单列“未归属目标”；归档保留 |
| 目标状态分布 | `LearningGoal.status` | 当前快照；含归档 |
| 目标累计学习 | `StudySession` 全量 | 全量历史，不受区间影响 |
| 跨领域活动 | 三类记录条数 | 单位统一为条；不比较时间投入 |

### 4.3 不支持的指标及原因

| 指标 | 原因 |
|---|---|
| 工作时长 / 跨领域时间占比 | `WorkLog` 无耗时字段，不能用任务预估顶替 |
| 项目健康度 / 完成率 / 综合评分 | 无产品权重模型；完成率不能推断项目健康度 |
| 计划 vs 实际（工作/健身/学习） | 当前没有计划实体，不伪造计划 |
| 缺失日期插值 / 预测 | 违反“只展示真实记录” |
| 跨领域综合投入排名 | 次/分钟/kg 量纲不同，合并会误导 |

---

## 5. 性能与安全核验

### 5.1 性能

- 页面每次加载固定 **16 条 SQL**，一个 `Promise.all` 并发；无 N+1、无深层 `include`；
- 区间明细只 select 必要字段，按周/类型内存分桶；自定义上限 365 天；
- 构建后路由为动态（`ƒ`），与 `force-dynamic` 一致；
- **未做负载测试**：以上为查询预算与静态复杂度结论，不宣称压测通过。

### 5.2 安全

- 页面经 `requireOwner()`；未登录由 proxy 重定向（E2E 覆盖）；
- 输入只有 4 个查询参数，Zod `.strict()`，非法值不进入服务层；
- 无新增 API/Route Handler，无新增密钥或外部请求；
- 输出由 React 转义；图表 aria-label 由常量与数字拼接，无用户 HTML；
- 未新增依赖，`pnpm audit` 面未变化（本阶段未引入包）。

---

## 6. 验收清单（I 节）结果

| # | 检查项 | 结果 | 证据 |
|---|---|---|---|
| 1 | 桌面真链接、移动端次级入口 | PASS | E2E 导航、首页入口 |
| 2 | 7/30/90/自定义 ≤365、默认 30 | PASS | 单测 + E2E |
| 3 | owner 时区/周起始、DST 不串天 | PASS | 单测 DST 23/25h、集成 |
| 4 | 领域筛选不改变区间、可重置 | PASS | E2E |
| 5 | 概览口径/单位/下钻 | PASS | 页面 KPI + 集成 |
| 6 | 工作分析（归档、周趋势、逾期、里程碑、RAID） | PASS | 集成 + E2E |
| 7 | 健身分析（分图、容量公式、单位隔离、不插值） | PASS | 单测 + 集成 + E2E |
| 8 | 学习分析（时长/条数、未归属、归档、全量累计） | PASS | 集成断言排序与归档保留 |
| 9 | 跨领域只比记录条数 | PASS | 页面无时长组成图；E2E 图名 |
| 10 | 三态区分、数据表替代 | PASS | 页面代码 + E2E 空区间 |
| 11 | 360/390/430 无溢出、桌面正常 | PASS | E2E 三视口 + 1280 |
| 12 | 首页 E3 今日真实记录 | PASS | 集成 E3 + E2E |
| 13 | 新测试通过、现有流程无回退 | PASS | 229 / 266 / 44 |

Phase 2 报告中的 E3（原 FAIL）已关闭；K1 随之解除。K2–K6 的历史状态未被篡改。

---

## 7. 尚存风险与限制

| # | 风险/限制 | 影响 | 建议 |
|---|---|---|---|
| R1 | E2E 使用 dev server，曾出现 `/setup` hydration 竞态 | 偶发首测失败后级联 | 运行前 `rm -rf .next`；后续可改用 production build 或加强 hydration 等待 |
| R2 | 未做负载测试 | 365 天 + 大数据量性能未知 | 个人数据量下可接受；需要时补基准 |
| R3 | 图表无 Tooltip/缩放/导出 | 交互深度有限 | 数据表可核对；后续按需增强 |
| R4 | 无 `/api/analytics` | 外部消费不可用 | 明确需要时再加，避免无谓暴露面 |
| R5 | 工作时长不可得 | 无法做时间占比 | 等 `WorkLog` 增加耗时字段后再议 |
| R6 | Phase 2 的 K2/K3 仍有效 | `StudySession.resource` 与有氧/骑行 UI 无专门测试 | 后续补 1–2 例 |
| R7 | 分析页依赖账户时区/周起始 | 多账户不适用 | 单用户设计，非缺陷 |

---

## 8. 结论

- 功能：四领域 + 跨领域 + 概览全部落地，E3 关闭；
- 数据：真实记录计算，快照/事件分离，无插值、无评分、无混合量纲；
- 工程：lint / typecheck / 229 单测 / 266 集成 / build / 44 E2E 全绿；
- 数据安全：零 migration；真实库与 uploads/backups 未被测试触碰；
- **发布状态：READY FOR PERSONAL USE（Phase 2.1 范围）**。

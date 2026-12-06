# Personal OS v0.1 — Phase 2 验收报告

| 项 | 内容 |
|---|---|
| 验收范围 | **Phase 2（T25–T33）**：健身 / 学习 / 跨领域时间线 / 日复盘 / 周复盘；T33 为导航开放与整体验收 |
| 对应清单 | `docs/product/04_Personal_OS_v0.1_Acceptance_Checklist.md` 的 **D 节（健身与学习，8 条）**，共 8 条计入统计；E 节 8 条列在 §3 附录，不计入 D 节统计 |
| 施工图 | `docs/architecture/phase2-design.md` v1.0（§7 T33、§10 完成定义） |
| 代码基线 | 起点 `f1e5c33`（T32 提交后）；本报告与 **T33 提交**同批落盘。测试基线数字只认 `git log -1` 对应的实跑输出 |
| 执行时间 | 2026-12-06 08:40–09:10（UTC+8） |
| 运行环境 | macOS（arm64），Node v24.22.1，pnpm 9.15.9（corepack），系统 Chrome（Playwright `channel: "chrome"`），`Asia/Shanghai`；E2E 每次 `mkdtemp` 新建临时 SQLite，跑完核对 `~/.personal-os-data/personal-os.db` mtime 未变（仍为 Dec 2） |
| **结论统计（D 节）** | **PASS 8 / FAIL 0 / NOT RUN 0（共 8 条）** |
| **发布状态** | **READY FOR PERSONAL USE（限于 Phase 2 范围）**，附 §6 已知限制（其中 E 节 E3「首页显示健身/学习」未实现，见 §3） |

> 本报告只写三种状态：**PASS / FAIL / NOT RUN**。没有执行过的项一律 NOT RUN，不写 PASS。
> 每条 PASS 的证据都是文件路径 + 用例名，或 §1/§4 的真实命令输出。

---

## 1. 门禁证据（真实命令与退出码）

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| `pnpm verify` | **0** | `eslint .` 无输出；`tsc --noEmit` 无报错；`pnpm test` **208 passed（19 个文件）**；`pnpm test:integration` **257 passed（19 个文件）**；`next build` 「✓ Compiled successfully」 |
| `pnpm test:e2e` | **0** | **34 passed（47.2s）**，0 failed / 0 skipped：`auth.spec.ts` 8 + `phase1-work.spec.ts` 9 + `phase2-learning.spec.ts` 1 + `phase2-personal.spec.ts` 10 + `review-ui.spec.ts` 6 |

基线对比（`f1e5c33` → 本次）：

| 项 | T32 后基线（`f1e5c33`） | 本次 | 变化 |
|---|---|---|---|
| 单测 | 208（19 文件） | **208（19 文件）** | 0（T33 只补 E2E 与集成验证件） |
| 集成测试 | 243（18 文件） | **257（19 文件）** | +14（`review-qa-verify.test.ts`，T31 独立验证转长期回归） |
| E2E | 18 | **34** | +16（T33 十条 + T32 UI 六条） |
| lint / typecheck / build | 通过 | 通过 | 无回退 |

**Flaky 纪律执行记录**：基线首跑曾出现 3 条基础链路失败、重跑即绿（见 HANDOFF §8.2）。本轮所有失败都先按"原样重跑一次再判定"处理；本轮实际失败均为**共享临时库下的选择器歧义**（同文本多命中），修的是测试选择器，产品代码未因失败改动（见 §5）。最终全量 `pnpm test:e2e` 一次 34 passed。

### 1.1 T33 十条链路逐条结果（`phase2-personal.spec.ts`）

| # | 链路 | 结果 |
|---|---|---|
| T33-1 | 导航开放：健身 / 学习 / 复盘 / 时间线为可达真链接 | ✓ 1.6s |
| T33-2 | 新建训练（2 动作 × 3 组）→ 行内 45 分钟 / 6 组 / 总容量 1860 kg·次 | ✓ 1.2s |
| T33-3 | 复制到昨天 → 昨天多一条，原记录逐字节不变 | ✓ 1.6s |
| T33-4 | 身体指标录体重 70.5 kg → 列表出现 + 趋势图数据点 ≥1 | ✓ 1.0s |
| T33-5 | 建学习目标 → 记 30 分钟 → 目标累计 30 分钟 | ✓ 1.4s |
| T33-6 | 时间线今天出现训练 / 学习 / 任务 / 工作日志四类 | ✓ 1.5s |
| T33-7 | 日复盘事实统计：训练 1 次、学习 ≥30 分钟；保存后刷新仍在，正文不改数字 | ✓ 1.2s |
| T33-8 | 周复盘事实统计含本周训练与学习时长；保存成功 | ✓ 980ms |
| T33-9 | `fromLocalDate=0999-01-01`：API 400，页面降级 + 提示，不白屏 | ✓ 817ms |
| T33-10 | 360/390/430px × 6 个新页面无横向溢出、可点元素 ≥44px | ✓ 2.5s |

> T33-1 是对施工图 §7 六条链路的补充：§10 第 4 条要求"导航无 `aria-disabled` 残留"，必须实测入口可点且落到正确页面。T33-9 是 HANDOFF §8.3 点名、T30 验证轮未覆盖的年份下限抽查。

---

## 2. D 节 — 健身与学习（8 条）

| # | 清单条目 | 状态 | 证据 |
|---|---|---|---|
| D1 | 可记录力量训练会话 | **PASS** | E2E T33-2：`/fitness` 创建训练 → `role="status"`「训练已创建」→ 列表行出现；`tests/integration/fitness-service.test.ts` 覆盖会话创建、`setOrder` 连续、复制与删除 |
| D2 | 可记录每个动作的重量、次数和组次 | **PASS** | E2E T33-2：6 组 = 深蹲 60×5×3 + 卧推 40×8×3，页面「6 组」「1860 kg·次」；断言值由测试独立计算，不读服务端返回值；集成测试断言 `exercise_set` 行与 `exerciseNameSnapshot` |
| D3 | 可记录有氧/骑行时长 | **PASS** | `createWorkoutSessionSchema` 的动作组支持 `durationSeconds`（0–86400）与 `distance`（`src/modules/fitness/schemas.ts:93`）；`SetEditor`「更多（有氧 / 骑行：时长、距离）」；`fitness-service.test.ts`「按 workoutType 与日期区间过滤」建 CARDIO 会话并断言容量恒 0；`fitness-qa-verify.test.ts` 用 `durationSeconds: 600, distance: 2` 的组验证回滚。**本轮没有专门的"有氧 E2E"**，见 §6 |
| D4 | 可记录体重/体脂/围度等身体指标及单位 | **PASS** | E2E T33-4：70.5 kg 落库为「体重 / 70.5 kg / 今日」行；`bodyMetricService` 集成测试覆盖指标类型、单位、日期区间与倒序；`/fitness/metrics` 表单含数值 + 单位 |
| D5 | 趋势图只展示真实记录，不捏造缺失数据 | **PASS** | `src/components/fitness/TrendChart.tsx` 只按 DTO 的 `points` 逐点连线，`points.length === 0` 时直接 `EmptyState`「暂无数据」，无插值/补点；E2E T33-4 断言 `aria-label="趋势图，共 N 个数据点"` 且 N ≥ 1，N 来自真实 `bodyMetricService.trend` |
| D6 | 可创建多个学习目标 | **PASS** | E2E T33-5 创建目标；同一次全量 E2E 中 `phase2-learning.spec.ts` 先建过另一个目标，`/learning` 列表按 RUN_ID 各自可查（目标列表 + `共 N 个目标`）；`learning-service.test.ts` 覆盖目标列表、筛选与单目标读取 |
| D7 | 可记录学习时长、内容和材料来源 | **PASS** | E2E T33-5：时长 30 分钟 + 内容写入 → 目标「累计时长 30 分钟」；材料来源 = `studySession.resource`（schema `max(500)`，表单「资源」可折叠区，`StudySessionForm.tsx:186`），DTO 原样返回。**`resource` 本轮无独立断言**，见 §6 |
| D8 | Personal OS 不包含 IELTS 专用课程/词汇/练习逻辑 | **PASS** | 全仓 `grep -rn "ielts\|IELTS" src prisma` 零命中；学习模块只有 `LearningGoal` / `StudySession` 两张通用表（Phase 2 零 migration），无课程/词汇/练习实体 |

---

## 3. 附录 — E 节（不计入 D 节统计）

| # | 清单条目 | 状态 | 证据 |
|---|---|---|---|
| E1 | 首页显示今日任务、到期事项和近期里程碑 | **PASS** | Phase 1 链路 6 + `dashboard-service.test.ts`（本轮回归通过），见 `phase1-acceptance-report.md` §5 |
| E2 | 首页显示需要关注的 RAID | **PASS** | 同上（「需关注 RAID」分区 + 原因徽章） |
| E3 | 首页能显示健身和学习当天记录/计划 | **FAIL** | `src/app/(app)/dashboard/page.tsx` 与 `dashboard-service.ts` **没有**健身/学习分区（`grep` 零命中），首页仍只有工作域五个分区。v0.1 的跨领域视图由 `/timeline` 承担（E4 PASS）。该项在施工图 §7 / §10 中未列入，属**产品范围缺口**，不是回归 |
| E4 | 跨领域时间线按发生时间排序 | **PASS** | E2E T33-6：今天一节同时出现训练 / 学习 / 任务 / 工作日志；`timeline-service`(20) + `timeline-contract`(23) + `timeline-qa-verify`(13) 覆盖排序、切日、分页与截断；T30 独立验证 9 条冻结口径全 PASS（HANDOFF §5） |
| E5 | 日复盘区间符合用户时区 | **PASS** | E2E T33-7；`review-service.test.ts` + `review-qa-verify.test.ts`「日 facts 七项与独立 SQL 一致」「DST 日（America/New_York）只有 23 小时」「过去的日期按当日结束算逾期」 |
| E6 | 周复盘遵守用户周起始日 | **PASS** | E2E T33-8 周区间按周一起算；`review-qa-verify.test.ts`「默认周首日 / `weekStartsOn=0`」「跨年归周」「非周首日写入 400 且不入库」；`review-ui.spec.ts` T32-4 断言周区间文案 `…（每周从周一开始）` |
| E7 | 事实统计与 AI 建议明确区分 | **PASS**（范围注明） | 页面分「事实统计」与「我的记录」两个 region（`review-ui.spec.ts` T32-1：事实区 0 个 textarea、记录区 4 个）；事实由服务端按数据库重算（伪造 `factsJson` 不入库，见 §4），T33-7 断言改正文后事实文本逐字不变。**AI 建议属 Phase 4，当前不存在**，无从混淆 |
| E8 | 缺少数据时显示暂无记录，不虚构结论 | **PASS** | 首页空态（`auth.spec.ts` 空库 dashboard 用例）；时间线三态空态（T29/T30 测试）；健身趋势 `EmptyState`「暂无数据」；学习「暂无学习记录」；日复盘全 0 时**数字仍显示 0**并额外给 `EmptyState`（`DailyFacts.tsx`），不把 0 藏进空态 |

---

## 4. T31 / T32 独立验证（上轮缺口，本轮关闭）

两项验证最初按"一次性验证件"执行，验完全部通过；本轮把它们**转成长期回归套件**（与 `fitness-qa-verify` / `learning-qa-verify` / `timeline-qa-verify` 同一形态），使验收证据可持续复跑。

### 4.1 T31 复盘服务（`tests/integration/review-qa-verify.test.ts`，14 例）

执行：`pnpm test:integration tests/integration/review-qa-verify.test.ts` → **14 passed**。断言一律**直接查库 / 独立 SQL**，不拿被测服务返回值自证：

| 证伪点 | 关键断言 |
|---|---|
| 伪造 `factsJson` 不入库 | 客户端传 9999 / 123456，`weekly_review.factsJson` 原始行不含这两个数，且等于服务端 `facts()` 重算值 |
| 文本三态 | 只传 `highlights` 时另外三个框保留原值；`""` 与全空白 → `NULL`；`"  abc  "` 前后空格原样保留；`aiDraft` 始终 `null`；schema `.strict()` 拒绝 `aiDraft` |
| 周键口径 | 默认周一 `2026-11-30`，`weekStartsOn=0` 为 `2026-11-29`；跨年 `2026-12-31` / `2027-01-01` 分别归到 `2026-12-28` / `2026-12-27` |
| 非周首日写入 | 周三 `2026-12-02` → `AppError` 400 `VALIDATION_FAILED`，库里 0 行（不静默纠正） |
| `get` 不校验周首日 | 手工塞入 `2026-12-02` 的行可读；坏 `factsJson` 退化为 `null`，不抛错 |
| 日 facts 七项 | 与独立 SQL 逐项相等；半开区间边界（起点含、终点不含、起点前一毫秒不含）；逾期只看未归档且非 DONE/CANCELLED；完成 2 / 新建 1 / 逾期 1 的构造值全部命中 |
| 时区与 DST | 过去日期按当日结束算逾期、未来恒 0；`America/New_York` 2026-03-08 当日 23 小时只计 2 条；`todayLocalDate` 在 UTC 18:00 时返回次日 |
| 审计与 401 | 审计 `afterJson` 只有 `{localDate}` / `{weekStartLocalDate}`，200 字特征串不进 before/after；6 个端点未登录全部 401 `UNAUTHENTICATED` |

### 4.2 T32 复盘 UI（`tests/e2e/review-ui.spec.ts`，6 例）

执行：`pnpm test:e2e tests/e2e/review-ui.spec.ts` → **6 passed**；全量套件中同样通过（#29–#34）：

| 用例 | 验证内容 |
|---|---|
| T32-1 | 事实统计 / 我的记录是两个独立 region；事实区 0 个 textarea，记录区 4 个 |
| T32-2 | 只改一个框 → 另外三个保留；清空真的清空（落 `NULL`）；刷新后仍在；未修改时「保存」禁用 |
| T32-3 | 日期导航进 URL；`localDate=2026-13-99` 回落今天 +「日期参数不合法」，事实区仍可见 |
| T32-4 | 周区间周一起算、周日记止；保存/刷新保留；上一周 = 本周 −7 天；「回到本周」回默认 URL |
| T32-5 | URL 传周三 → 提示「不是周起始日」并归到周一那周，仍可保存（服务端不 400） |
| T32-6 | 360/390/430px × 复盘两页无横向溢出、可点元素 ≥44px |

---

## 5. 与交接文档 / 施工图的偏差（均已落盘）

1. **新增 `/review` 索引页**（`src/app/(app)/review/page.tsx`）。HANDOFF 要求导航项指向 `/review`，但仓库里只有 `/review/daily` 与 `/review/weekly`，`/review` 会 404 且周复盘没有入口。新增一个只含两张入口卡片的服务端页面（`force-dynamic` + `requireOwner`），导航诚实性才真正成立。
2. **`auth.spec.ts` 导航用例重写**：由"未实现模块不是链接"改为"已落地模块都是真链接"，逐项断言 8 个 `href`，并断言侧栏 `aria-disabled` 计数为 0（施工图 §10 第 4 条）。
3. **删除侧栏底部过时脚注**：「标注「Phase 2」的模块尚未实现，当前阶段不提供入口」在所有模块开放后变成假话，实测截图发现后移除（`SidebarNav.tsx`）。
4. **`nav-items.tsx` 只改桌面导航**：`NavIconName` / `ICON_CONTENT` 补 `timeline`（穷尽映射），四个 `href` 改为真实路径；`MOBILE_TAB_KEYS` 按 HANDOFF 要求**未动**。
5. **E2E 测试选择器修正**（产品无改动）：时间线训练标题实际是类型标签「力量」而非「力量训练」；共享临时库里「日志原文」「学习」「训练」「任务」存在多命中，改用 details 容器收窄与 `.first()`；T33-5 在带 `newSessionGoalId` 的软导航重挂载表单**之后**再填写并断言值生效（trace 显示此前填写落在旧实例上，原生 required 拦截了提交）。
6. **T31/T32 验证件保留为回归**：不同于 HANDOFF §8.2"一次性验证件验完即删"的默认做法。理由：这两套件不含竞态断言、类型检查与 lint 全绿、覆盖的都是**静默回归**代价最高的语义（伪造 factsJson、三态误清空、审计抄正文、周键错一天、只改一框被清空）；与既有 `*-qa-verify` 套件保持同一形态。HANDOFF §8.2 已同步这一例外。

---

## 6. 已知限制（不阻塞 Phase 2 收尾）

| # | 限制 | 说明 |
|---|---|---|
| K1 | E3「首页显示健身和学习当天记录/计划」**未实现** | 首页仍是工作域五个分区；跨领域信息去 `/timeline`。施工图未列该条，若产品坚持要在首页展示，需单独立项（不是 T33 遗漏） |
| K2 | `studySession.resource`（材料来源）无独立测试断言 | schema / 表单 / DTO 映射齐全，但 E2E 与集成测试都没专门写一条；建议补 1 例集成断言 |
| K3 | 有氧/骑行时长没有专门 E2E | 字段（`durationSeconds` / `distance`）与 CARDIO 服务链路有测试，"在 UI 上真的填一次"未覆盖 |
| K4 | 时间线非法筛选参数的警告不指明字段 | T30 遗留（HANDOFF §8.3）；页面对 `safeParse` 失败只显示通用文案，手改 URL 时看不出是哪一项 |
| K5 | AI 建议不存在 | Phase 4；E7 只能验"事实统计与我的记录分开"这一半 |
| K6 | PWA / 离线 / 导入导出 / 备份恢复 | Phase 3，不在本报告范围 |

---

## 7. 结论

- **D 节 8 条：PASS 8 / FAIL 0 / NOT RUN 0。**
- **Phase 2（T25–T33）全部交付**：零 migration、零 schema 变更；`pnpm verify` 与 `pnpm test:e2e` 全绿（208 单测 / 257 集成 / 34 E2E）。
- **发布判断：READY FOR PERSONAL USE（Phase 2 范围）**。唯一清单级缺口是 E 节 E3（首页展示健身/学习），已如实记为 FAIL 与 K1；它不是回归，也不影响健身、学习、时间线、复盘四条已交付链路。

---

## 8. 后续缺口已关闭（Phase 2.1，2026-12-06）

> 本节为**追加说明**，不修改上文 Phase 2 当时的历史测试事实与结论。

| 项 | 当时结论 | 后续处置 | 本次证据 |
|---|---|---|---|
| E3 首页显示健身/学习当天记录 | FAIL（§3） | Phase 2.1 / A08 已在首页工作五分区之后新增「今日健身与学习」区：只汇总当天真实训练与学习记录，无记录为空态，不生成计划/评分 | `tests/integration/dashboard-service.test.ts` 的 E3 用例（今日 45 分钟训练、昨日不计、学习 25+15 分钟）；`tests/e2e/phase2.1-analytics.spec.ts` 首页 E3 用例 |
| K1（E3 未实现） | 已知限制 | 随 E3 关闭而解除 | 同上 |
| K2 / K3 / K4 / K5 / K6 | 仍有效 | K2/K3 仍建议补测试；K4 为时间线告警文案；K5 属 Phase 4；K6 属 Phase 3 | 见 `phase2.1-analytics-acceptance-report.md` §7 |

Phase 2.1 的完整设计、口径与门禁证据见 `docs/architecture/phase2.1-analytics-design.md` 与 `docs/architecture/phase2.1-analytics-acceptance-report.md`。E3 在验收清单 E 节中由 FAIL 变为 PASS，可在 `04_Personal_OS_v0.1_Acceptance_Checklist.md` 的 E/I 节复核。

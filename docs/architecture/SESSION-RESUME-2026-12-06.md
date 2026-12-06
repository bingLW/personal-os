# Phase 2 会话交接摘要（2026-12-06 08:35，team-lead 整理）

> **已被 T33 收尾取代（2026-12-06 09:20）**：T31/T32 验证缺口已关闭、T33 已交付，当前状态一律以 `docs/architecture/HANDOFF.md` 为准；本文仅作历史快照保留，可删除。

> **用途**：迁移到新客户端 / 新 AI 会话时，先读本文（10 分钟），再读 `docs/architecture/HANDOFF.md` 的 §10 接手步骤，即可无损续接。
> **本文是自包含的一次性快照**，续接完成后可删除。`SESSION-RESUME-2026-12-05.md` 已被本文取代，可一并删除。
> **本文数字全部实测于 `418c5ff`，不是转述记忆。**

---

## 1. 一句话状态

**Phase 2 完成 8/9**：T25–T32 全部交付（健身 / 学习 / 时间线 / 复盘，服务 + UI），**只剩 T33**（导航开放 + Phase 2 验收报告）。代码门禁全绿，但 **T31 的独立验证完全没做、T32 没做 UI 层验证**——这两块是接手后第一件要补的事。

---

## 2. 仓库精确状态（以此为准）

| 项 | 值 |
|---|---|
| 仓库 | `/Users/bing/personal-os`（远端 `git@github.com:bingLW/personal-os.git`） |
| 分支 | `master` |
| HEAD | **`418c5ff`** `feat(T32): 日复盘与周复盘页面（事实统计与我的记录分区）` |
| 提交总数 | **89** |
| origin/master | `70b61e2` |
| **领先 origin** | **12 个提交，未推送** |
| 工作区 | 干净。仅一个**未跟踪**文件 `docs/architecture/SESSION-RESUME-2026-12-05.md`（旧快照，可删） |

### 本轮（Phase 2 后半段）提交链

```
209b27e  8acd849  47475a3  0520392  70b61e2  95a19b4  04b85e8   ← T29 时间线服务 + 契约测试
e7e561a  037a938                                                ← T30 时间线 UI + 日期校验收紧
fd68818                                                          ← 年份下限 1000（共享校验层）
55341e8  b16f1be                                                 ← T31 日复盘 / 周复盘服务
418c5ff                                                          ← T32 复盘 UI
```

### 门禁基线（实测于 `418c5ff`）

| 门禁 | 结果 |
|---|---|
| `pnpm test` | **208 passed / 19 文件** |
| `pnpm test:integration` | **243 passed / 18 文件** |
| `pnpm lint` | 通过 |
| `pnpm typecheck` | 通过 |
| `pnpm build` | 通过。页面：`/fitness`、`/fitness/metrics`、`/learning`、`/review/daily`、`/review/weekly`、`/timeline` |
| `pnpm test:e2e` | **18 passed** |

> ⚠️ **E2E 有 flaky**：同一提交首跑出现 3 个基础链路失败（`auth.spec.ts:54`、`phase1-work:132`、`phase2-learning:213`），立即重跑即 18 passed。疑似 `.next` 刚构建完时 webServer 启动时序竞争。**遇到失败先原样重跑一次再判定，不要直接改代码。**

---

## 3. Phase 2 进度

| 任务 | 内容 | 状态 | 提交 |
|---|---|---|---|
| T25 | 健身服务与 API | ✅ 完成 + 独立验证 | `c80b7e5` / `eef03db` |
| T26 | 健身 UI | ✅ 完成 + 独立验证 | `65fd2de` / `947c7d8` |
| T27 | 学习服务与 API | ✅ 完成 + 独立验证 | `963282e` / `fcfa9b1` |
| T28 | 学习 UI | ✅ 完成 + 独立验证 | `4b4c400` / `cd4852e` |
| T29 | 时间线服务与 API | ✅ 完成 + 独立验证 + 契约测试 23 例 | `209b27e` … `04b85e8` |
| T30 | 时间线 UI | ✅ 完成 + 独立验证（9 条口径全 PASS） | `e7e561a` / `037a938` |
| T31 | 复盘服务与 API | ⚠️ **完成，独立验证未做**（429 中断） | `55341e8` / `b16f1be` |
| T32 | 复盘 UI | ⚠️ **完成，未独立验证、未跑 UI 层验证** | `418c5ff` |
| **T33** | **导航开放 + Phase 2 验收** | ❌ **未开始（唯一剩余）** | — |

---

## 4. 接手后按这个顺序做

### 第 1 步：建立基线（5 分钟）

```bash
cd /Users/bing/personal-os
git log --oneline -3 && git status
pnpm verify          # 预期：208 单测 / 243 集成 / build 通过
pnpm test:e2e        # 预期 18；若失败先原样重跑一次（flaky）
```

若 HEAD 不是 `418c5ff`，先查是否有未合并的工作，再看 §2 提交链。

### 第 2 步：补 T31 独立验证（**别跳过**）

T31 只有工程师自报 PASS（`review-service.test.ts` 19 例），**没有第三方验证**。重点证伪：

1. **`factsJson` 伪造数字不入库**：`PUT /api/reviews/weekly` 塞 `factsJson: { completedTasks: 9999, studyMinutes: 123456 }`，然后**直接查 DB**（不能只看返回体），断言库里不含 `9999`
2. **三态语义**（最容易写错）：
   - 先写四个框 → 再 `PUT` **只传 `highlights`** → 另外三个**必须保留原值**
   - 传 `unfinished: ""` → 该字段**必须变 `null`**
   - 传 `unfinished: "   "`（全空白）→ 工程师说按清空处理，**实际行为要查 DB 确认**；`"  abc  "` 是原样存还是 trim，也要确认
3. **周键**：`weekStartsOn=1` → 无参 `GET /api/reviews/weekly` 应得 `2026-11-30`；改成 `0` → `2026-11-29`；跨年 `2026-12-31` / `2027-01-01` 各验一条
4. **非周首日写入 400**：传 `2026-12-02`（周三）应 400
5. **`get` 不校验周首日**：直接往 DB 塞一条非标准周键的行，看 `GET` 能否读出（工程师称"只拦写入，不隐藏已有行"）
6. **facts 七项与库一致**：自己造数据、自己用 SQL 数、再对比 API
7. **审计不进正文**：写 200 字带特征串，查 `audit_event` 断言不含该串
8. **401**：6 个端点全验
9. **时区边界**：当地 00:00:00.000 与 23:59:59.999 落当日，前后各一毫秒落隔壁
10. **逾期口径**（工程师拍的，需验实现与声明一致）：截止今天 23:00 的**白天不算逾期**；截止昨天 23:59 的算；截止明天的不算；未来日期的 facts 逾期数为 0

### 第 3 步：补 T32 UI 验证

只跑过工程门禁，没有 UI 层验证。要看：

1. **三态语义在表单上是否真的只提交被改过的字段**——用户改一个框不能把另外三个清空。这是最容易做错的一点，要真的在浏览器里改一个框、保存、刷新、看另外三个框还在不在
2. 360 / 390 / 430px 无横向溢出、可点元素 ≥44px
3. **事实统计与「我的记录」是否视觉分开**（`phase2-design.md` §4.2 第 5 条）——不能混成一段结论
4. 保存后 `role="status"` 显示「已保存」
5. 周复盘的周切换是否按 owner 的 `weekStartsOn`
6. 注意 T32 **改过跨模块文件**（`src/lib/api/client.ts`、`error-messages.ts`、`components/learning/form-styles.ts`），回归面比纯新增页面大

### 第 4 步：T33（唯一剩余任务）

**这是收口任务，事项最多，逐条做：**

1. **`src/components/layout/nav-items.tsx` 开放 4 项**，要动**三处**：
   - `NavIconName` 联合类型（`:15-22`，现七个值）加 `"timeline"`
   - `ICON_CONTENT: Record<NavIconName, ReactNode>`（`:73`）是**穷尽映射**，必须补图标，否则 `pnpm typecheck` 直接红
   - `NAV_ITEMS`（`:48-56`）里「健身 / 学习 / 复盘」三项 `href: null` → 改成 `/fitness`、`/learning`、`/review`
   - ⚠️ 注意：**不存在 `NavKey` 这个类型**（`NavItem.key` 是普通 `string`），别去找它
   - `MOBILE_TAB_KEYS`（`:59`）固定 5 个位置，桌面加项不影响移动端，**别顺手改**
2. **`tests/e2e/auth.spec.ts:80`「导航诚实性：未实现模块不是链接」必红**——它断言那三项是 `aria-disabled` 的 span 且 `getByRole("link")` 计数为 0。改 `href` 时必须同步改成"是真链接 + 断言 `href` 值"，否则会出现"功能做对了却报错"
3. **新建 `tests/e2e/phase2-personal.spec.ts`**，跑通 `phase2-design.md` §7 T33 的 **8 条链路**：健身新建（力量 + 2 动作 × 3 组）/ 复制到昨天 / 身体指标录体重 + 趋势点 / 建学习目标记 30 分钟累计 / 时间线出现四类条目 / 日复盘事实统计 + 保存刷新仍在 / 周复盘事实统计 + 保存 / 360-390-430 六页面无溢出
4. **写 `docs/architecture/phase2-acceptance-report.md`**，逐条对应 04 号文档，状态只能 **PASS / FAIL / NOT RUN**，每个 PASS 附可复现证据
5. **更新 `CHANGELOG.md`**（Phase 2 的 T25–T32 都没写，一次补齐）
6. **补一条针对性抽查**：`fd68818`（年份下限 1000）改了共享校验层 `localDateSchema`，**未被 T30 验证轮覆盖**。验 `fromLocalDate=0999-01-01` → 400 且页面正常降级（警告 + 回落默认），不崩不白屏
7. **HANDOFF 终版同步**：§5 的 T31/T32 状态改成"已验证"、§9 补 Phase 2 零 migration（已有）、§10 第 4 步已完成

### 第 5 步：收口

- `pnpm verify` + `pnpm test:e2e` 全绿
- **push**：当前 ahead 12，收口后一次推
- 删除 `SESSION-RESUME-2026-12-05.md` 与本文（`SESSION-RESUME-2026-12-06.md`）

---

## 5. 环境坑（踩过就别再踩）

| 坑 | 说明 |
|---|---|
| **`.env` 指向真实库** | 仓库根 `.env` 的 `DATABASE_URL` 是 `file:/Users/bing/.personal-os-data/personal-os.db`（**真实数据**），且 `.env` 被 `.gitignore` 忽略——review 时看不见。任何手工 `next start`、一次性 curl 脚本、临时 Playwright 配置都会**静默读写真实库**。一次性脚本一律在命令前显式覆盖 `DATABASE_URL=file:/tmp/xxx.db` |
| **真实库绝不碰** | `~/.personal-os-data/personal-os.db`。自查：跑完 `ls -l` 看 mtime 有没有变 |
| **集成测试要指定配置** | `npx vitest run tests/integration/xxx.test.ts` 会报 "No test files found"，必须 `--config vitest.integration.config.ts` 或用 `pnpm test:integration` |
| **`tsconfig` 覆盖全仓** | `include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ...]`，`exclude` 只有 `node_modules` 与 `src/generated`。**任何放在仓库里的临时 `.ts` 都会进 `next build` 类型检查**，一个未使用 import（`noUnusedLocals: true`）就能让门禁红 |
| **一次性验证件不入库** | `tests/qa-t30/` 就是这么把门禁搞红的，已移到 **`/tmp/qa-t30-aside/qa-t30/`**（9 个文件完整保留）。验完即删，交付结论而不是文件 |
| **`next dev` 改写 `next-env.d.ts`** | 每次跑完 dev 用 `git restore next-env.d.ts` 还原，不要纳入提交 |
| **`mv .next` 后残留引用** | 旧 `validator.ts` 会引用已删路由（`Cannot find module .../weekly/route.js`），删 `.next` 重跑即好 |
| **E2E flaky** | 见 §2 警告，失败先重跑一次 |
| **`git add` 用显式路径** | 禁 `git add -A` / `git add .`（会误收临时件） |
| **不加新依赖、不改 `prisma/schema.prisma`** | Phase 2 全程零 migration，复盘两张表 Phase 0 就建好了 |

---

## 6. 429 限流

上一轮工程师与 QA 均在 7 分 40 秒左右被 429 打断，提示重置时间为 **2026-12-06 22:01 (UTC+8)**。新客户端如遇同样报错，可换模型或等重置，**不要反复重试**——重试会继续消耗配额且不推进任务。

已完成的产出都已提交到 git，**没有任何工作丢失**。被中断的只有：T31 独立验证、T32 UI 验证。

---

## 7. 硬纪律（沿用，别重新讨论）

- **HANDOFF 单人负责**，多人并行编辑会静默互相覆盖（已出过事故）
- 门禁数字必须**绑实测 commit**；判据是「声明与实测一致 + 集合包含」，不是数字相等
- 验证不接受"我应该写对了"，只接受命令输出与 DB 查询结果
- 每个 T 收尾：`pnpm verify` 全绿 → 提交 `feat(T##): 中文摘要` → 更新 HANDOFF §5 台账
- 不要为了凑数字改断言；旧断言确实写错时，单独说明原因

---

## 8. 新客户端的开工指令（可直接复制）

```
项目在 /Users/bing/personal-os（Next.js 16 + React 19 + Prisma 7 + SQLite，pnpm）。

先读 docs/architecture/SESSION-RESUME-2026-12-06.md（断点快照），再读
docs/architecture/HANDOFF.md 的 §10 接手步骤，然后按快照 §4 的顺序继续：

1. 建立基线：pnpm verify + pnpm test:e2e（预期 208 单测 / 243 集成 / 18 E2E；
   E2E 若失败先原样重跑一次，有 flaky）
2. 补 T31 独立验证（快照 §4 第 2 步的 10 条证伪点）
3. 补 T32 UI 验证（快照 §4 第 3 步）
4. 做 T33：导航开放 4 项 + phase2-personal.spec.ts 8 条链路 +
   phase2-acceptance-report.md + CHANGELOG + HANDOFF 终版
5. push（当前 ahead 12）

硬约束：
- 绝不碰真实库 ~/.personal-os-data/personal-os.db，一次性脚本必须覆盖 DATABASE_URL
- 临时 .ts 不要放进仓库（tsconfig include 全仓，会让 next build 红）
- git add 用显式路径，禁 -A / .
- 不改 prisma/schema.prisma，不加依赖（Phase 2 零 migration）
```

---

_本文由主理人在 429 中断后整理，所有数字实测于 `418c5ff`。续接完成后删除。_

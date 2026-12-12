# CHANGELOG

本项目的所有重要变更都记录在此文件。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [Unreleased] — Phase 5（日记系统 v1.0）

### Added（Memos 只读镜像与同步）

- 新增纯增量迁移 `20261212090000_add_diary_models`：`diary_memo_mirror` / `diary_sync_state` / `diary_webhook_event` / `diary_analysis_run`，无 DROP/ALTER
- `src/server/diary/memos-config.ts`：解析 `MEMOS_SYNC_ENABLED` / `MEMOS_BASE_URL` / `MEMOS_API_BASE_PATH` / `MEMOS_PAT` / `MEMOS_WEBHOOK_SECRET`；仅本地允许 `http`；状态只暴露 host
- `src/server/diary/memos-client.ts`：`/auth/me`、`/memos` 分页、单条拉取、Bearer PAT
- `src/server/diary/sync-service.ts`：全量/增量同步、内容 hash 幂等、`updateTime` 乱序保护、扫描完整才做墓碑对账、并发锁、清空镜像
- `src/server/diary/webhook.ts` + `POST /api/diary/webhook/memos`：Standard Webhooks 验签（`whsec_`、300 秒窗口、多 `v1` 签名）、`webhook-id` 去重、`memo.*` 事件分类（`undeleted` 为恢复）
- 新增错误码 `DIARY_DISABLED` / `MEMOS_UNCONFIGURED` / `MEMOS_UNAVAILABLE` / `MEMOS_UNAUTHORIZED` / `MEMOS_API_VERSION_UNSUPPORTED` / `WEBHOOK_SIGNATURE_INVALID` / `WEBHOOK_TIMESTAMP_EXPIRED` / `WEBHOOK_REPLAYED` / `SYNC_ALREADY_RUNNING` / `SYNC_INCOMPLETE`

### Added（查询、统计与导出）

- `GET /api/diary/status`、`connection/test`、`POST /sync`、`GET /entries`、`GET /entries/{id}`、`GET /analytics`
- 条目支持日期/标签/关键词筛选与偏移游标分页；已删除条目不对列表与详情返回
- 统计按 owner 时区本地日期分桶；标签与领域只来自用户标签，UI 标注来源
- `GET /api/diary/export?format=jsonl|md`：JSONL 与零依赖 STORE ZIP（CRC32、UTF-8 文件名）

### Added（受控 AI 日记分析）

- `DIARY_AI_ENABLED` 与 `AI_ENABLED` 双开关；未满足时 `DIARY_AI_DISABLED`(503)
- `PREVIEW /api/diary/analysis/preview`：白名单来源、按优先级预算裁剪、脱敏、SHA-256 `contextHash`、不调用模型
- `POST /api/diary/analysis/generate`：hash 不一致 `CONTEXT_CHANGED`(409)；`.strict()` Schema；证据 refs 白名单过滤；`coverage` 服务端覆盖；只写 `DiaryAnalysisRun`；审计 `DIARY_ANALYSIS_GENERATED`（actor `AI_PROPOSAL`）
- 区间校验：日/周（owner 周首日）/自然月/自定义 ≤92 天/结束不晚于今天
- `GET /api/diary/analysis`、`GET /api/diary/analysis/{id}` 报告列表与详情
- `POST /api/diary/jobs/run`：仅 Bearer `DIARY_JOB_SECRET`；支持 sync 与日/周/月自动分析；未启用时返回 `skippedReason`

### Added（前端）

- `/diary`：状态卡、90 天热力图、区间概览、标签/领域分布、筛选时间线、同步与导出、最近分析、AI 分析面板
- `/diary/{id}`：只读正文（纯文本）、附件元数据、Memos 深链
- `/diary/analysis`、`/diary/analysis/{id}`：历史与报告详情
- 导航新增「日记洞察」；`/analytics` 增加入口卡片

### Added（测试与文档）

- 单元 29 项（区间/标签/hash/ZIP/验签/分类）、集成 20 项（同步/查询/导出/分析）、E2E 3 项（关闭态/移动端/回归）
- `docs/diary/`：PRD、实施审计、架构、API 契约、部署手册、验收报告；README / CHANGELOG 同步

### Fixed

- `createServiceContext` 注入临时 Prisma 时审计仍写全局单例：`auditService.record(event, client?)`，上下文绑定同一 client
- Webhook 分类误判：`memo.undeleted` 曾按删除处理、`user.updated` 曾按 upsert；改为 `memo.` 前缀 + 后缀精确匹配
- 定时任务 `finishedAt` 改为每个出口取实际完成时间

## [Unreleased] — Phase 4（受控 AI）

### Added（T40 Provider Adapter 与状态）

- `src/server/ai/config.ts`：纯函数解析 `AI_ENABLED` / `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` / `AI_TIMEOUT_MS`；默认关闭，开启但缺项返回 `unconfigured`（不抛错），非法 URL / 超时返回 `invalid`；`http://` 仅放行 localhost
- `src/server/ai/provider.ts`：OpenAI 兼容 `/chat/completions` 适配器（零新增依赖）；`temperature=0`、`stream=false`、超时中止；429 → `RATE_LIMITED`、401/403/5xx/网络/超时 → `AI_UNAVAILABLE`、空内容 / 非 JSON / 非 JSON content-type / >256KB → `AI_OUTPUT_INVALID`
- 新错误码 `AI_UNAVAILABLE`(503) / `AI_OUTPUT_INVALID`(502) 与中文提示；`GET /api/ai/status` 只返回开关、模型、Base URL host、超时，**永不返回 Key**
- `.env.example` 补 AI 变量说明；AI 未配置不影响启动与既有功能

### Added（T41 上下文、脱敏与预览/生成）

- `POST /api/ai/preview`：按 purpose（快速记录 / 日复盘 / 周复盘 / 风险）构建**最小上下文**，递归脱敏后返回 `context` + `maskedCount` + `excluded` + sha256 `contextHash`
- `POST /api/ai/generate`：必须 `confirm: true` 且 `contextHash` 与重新构建的上下文一致（不一致 → 409）；输出一律经 `.strict()` Schema 校验
- 脱敏规则：URL userinfo、`password/token/secret/api_key` 键值、邮箱、18 位身份证、手机号、16–19 位卡号、IPv4、32 位以上长 token → `[已脱敏]`；owner 的密码哈希 / 会话 / 审计、其它记录正文等默认排除
- 风险上下文由确定性查询生成（未关闭 RAID ≤20、逾期任务 ≤20、30 天内到期/已逾期里程碑 ≤10），事实 id 带 `raid:` / `task:` / `milestone:` 前缀

### Added（T42 快速记录分类建议）

- 生成后只写 `QuickCapture.suggestionJson`，`domain` / `status` / `projectId` / `rawText` 不变；候选项目之外的 id 由服务端置 `null`
- `QuickCaptureDto` 新增独立字段 `suggestion`（与事实字段分离；`suggestionJson` 缺失/损坏时为 `null`）
- 收件箱「AI 建议」对话框：脱敏上下文预览 → 生成 → 二次确认后经既有 `PATCH` 采用；领域标签复用工作枚举
- 审计 `AI_SUGGESTION_GENERATED`（actor `AI_PROPOSAL`，只记 kind / model / durationMs）

### Added（T43 日/周复盘草稿）

- 日草稿写 `DailyReview.aiDraft`（≤4000 字），周草稿写 `WeeklyReview.aiDraft`（≤8000 字）并在服务端重算 `factsJson`
- 「AI 草稿（未确认）」面板：草稿不自动进入 `finalText` / 用户记录；「用作我的记录」只填入编辑框，覆盖前二次确认
- 用户保存复盘不会覆盖 `aiDraft`；输入 Schema 不接受客户端伪造 `aiDraft`
- 审计 `AI_DRAFT_GENERATED`

### Added（T44 风险提示与状态卡）

- 首页「AI 风险提示（实验）」：最多 5 条，每条 `factRefs` 必须是服务端事实 id 的子集；越界条目丢弃，全部越界 → 502；不落库、不改任何业务数据
- 设置页「AI（受控）」状态卡：未启用 / 已开启但配置不完整 / 配置不合法 / 可用，列出缺失变量名与 Key「已在服务端配置（不显示）」
- 审计 `AI_RISKS_GENERATED`（entityId 为上下文哈希前缀，不含正文）
- `tests/e2e/phase4-ai-disabled.spec.ts`：AI 关闭时状态接口 `disabled`、设置页显示未启用、收件箱/复盘/首页无 AI 入口，且快速记录与复盘保存照常可用

### Tests

- 单测 +34：`ai-config`(8) / `ai-provider`(10) / `ai-masking`(8) / `ai-schemas`(8)，含注入防线（系统指令固定、用户消息只有一个 `data` JSON）与候选项目净化
- 集成 +10：`ai-service`（hash 稳定与变化 409、建议只写 `suggestionJson`、非法 JSON 502 不写、日/周草稿与 `factsJson`、`factRefs` 过滤、关闭/未配置 503 不调用 Provider）

### Notes

- **零 schema 变更、零新增依赖**：复用 `suggestionJson` / `aiDraft` / `factsJson` 既有列
- 真实 Provider 端到端联通未验收（MANUAL NOT RUN）；AI 默认关闭
- Phase 4 提交已于 2026-12-07 推送 `origin/master`（推送前 HEAD `0d3ed39`）

## [Unreleased] — Phase 3（移动与数据韧性）

### Added（T34 PWA 外壳）

- `public/manifest.webmanifest`：名称 / 短名 / `start_url` / `scope` / `standalone`、192 与 512 图标、maskable、apple-touch-icon
- `public/offline.html`：不含个人信息的离线兜底页；`public/sw.js`：**只缓存静态资源**，导航 network-first，`/api/*` 与页面 HTML 零缓存
- `PwaRegister` 仅在 `NODE_ENV=production` 注册；根布局补 manifest / icons / appleWebApp 元数据
- `tests/e2e/pwa.spec.ts`（3 例）：manifest 字段与图标可访问、离线页文案、dev 环境不注册 SW

### Added（T35 离线快速记录）

- IndexedDB 队列（`personal-os-offline` / `pendingCaptures`）：原文逐字保存，不存任何凭据；队列状态 `pending → syncing → 成功删除`，失败置 `failed` 并保留 `retryCount` / `lastError`
- 提交策略：先请求服务端，只有网络层失败（`status === 0`）才入队；服务端 4xx / 401 照常提示、不入队
- `source: "WEB" | "PWA_OFFLINE"` 落 `QuickCapture.source`；同一 `clientCaptureId` 重复提交只落一条
- 同步：`online` 事件 / 页面挂载 / 手动「立即同步」/ 单条重试；模块级单飞防并发；401 停止并保留队列
- 冲突可见：服务端已有同 UUID 但内容不同 → 标为冲突、保留本地，用户选择「保留服务端并移除本地」
- `/capture` 下方 `OfflineQueuePanel`：计数、在线状态、原文预览、错误/冲突说明、重试与删除本地副本（二次确认）
- `tests/unit/offline-sync.test.ts`、`capture-service` 集成补 `source` 断言、`tests/e2e/offline-capture.spec.ts`（断网暂存 → 联网同步 → 刷新后仍在）

### Added（T36 数据导出）

- `GET /api/export?format=json|csv|markdown[&dataset=...]`（owner + 同源校验）
- JSON 全量导出：格式 / 版本 / 导出时间 / 时区 / owner 展示偏好 + 14 张业务表；排除 `passwordHash`、Session、AuthThrottle、AuditEvent、ActivityEvent、`suggestionJson`
- CSV 10 个数据集：UTF-8 BOM、CRLF、RFC 4180 转义、中文列名；Markdown 为可读摘要
- `/settings`「数据导出」Card：原生 `<a download>` 三个入口
- `tests/unit/export-formats.test.ts`、`tests/integration/export-service.test.ts`、`tests/e2e/phase3-export.spec.ts`

### Added（T37 数据导入）

- `POST /api/import/preview`：严格 Zod 校验 + 引用完整性 / 唯一约束 / 父级循环预检，最多返回 20 条错误；**不写库**
- `POST /api/import`：重复校验 → 空业务库守卫（非空 409）→ 单事务按依赖顺序写入 → `DATA_IMPORTED` 审计（只记计数）
- 保留原 ID 与关系；owner 不导入、不覆盖；请求体上限 10 MB
- `/settings`「数据导入」Card：选文件 → 预览计数 → 仅当校验通过且库为空才可二次确认导入
- `tests/unit/import-schema.test.ts`、`tests/integration/import-service.test.ts`（含中途失败整体回滚）、`tests/e2e/phase3-import.spec.ts`

### Added（T38 备份与恢复）

- `pnpm backup`：`VACUUM INTO` 一致性快照 + uploads + `manifest.json`（SHA-256 / 各表行数 / 文件数）；可不停服
- 可选 `BACKUP_PASSPHRASE`：AES-256-GCM（scrypt 派生密钥，文件头含 salt / iv / tag），加密后删除明文
- `pnpm restore --from <dir> --yes`：manifest / SHA-256 / `PRAGMA integrity_check` / 迁移表 / 行数五重校验；默认安全备份；uploads 轮换为 `uploads-before-restore-*`；错误口令不覆盖目标库
- `tests/unit/backup-format.test.ts`、`tests/integration/backup-restore.test.ts`（含 CLI 退出码）
- 演练报告 `docs/architecture/phase3-backup-restore-drill.md`：明文 / 加密往返、错误口令、已知限制

### Added（T39 收尾与验收）

- K2：集成测试断言 `studySession.resource` 创建 trim、更新与 DTO 原样返回
- K3：`phase3-fitness-cardio.spec.ts` 录入有氧训练（时长 / 距离）并断言列表可见
- 移动验收：`phase3-mobile.spec.ts` 覆盖 360 / 390 / 430px 的 `/capture`、`/settings`、`/fitness`，无横向溢出且可见按钮 / 链接命中区 ≥44px
- 修复 `/capture` 页「收件箱」链接宽 42px 不达标（补 `min-w-11 justify-center`）
- 更新 README / CHANGELOG / PRD / 验收清单 / HANDOFF；新增 `phase3-acceptance-report.md`

### Security（发布收尾，2026-12-07）

- `pnpm audit --prod` 发现 1 High：`effect@3.20.0`（经 `prisma → @prisma/config` 引入，构建 / 迁移期 ReDoS）
- 修复：`pnpm.overrides` 定向 `effect@<=3.22.0 → 3.22.1`，只替换 1 个传递依赖；复查 `No known vulnerabilities found`
- 未升级 `next` 16.4.6 → 16.5.0（无安全公告，留给后续带回归的 minor 升级）
- 报告：`docs/architecture/phase3-security-audit-report.md`

### Verified（发布收尾，2026-12-07）

- 首次使用验收 11/12 PASS（全新环境、setup/登录、四领域记录、analytics、日/周复盘、JSON 导出、备份、临时库恢复）；真机 PWA 安装与真机断网 **MANUAL NOT RUN**
- 门禁全量复跑：lint / typecheck 通过、单测 266、集成 283、build 通过、E2E 58
- 报告：`docs/architecture/phase3-release-closure-report.md`、`docs/architecture/phase3-first-use-readiness.md`

### Notes

- 门禁基线（2026-12-07 复测，与 T39 计数一致）：`lint` 通过、`typecheck` 通过、单测 **266 / 25 文件**、集成 **283 / 23 文件**、E2E **58 例**、`build` 通过、`pnpm audit --prod` 0 漏洞
- **零 schema 变更、零 migration、无新增直接依赖**（仅 `effect` 传递依赖定向覆盖）；仍为 `init` + `riskScoreOverride` 两条迁移
- 已知限制：离线记录只在本机浏览器且仅支持新增快速记录；PWA 安装需 production 构建与 HTTPS；导入只允许空库、不是合并；备份口令丢失不可恢复；恢复要求先停服务；本机备份脚本不直接操作 Docker 命名卷

## [Unreleased] — 系统关闭入口

### Added

- 顶栏新增「关闭」按钮（`aria-label="关闭系统（停止本地服务）"`）：原生 `<dialog>` 二次确认，
  说清“停的是本地服务进程、数据保留、如何重启”；取消 / Esc / 点遮罩零请求；
  请求在途时禁止关窗，避免“以为取消了其实已经关了”
- `POST /api/system/shutdown`：owner 会话 + 同源校验 + 严格 body `{ confirmation: "shutdown" }`；
  返回 202 后延迟 800ms，先 `prisma.$disconnect()` 再 `process.exit(0)`，让浏览器能区分
  “正常关闭”与“服务崩溃”
- `src/modules/system/shutdown.ts`：可注入 `disconnect/exit/timer` 的关闭调度，单测不杀进程；
  断开数据库失败也保证退出
- `tests/unit/system-shutdown.test.ts`（7 例）：退出顺序、断库失败仍退出、默认 800ms、
  注入定时器只退出一次、body 空/错字面量/多余字段被拒
- `tests/e2e/shutdown.spec.ts`（3 例）：未登录 POST → 401 且健康检查仍 200、确认框文案与
  重启命令、取消与 Esc 均零请求；**刻意不点“确认关闭”**，避免拖垮共享 E2E 服务
- 真实关停手工验证（临时库 + 3410 端口）：202 → 约 2 秒内端口关闭、进程 exit 0、
  SQLite 文件保留（397,312 字节）；开发库 mtime 未变

### Notes

- 门禁基线（2026-12-06，含关闭入口）：单测 236 / 集成 266 / E2E 47；lint、typecheck、build 全通过
- **Docker 注意**：`restart: unless-stopped` 会在进程退出后重新拉起容器，容器部署请用
  `docker compose stop`；对话框与 README 均已写明
- 零 migration、零 schema 变更、零新增依赖

## [Unreleased] — Phase 2.1（Analytics & Insights）

### Added（A02–A07 数据分析中心）

- 新增独立 `/analytics` 页面：服务端组件直调 `analyticsService`，筛选状态全在 URL，
  `force-dynamic` + `requireOwner`，无新 HTTP 路由
- 区间：近 7 / 30 / 90 天与自定义（含首尾、最多 365 天）；日期边界只走 `@/lib/dates`，
  按 owner 时区生成 `[起始日 00:00, 结束日次日 00:00)` 的 UTC 半开区间；周分桶与周复盘同源
- 总体概览 9 个 KPI（活跃项目、完成/逾期任务、未关闭 RAID、工作日志条数、训练次数/分钟、
  学习记录数/分钟），每项标注“当前快照 / 区间事件”口径并可跳转明细
- 工作分析：项目状态分布（排除归档）、任务新建/完成周趋势（逾期不并入完成）、任务状态分布、
  里程碑三项计数、RAID 类型 / 状态 / 严重度（仅 RISK）/ 未关闭年龄分桶
- 健身分析：每周训练次数与每周训练时长分成两张图；训练类型次数/时长分列；力量容量
  `Σ(重量 × 次数)`（lb 换算 kg，缺重量或次数的组计入排除数）；身体指标按“类型 + 单位”独立成图
- 学习分析：每周学习时长与记录数分开；按目标分布（归档目标保留历史、未关联单列“未归属目标”）；
  目标状态分布；目标累计学习（全量历史，明确标注不受区间影响）
- 跨领域活动：只比较工作日志 / 训练 / 学习的**记录条数**，训练与学习时长各自单独成图；
  不绘制跨领域时间占比（工作日志无耗时字段）
- 可复用原生 SVG 图表：`CategoryBarChart`（分组柱）、`LineChart`（单指标折线）、
  `DistributionBars`（横向分布）、`ChartTable`（`<details>` 数据表）；全部带 `role="img"`
  可访问名称、单位、图例文字，零图表库依赖
- 空态三层区分：真实 0 显示 0；无趋势数据显示“暂无数据”并给录入引导；加载失败显示错误与重试
- 领域筛选（全部/工作/健身/学习）只切换展示分区，不改变日期区间；非法自定义区间给出中文警告并回落到默认 30 天
- 导航：桌面侧栏新增「数据分析」真链接；移动端不占用 5 个 Tab，从首页「今日健身与学习」区底部进入
- `tests/unit/analytics-rules.test.ts`（21 例）：区间预设/自定义/365 天上限、DST 23/25 小时、
  周起始日 0/1、跨年与闰日、时区切周、混合单位隔离、训练容量边界、RAID 年龄分桶边界
- `tests/integration/analytics-service.test.ts`（8 例）：临时 SQLite + 真实 migration，覆盖当前快照与
  区间事件、归档过滤、里程碑、RAID 严重度只算 RISK、kg/lb 身体指标、归档/未归属学习目标、
  空库全 0；期望值由独立构造数据计算，不拿被测服务自证
- `tests/e2e/phase2.1-analytics.spec.ts`（10 例）：未登录拦截、导航、默认 30 天、7/90/自定义、
  三领域真实数据、领域筛选与重置、空区间空态、非法区间回落、360/390/430 无横向溢出、首页 E3

### Added（A08 关闭 Phase 2 E3）

- 首页五个工作分区之后新增「今日健身与学习」区：今日训练（类型、时长）与今日学习
  （条数、分钟、关联目标）只汇总当天真实记录；无记录时轻量空态；不增加评分/计划/预测
- `dashboard-service` 增加 `personalToday`（与既有查询同批 `Promise.all`，只查当天半开区间）
- `tests/integration/dashboard-service.test.ts` 增加 E3 用例（今日 45 分钟训练、昨日训练不计、
  两段学习 25 + 15 分钟、目标标题与未关联目标）

### Changed（A09–A11）

- `nav-items.tsx`：`NavIconName` 增加 `analytics` 与柱状图图标，导航项插在「学习」与「复盘」之间；
  `MOBILE_TAB_KEYS` 未动
- `auth.spec.ts` 导航断言更新为 Phase 0–2.1 的 9 个真实链接
- README 移除 Phase 0 空壳描述，更新当前阶段、功能入口、门禁计数、已知限制与 Phase 3/4 路线图
- PRD 增加数据分析场景、导航项、页面清单、指标口径、Phase 2.1 范围与验收要求
- 验收清单新增 I 节（数据分析中心）并保留 E3 为可验收条目
- 新增 `docs/architecture/phase2.1-analytics-design.md` 与
  `docs/architecture/phase2.1-analytics-acceptance-report.md`
- `phase2-acceptance-report.md` 只在文末追加“E3 后续已关闭”说明，不改历史测试事实

### Notes

- **Phase 2.1 零 migration、零 schema 变更、零新增依赖**；`prisma/schema.prisma` 与
  `prisma/migrations/` 未改动
- 门禁基线（2026-12-06，Phase 2.1 收尾）：单测 229 / 集成 266 / E2E 44；lint、typecheck、build 全通过
- 不支持：工作时长/跨领域时间占比（`WorkLog` 无耗时字段）、项目健康度/完成率、综合评分、
  缺失数据插值或预测
- E2E 为 dev server + 系统 Chrome；曾出现 `/setup` 原生 GET 的 hydration 竞态，清理 `.next` 后全量通过，
  证据与重试记录见验收报告

## [Unreleased] — Phase 2

### Added（T25 / T26 健身）

- 健身服务与 API：训练会话 + 动作组（整体替换、`setOrder` 连续、动作库按名 upsert、
  训练快照 `exerciseNameSnapshot`）、复制到新日期、身体指标与趋势；7 条路由
- `/fitness` 与 `/fitness/metrics`：SessionForm / SetEditor（动态增删、组号重排）/
  MetricForm / TrendChart（原生 SVG，零图表依赖）、复制与删除二次确认；390px 首屏可完成录入

### Added（T27 / T28 学习）

- 学习服务与 API：目标状态机（9 条合法迁移、同状态 400）、学习记录、累计时长与记录数由服务端聚合、
  归档终态；`LEARNING_GOAL_STATUS_CHANGED` 审计在事务内直写；6 条路由 / 10 个端点
- `/learning`：目标列表用 `<ul>`（避免 DataTable 双份按钮）、状态动作按状态机派生、
  记一条学习（`newSessionGoalId` 预选）、记录删除二次确认、两个列表各自分页

### Added（T29 / T30 跨领域时间线）

- 时间线服务与 API：六类实时聚合、TASK 生效时间 = `dueAt ?? createdAt`、按 owner 时区切日、
  天分页 ≤31 天、单类截断 200 并在 `meta.truncatedWindowCounts` 给出**当前页窗口内**精确总数
- `/timeline`：按天分组的流式列表（不套 DataTable）、六类复选框 + 日期区间、天分页、截断提示、
  三态空态；筛选状态全在 URL，RSC 直调服务层

### Added（T31 / T32 复盘）

- 复盘服务与 API：日复盘 upsert 四文本框**三态语义**（未传=不变 / `""` 与全空白=落 `NULL` /
  其余原样保存）、8 项事实统计；周复盘按 `weekStartsOn` 切周、`factsJson` **服务端重算**
  （客户端伪造数字不入库）、非周首日写入 400；审计只记日期键，不抄正文
- `/review/daily` 与 `/review/weekly`：事实统计与「我的记录」分两个 region、只提交改过的字段、
  `role="status"` 已保存、日期/周导航走 URL、非法参数回落默认并提示

### Added（T33 收尾）

- 导航开放：健身 / 学习 / 复盘 / 时间线四项接真实路由（`NavIconName` + `ICON_CONTENT`
  穷尽映射补 `timeline`），侧栏不再有 `aria-disabled` 占位；删除"Phase 2 尚未实现"的过时脚注
- 新增 `/review` 索引页：复盘两个入口（此前 `/review` 会 404，周复盘无入口）
- `tests/e2e/phase2-personal.spec.ts`（10 例）：8 条验收链路 + 导航开放 + `0999` 年份下限抽查
- `tests/e2e/review-ui.spec.ts`（6 例）与 `tests/integration/review-qa-verify.test.ts`（14 例）：
  T31/T32 独立验证转长期回归（三态、分区、周键、审计不抄正文、伪造 factsJson 不入库、DST 日）
- `docs/architecture/phase2-acceptance-report.md`：D 节 8 条 PASS 8 / FAIL 0 / NOT RUN 0；
  E 节附录如实记录 E3（首页展示健身/学习）未实现

### Changed

- `tests/e2e/auth.spec.ts` 导航用例改为"已落地模块都是真链接"，逐项断言 8 个 `href` 且
  `aria-disabled` 计数为 0
- 复盘事实统计与我的记录视觉分区：`DailyFacts` / `WeeklyFacts` 用服务端重算值，不含评分与环比

### Notes

- **Phase 2 零 migration、零 schema 变更**；`prisma/schema.prisma` 与 `prisma/migrations/`
  自 T12 后未再改动
- 门禁基线（T33 提交）：单测 208 / 集成 257 / E2E 34，lint / typecheck / build 全通过
- 已知限制：首页尚未展示健身/学习当天记录（E3，见验收报告 K1）；学习记录「资源」字段
  无独立断言（K2）；有氧/骑行时长无专门 E2E（K3）

## [Unreleased] — Phase 1

### Added（T12）

- 领域公共层：`src/lib/pagination.ts`（`pageSize` 上限 100、strict query）、`ServiceContext`
  （owner 时区 + 可注入 Prisma / 时钟 / 审计写入器）、工作领域枚举与中文标签、共享 Zod 片段
- Project 垂直切片：`GET/POST /api/projects`、`GET/PATCH /api/projects/{id}`、
  `POST /api/projects/{id}/archive`；归档只改状态与 `archivedAt`，不级联子实体
- 审计动作补齐 Phase 1 全部 9 项（T12 使用 `PROJECT_STATUS_CHANGED` / `PROJECT_ARCHIVED`；
  当时 `AUDIT_ACTIONS` 合计 14 条 = 5 条 Phase 0 认证动作 + 9 条 Phase 1 业务动作；
  T24 增加 `CAPTURE_DELETED` 后为 15 条，测试断言同步为 `5 + 10`）
- 客户端请求扩展 `getJson<T>()` / `deleteJson()`；分页 `meta` 可直接读取；
  401 文案按请求方法区分（登录失败 vs 会话失效），**不新增错误码**

### Changed（T12，数据库）

- **additive migration** `20261202103929_add_raid_risk_score_override`：
  `RaidItem` 增加可空列 `riskScoreOverride Int?`，用于 PRD §5.3.4 要求的人工评分覆盖。
  仅 `ALTER TABLE ADD COLUMN`，未 reset、未删表、未改其它字段；表数仍为 19。

### Added（T13）

- 通用 UI：`DataTable`（桌面表格 / 移动卡片 / 分页 footer）、`FilterBar`（筛选写回 URL）、
  `PageHeader`；不引入 TanStack Table
- `/work/projects`：项目列表（状态 / 阶段 / 客户 / 关键词筛选、分页）、新建项目表单、
  空态「暂无项目」；`/work/projects/{id}` 概览 / 任务 / 里程碑 / RAID / 工作日志五标签页，
  各分区只展示真实数据，无数据时显示各自空态
- 工作模块二级导航 `work-nav.tsx`；一级导航「工作」开放为 `/work/projects`，
  快速记录与健身 / 学习 / 复盘仍为 `aria-disabled`，未实现提示改为「Phase 2 提供」

### Added（T14）

- 三组任务规则纯函数：`task-status`（BLOCKED 直连 DONE 拒绝、重开清空 `completedAt`）、
  `task-overdue`（UTC 时刻严格比较 + owner 时区「今天到期」、DST 与跨午夜）、
  `task-parent`（只一层子任务、自引用 / 环 / 归档父拒绝）
- `endOfLocalDayUtc()`：`YYYY-MM-DD` → 当地 23:59:59.999 的 UTC 时刻
- Task 服务与 API：`GET/POST /api/tasks`、`GET/PATCH /api/tasks/{id}`、
  `POST /api/tasks/{id}/status`（唯一状态入口）、`POST /api/tasks/{id}/archive`；
  `view=today/week/all` 按 owner 时区与周起始日计算；状态变化写审计与 ActivityEvent
- 37 例纯函数单测 + 14 例服务集成测试

### Added（T15）

- `/work/tasks`：今天 / 本周 / 全部三视图通过 URL query 切换，链接可分享；
  筛选、分页、新建任务表单（可选日期 / 项目 / 一层父任务）
- `DataTable` / `FilterBar` / `PageHeader` 复用；`TaskRow`（状态下拉改完 `router.refresh()`，
  完成时间按 owner 时区显示）、`TaskStatusBadge`、`OverdueMark`（红色文字 + 「逾期」字样 + 图标）、
  `TaskViewTabs`；子任务在父行下方缩进并带文字标识
- 工作二级导航开放「任务」；里程碑 / RAID / 工作日志仍为 `aria-disabled`

### Added（T16）

- Milestone 服务与 API：`GET/POST /api/milestones`、`GET/PATCH /api/milestones/{id}`、
  `POST /api/milestones/{id}/complete`；`plannedAt` / `forecastAt` / `completedAt` 三日期独立，
  日期变更与达成各写审计；归档项目创建里程碑返回 409
- 8 例里程碑集成测试证明三日期独立性

### Added（T17）

- RAID 服务与 API：`GET/POST /api/raid`、`GET/PATCH /api/raid/{id}`、`POST /api/raid/{id}/close`；
  四类记录、类型/状态/严重度/项目/关键词筛选；close 必带 closureNote 并写两条审计
- 风险评分纯函数：仅 RISK 评分（`severity × likelihood`），其余三类一律 null；
  落实 `riskScoreOverride Int?` —— 有覆盖时以它作为最终分，`basis` 写「人工调整」并保留 `formulaScore` 对照
- 12 例评分单测 + 9 例 RAID 集成测试

### Added（T18）

- WorkLog 服务与 API：`GET/POST /api/work-logs`、`GET/PATCH /api/work-logs/{id}`；
  `fromLocalDate` / `toLocalDate` 按 owner 时区换算成半开区间再查 `occurredAt`，
  另支持项目 / 分类 / 关键词筛选与分页；DTO 一并给出 `occurredLocalDate`
- **不提供 DELETE 端点**（`WorkLog` 表无 `archivedAt`，冲突 C4），UI 也只给编辑入口
- 6 例集成测试，覆盖时区区间边界与筛选组合

### Added（T19）

- 三个新页面：`/work/milestones`、`/work/raid`、`/work/work-logs`，
  各自「筛选条 + DataTable + 新建表单」结构，与 T15 的 tasks 页同一套写法
- 组件：`MilestoneForm` / `MilestoneRow` / `RaidForm` / `RaidRow` / `RaidTypeBadge` /
  `RiskScoreBadge` / `WorkLogForm` / `WorkLogRow`
- 项目详情页五标签页（概览 / 任务 / 里程碑 / RAID / 工作日志）全部接真实服务，
  每个子列表最多 5 条并附「查看完整列表」链接；无数据显示各自空态
- 里程碑计划 / 预测 / 实际三日期同屏三列，空值显示 `—`；改预测的提示原文是
  「预测日期已更新，计划日期未变」（把"没动计划"做成可见事实）
- RAID 只有 RISK 显示评分与依据（`<details>` 展开），其余三类一律 `—`；关闭必须填说明

### Added（T20）

- 全新模块 `src/modules/capture/`：`schemas.ts`（五领域 + 5000 字上限 + 转换目标）、
  `dto.ts`、`rules/idempotency.ts`
- QuickCapture 服务与 API：`POST /api/captures`（新手输 `clientCaptureId` 幂等）、
  `GET /api/captures`、`GET/PATCH /api/captures/{id}`（编辑 / 归档，PATCH 不接受
  `clientCaptureId`）；`rawText` 逐字保存，不裁剪不转义
- **幂等靠唯一索引兜底**：同一 `clientCaptureId` 重复提交只落一行，第二次返回
  200 + `created:false`；并发两次也不产生重复（捕获 P2002 后转查既有记录）
- 9 例集成测试（含并发重复提交）

### Added（T21）

- `/capture`：原文输入自动聚焦，390px 视口单屏可见「原文 + 领域 + 保存」；
  保存后文案是「**已保存**」而不是「待同步」（离线队列属 Phase 3）
- `/inbox`：收件箱列表（桌面表格 / 移动卡片），按领域 / 状态 / 关键词筛选
- 一级导航开放「快速记录」；健身 / 学习 / 复盘仍为 `aria-disabled`

### Added（T22）

- Capture 转换确认流：`POST /api/captures/{id}/convert`（成功 201），
  响应 `{capture, target, entityType, entityId}`；`entityType` 与审计 / ActivityEvent 同源
- 三种目标（WorkLog / Task / RAID）各转一次；目标实体的 `sourceCaptureId` 由**服务端注入**
- **单事务 + 条件更新抢锁**：`updateMany where status IN (DRAFT,PENDING_TRIAGE)`，
  `count === 0` → 409「该记录已转换」；不做"先查再写"
- `CAPTURE_CONVERTED` 审计在**同一事务内**直写 `tx.auditEvent`，`afterJson` 只含
  `{target, entityId}`（不含原文）；`ActivityEvent` 同样随事务提交
- 外键失败（`projectId` / `relatedTaskId` / `relatedMilestoneId` 指向不存在的记录）
  翻译成 `400 VALIDATION_FAILED` + `details.fieldErrors`，不是 500，且事务整体回滚
- UI：`ConvertDialog`（原生 `<dialog>`，原文只读、关闭不发请求、409 提示「该记录已转换」）
  + `conversion-forms.tsx` 三个最小表单
- 14 例集成测试：单事务、重复转换 409、payload 回滚、外键 → 400 且四条不变式成立

### Added（T23）

- 首页接真实数据：`src/server/services/dashboard-service.ts` 的 `getToday(ctx)`、
  `GET /api/dashboard/today`，五个分区（今日任务 / 逾期任务 / 近期里程碑 / 需关注 RAID /
  最近工作日志）每条最多 10 条，`counts` 用独立 `count()` 保证准确；**8 条语句并发发出**
- 新增纯函数模块 `src/modules/work/rules/raid-attention.ts`：需关注 = 未终结且
  「高风险（评分 HIGH/CRITICAL）」或「目标解决日已过」或「无责任方」；
  数据库条件与页面徽章共用同一套阈值，避免首页"列表里有、原因说不出"
- `/dashboard` 五个分区全部真实渲染，空分区显示 `EmptyState`「暂无记录」；
  **不出现任何评分 / 健康度 / 完成率 / 进度条**
- 工作日志行增加「来自快速记录」来源链接（回到 `/inbox`，原文可追溯）
- 新增 `tests/unit/raid-attention.test.ts`（9 例）、`tests/integration/dashboard-service.test.ts`
  （5 例）、`tests/e2e/phase1-work.spec.ts`（施工图 §8.3 的八条链路）
- 产出 `docs/architecture/phase1-acceptance-report.md`：逐条对应 04 号文档 B/C 两节，
  状态只用 PASS / FAIL / NOT RUN

### Fixed（T23）

- 首页「需关注 RAID」的排序改为「目标解决日升序、**NULL 最后**」。SQLite 默认把 NULL 排最前，
  而「无目标日」正是常见的入选原因；不写 `nulls: "last"` 时，一条目标日已过的逾期高风险
  会被 10 条无日期条目挤出前 10——恰好挤掉最该被看见的那条
- 补回归集成测试：11 条无目标日 + 1 条目标日已过 → 后者仍排第一，`counts` 仍为 12（改前该用例失败）

### Added（T24，B7 收口）

- `DELETE /api/captures/{id}` → `captureService.remove`：单事务内删除记录 + 写
  `CAPTURE_DELETED` 审计。**只删 Capture 本身**，`Task` / `RaidItem` / `WorkLog` 的
  `sourceCaptureId` 由 `onDelete: SetNull` 置空，已生成的工作成果不连带删除；
  返回值 `{ id, detached: { tasks, raidItems, workLogs } }` 告知解除了多少条来源链接
- 审计 `beforeJson` 只含 `{ domain, status, detached }`，**不抄原文**——用户想销毁的内容
  不该在审计表里留副本
- 收件箱新增 `DeleteCaptureButton`（原生 `<dialog>` 二次确认）：取消 / Esc / 点遮罩零请求，
  提交中禁止关窗；确认页写明"派生记录会保留"
- `Button` 增加 `danger` 变体（仅用于不可逆操作的确认按钮）
- `AUDIT_ACTIONS` 由 14 条增至 **15 条**（= 5 条 Phase 0 + 10 条 Phase 1）
- 集成测试 3 例（删除后消失且审计不含原文 / 已转换记录删除后 WorkLog 保留但来源置空 /
  不存在抛 404 且不留审计）；E2E 新增链路 9（取消不删 → 确认后消失）

## [0.1.0] — 2026-12-02

**Phase 0 — 工程底座。** 本版本不含任何业务功能（无任务、无记录、无统计、无 AI）。
目标是把认证、数据层、时间处理、部署与质量门禁做扎实，让 Phase 1 的业务模块可以直接往上叠。

### Added

**工程与工具链（T01）**

- Next.js 16.4.6（App Router / Turbopack）+ React 19.3.1 + TypeScript 5.9.3 + Tailwind CSS 4.3.5，
  全部依赖锁定精确版本（`.npmrc` `save-exact=true`）
- ESLint flat config（next core-web-vitals + typescript + prettier 兼容）、Prettier、
  Vitest（单元 / 集成双配置）、Playwright E2E
- `pnpm verify`（lint → typecheck → test → test:integration → build）作为唯一提交门禁

**数据层（T02 / T03）**

- Prisma 7.10.1 + SQLite：`prisma/schema.prisma`（19 张表）、`prisma.config.ts`、首个 migration、
  Prisma 单例（driver adapter）、`src/lib/env.ts` 启动期 fail-fast、`scripts/db-check.ts`
- 错误模型：`ErrorCode` → HTTP 状态映射、`AppError` 工厂、`{data,meta}` / `{code,message,details}`
  统一响应体、`redact()` 脱敏、结构化 JSON 行日志、`createRouteHandler` 作为唯一 catch 点

**认证闭环（T04 / T05 / T06）**

- Argon2id 密码哈希、43 字符高熵会话 token（DB 只存 HMAC-SHA256 摘要）、
  滑动 7 天 / 绝对 30 天会话、owner 与 session 仓储、`authService` 用例编排、审计骨架
- `/api/auth/{setup,login,logout,session,change-password}`；登录限速（`auth_throttle`，
  10 分钟 5 次 → 锁 15 分钟）、Origin 同源校验、`withOwner` 鉴权包装
- 页面：`/setup`（初始化后永久 404）、`/login`、受保护路由组 + `proxy.ts` 乐观重定向
- 单用户约束：`owner_account.singletonKey` 唯一索引，第二次 setup 返回 409 `SETUP_CLOSED`

**应用壳与页面（T07 / T08）**

- 桌面左导航（`md` 以上，`w-60`）+ 移动底部 5 项 Tab（`md` 以下），`<main>` 预留
  `calc(5rem + safe-area-inset-bottom)` 内边距
- 导航诚实性：未实现模块渲染为 `<span aria-disabled="true">` + 「Phase 1」标注，**不是链接**
- 基础控件：Button / Input / Select / Field / Card / EmptyState / StatusBadge / Spinner
  （触控目标均 ≥44px，状态用颜色 + 文字双编码）
- `/dashboard` 真实空状态（无任何评分 / 健康度 / 完成率 / 假进度条）
- `/settings` 可编辑偏好：时区、周起始日、语言、主题（`GET` / `PATCH /api/settings`）
- `src/lib/dates`：`toLocalDate` / `addLocalDays` / `diffLocalDays` / `localDayRange` /
  `localWeekRange` / `localMonthRange` / `formatInTimeZone` / `isValidTimeZone` / `listTimeZones`；
  只用 `Intl` + `Date`，不引日期库；`localDayRange` 用半开区间（次日零点），DST 日正确得到 23h / 25h
- 33 例日期单测覆盖 DST 跨越、跨午夜、跨月跨年、闰年、时区校验

**运维与部署（T09 / T10 / T11）**

- `/api/health` 真实探活（`SELECT 1`），返回 `{status, db, version}`；
  DB 不可用 → 503 且不泄露 SQL / 连接串 / 堆栈
- `error.tsx` / `global-error.tsx` / `not-found.tsx`，均不向用户展示堆栈
- Docker 多阶段构建（deps → builder → migrator → runner），standalone 产物，非 root 运行，`HEALTHCHECK`
- `compose.yaml`：`migrate` 一次性服务 + `app`，命名卷持久化 `personal-os.db` / `uploads/` / `backups/`
- `scripts/verify-docker.sh`：容器重建后数据仍在、setup 保持关闭、未设 `AUTH_SECRET` 时启动失败
- Playwright E2E（8 例）：setup → dashboard → logout → 错误密码 → 正确密码 → setup 404

### Security

- CSRF：`SameSite=Lax` + 所有非 GET/HEAD 请求校验 `Origin`（缺失退化 `Referer`，两者都缺 → 403）
- 生产环境 Cookie 强制 `Secure`（`NODE_ENV=production` 或 `APP_URL` 为 https，localhost 例外）
- 登录限速：10 分钟内 5 次失败 → 锁定 15 分钟 → 429 + `Retry-After`
- 用户枚举防护：账号不存在时也执行一次哑 Argon2 校验，响应时间不因账号存在与否而显著不同
- 改密后撤销该 owner 的全部其它会话，当前会话保留
- 环境变量启动期 fail-fast（`instrumentation.ts`），缺失 / 非法直接 `process.exit(1)`，
  不会带着坏配置对外服务
- 日志脱敏：`password` / `passwordHash` / `token` / `authorization` / `cookie` / `secret` 一律 `[REDACTED]`
- 错误响应永不包含 stack / SQL / 连接串；生产环境 RSC 错误只暴露 `digest`
- Docker 镜像内不含 `AUTH_SECRET` / `DATABASE_URL` 环境变量，也不含 `.env`
  （builder 的占位值不进入 runner 阶段）

### Known limitations

- `AUTH_SECRET` 非法时 Next 仍会先打印 `✓ Ready` 再退出（框架内部顺序：`start-server.js`
  在加载配置前就打印 Ready 并 `listen`）。能保证的是**进程退出码 1，且任何请求都拿不到 200**
- 主题偏好已入库但不生效，界面配色切换属 Phase 1
- 修改密码无页面入口（API 已就绪）
- 登录限速依赖 `X-Forwarded-For`，反代必须覆写该头，否则可被伪造绕过
- 无业务功能、无 AI、无 PWA / 离线能力、无导入导出（均为 Phase 1+）
- `migrate` 镜像约 1.12 GB（保留完整 `node_modules` 以运行 prisma CLI），`app` 镜像 238 MB
- 删除路由后 `pnpm typecheck` 可能报错（`.next/dev/types/validator.ts` 残留引用），
  执行 `rm -rf .next/dev` 即可

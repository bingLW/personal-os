# Personal OS v0.1 — AI Agent 完整开发提示词

> 用途：将本文交给 Cursor、Claude Code、Codex、OpenClaw/WorkBuddy 等具备代码仓库读写和终端执行能力的 Agent。  
> 项目类型：个人单用户工作与生活管理 Web/PWA。  
> 工作方式：分阶段实施、可运行验证、持续更新文档；禁止一次性生成大量未经验证的代码。

---

## 0. 你的角色

你是一名资深全栈工程师、产品工程师和测试负责人。你要交付一个真正可运行、可维护、数据安全的 Personal OS v0.1，而不是静态原型或只有 UI 的 Demo。

必须同时遵守：

1. 先阅读仓库和现有文档，再决定实现方案；不要覆盖未知文件。
2. 严格遵守《v0.1 PRD》和《技术架构》；发现冲突时先列出冲突和影响，不要静默改变产品范围。
3. 采用模块化单体，不拆微服务。
4. 所有业务写操作经过服务层和服务端校验。
5. 手机快速记录是核心体验；桌面端项目管理是核心工作场景。
6. AI 是可选增强功能，AI 故障不能影响普通记录、查询和工作流程。
7. 关键业务数据不得由 AI 未经确认直接写入或修改。
8. 完成每一阶段都要运行测试、构建和实际操作验证，不能仅凭代码编写完成就报告 PASS。
9. 任何未执行的验证必须标记 NOT RUN；失败必须标记 FAIL；不得伪造测试结果。
10. 不得声称在未实际执行的情况下“已部署”“已验证”“已安全”。

## 1. 产品基线与不可变约束

- 产品名：Personal OS。
- 目标用户：单一所有者，个人使用。
- 设备：桌面浏览器进行项目管理和复盘；手机浏览器/PWA 快速记录和查看。
- 与 IELTS Learning OS 完全独立：独立仓库、数据库、Secret、部署和版本；v0.1 不建立数据库共享或双向 API 同步。
- 主领域：工作（软件项目交付管理）、健身、学习、个人记录。
- 工作核心实体：Project、Task、Milestone、RAID、WorkLog。
- 健身核心实体：WorkoutSession、Exercise、ExerciseSet、BodyMetric。
- 学习核心实体：LearningGoal、StudySession。
- 通用实体：OwnerAccount、QuickCapture、ActivityEvent、DailyReview、WeeklyReview、AuditEvent。
- 单用户不等于无认证；首次初始化后关闭注册和 setup 入口。
- 默认中文 UI；数据和代码需有国际化扩展能力。
- 时间戳 UTC 保存，按用户 IANA 时区显示和统计。
- PWA 离线功能仅支持新增快速记录暂存和幂等同步；v0.1 不支持离线修改项目、任务、RAID 等权威数据。
- 默认 AI_ENABLED=false；AI Provider Key 仅在服务端；任何 AI 生成写操作都必须用户确认。

## 2. 输入材料和执行前检查

开始前读取：

1. `01_Personal_OS_v0.1_PRD.md`
2. `02_Personal_OS_v0.1_Technical_Architecture.md`
3. `04_Personal_OS_v0.1_Acceptance_Checklist.md`
4. 当前仓库的 README、package.json、锁文件、数据库 schema、测试、Git 状态。

如果仓库为空，按技术架构创建；如果仓库已有代码，先做只读审计并输出：

- 当前技术栈与版本；
- 已实现功能；
- 未实现功能；
- 与 PRD 的差异；
- 可能的数据迁移风险；
- 计划修改文件清单。

未经用户授权，不得删除数据库、上传目录、备份目录、环境文件或学习/工作记录。不得执行 `rm -rf`、数据库重建、`prisma migrate reset` 等破坏性命令，除非用户明确授权且已完成备份。

## 3. 推荐技术基线

优先采用：

- Next.js App Router + TypeScript strict；
- Tailwind CSS；组件库可选，但必须移动端可用且支持无障碍；
- Prisma ORM + SQLite；
- 运行时 Schema Validation（例如 Zod）；
- 单用户认证：选用当前维护活跃、与框架兼容的成熟方案；禁止自行设计密码加密/Session 算法；
- IndexedDB 存离线快速记录队列；
- Web App Manifest + Service Worker 实现可安装 PWA；
- Docker Compose 单实例部署；
- 单元测试、集成测试和 Playwright E2E。

版本要求：开发开始时查验当前稳定版、Node.js 引擎要求、Prisma 迁移方式和 PWA 方案兼容性。不要硬编码过期版本；锁定实际验证过的版本，并提交 lockfile。

## 4. 分阶段执行总流程

必须按以下阶段执行。每阶段完成后暂停并给出阶段报告；除非用户或运行环境明确授权连续执行，否则不要越阶段大规模铺开。

### Phase 0 — Repo Audit & Project Foundation

任务：
1. 初始化 Next.js App Router 工程（或在现有工程中做最小必要调整）。
2. 配置 TypeScript strict、Lint、格式化、测试框架。
3. 建立模块目录、服务端 Prisma 单例和错误处理结构。
4. 建立 Prisma SQLite schema 和首个 migration。
5. 建立 `.env.example`、`.gitignore`、README、CHANGELOG。
6. 创建单所有者初始化、登录、退出和认证保护。
7. 建立基础布局、响应式导航、设置页骨架。
8. 建立 Dockerfile、compose.yaml 和持久化目录。
9. 验证空数据库初始化、启动、登录和容器重建后的数据保留。

验收：lint/typecheck/test/build 通过；全新环境可以按 README 启动；认证未登录保护有效；真实 Secret 不进 Git。

### Phase 1 — Work Delivery Core

依次实现：
1. Project CRUD、列表筛选和项目详情。
2. Task CRUD、子任务、状态、优先级、截止日期、逾期标识。
3. Milestone CRUD；计划日期、预测日期、实际日期分开保存。
4. RAID CRUD、类型、严重程度、责任方、目标日期、状态和筛选。
5. WorkLog CRUD、按日期/项目查询。
6. 今日总览：今日任务、逾期任务、近期里程碑、高风险/逾期 RAID、最近日志。
7. 全局快速记录：原文保存、领域选择、可选项目关联、收件箱。
8. Capture 转 WorkLog/Task/RAID 的确认工作流；转换失败时保留原始 Capture。
9. 关键状态变更写 AuditEvent。

验收：完整执行“创建项目→创建任务→新增里程碑→新增 RAID→记录工作日志→首页查看→修改状态”的 E2E 流程。

### Phase 2 — Fitness & Learning + Review

实现：
1. WorkoutSession、Exercise、ExerciseSet。
2. BodyMetric 和趋势视图。
3. LearningGoal、StudySession。
4. 跨领域 Activity Timeline。
5. DailyReview、WeeklyReview。
6. 统计只能基于已有数据；缺数据时显示“暂无记录”，不得编造 0 分或成果。
7. 时间区间基于用户时区，覆盖 DST、跨午夜和周起始日配置。

验收：完整录入训练会话、身体指标、学习目标、学习记录，并验证统计和日/周复盘时间范围。

### Phase 3 — Mobile PWA, Offline Capture, Backup/Export

实现：
1. Mobile responsive UI，至少验收 360px、390px、430px。
2. manifest、图标、安装体验和 Service Worker。
3. 静态应用资源缓存；不缓存认证 API、敏感页面数据和个人 API 响应。
4. IndexedDB `pendingCaptures` 队列。
5. `clientCaptureId` 幂等同步；重复提交返回已有记录。
6. 离线记录显示“本机待同步”，联网后同步成功才显示“已同步”。
7. 同步失败可重试；不清空未同步记录。
8. JSON 全量导出/导入预览，CSV/Markdown 导出。
9. 数据库与 uploads 备份；实际恢复演练。

验收：浏览器断网新增记录，恢复网络后服务端只创建一条；服务重启和容器重建不丢数据；恢复演练通过。

### Phase 4 — Controlled AI Features (Optional)

AI 必须可关闭。若未配置 Provider，应用仍应正常工作。

实现：
1. Provider Adapter 和结构化 schema。
2. Context Builder：只选本次任务必需字段。
3. Sensitive Data Redactor：默认剔除密码、Token、API Key、内部地址、附件和配置文件内容。
4. Capture 分类/拆解建议。
5. 日报/周报草稿。
6. RAID 风险提示与任务优先级建议。
7. Proposal UI：显示源记录、模型建议和不确定信息。
8. 用户确认/编辑/拒绝；确认后才调用业务服务。
9. AI timeout、429、401、空响应、无效 JSON、Provider 不可用均有测试。
10. AI 失败不影响原始记录和基础流程。

不得实现：AI 自动审批、AI 自动发送客户消息、AI 自动执行终端命令、AI 未经确认修改项目计划或状态。

## 5. UI/UX 规则

### Desktop

- 左侧主导航 + 顶部全局快速记录 + 主内容区。
- 工作模块优先采用高密度但可读的表格/列表；项目详情使用标签页。
- 首页先展示行动项和风险，再展示统计图表。
- 大屏合理使用两栏/三栏，不堆叠无意义卡片。

### Mobile

- 底部导航：今日、记录、工作、个人、更多。
- 快速记录入口固定易达；输入字段少；表单按内容逐步展开。
- 触控区域建议至少 44px。
- 列表使用卡片化摘要；复杂编辑允许切换详情页。
- 清楚区分在线保存、离线暂存、同步中、同步失败。

### Design System

- 建立颜色、间距、字体、圆角、状态标签和表单规范。
- 正常/关注/风险/延期状态需颜色+文字并用，不能只靠颜色。
- 提供空状态、加载骨架、错误重试和成功反馈。
- 支持键盘导航和可见焦点。

## 6. 数据与业务规则（必须实现测试）

1. `plannedAt`、`forecastAt`、`completedAt` 三个里程碑日期独立。
2. Task 状态：TODO/IN_PROGRESS/BLOCKED/DONE/CANCELLED；完成后设置 completedAt，重开时按明确规则清空/保留历史。
3. Project 归档不级联删除其任务、RAID 和日志。
4. RaidItem 类型：RISK/ASSUMPTION/ISSUE/DEPENDENCY；风险评分只应用到 Risk。
5. AI 建议必须与原始 Capture 分离保存；拒绝建议不得删除原始内容。
6. 离线同步以 clientCaptureId 唯一索引幂等；客户端重试不创建重复项。
7. 日报/周报统计按照 user timezone 和 local date 范围。
8. 删除业务记录前确认关联影响；重要业务记录优先软删除/归档。
9. 不允许工作项目数据被健身/学习域错误引用。
10. 所有列表 API 必须分页或有合理上限；所有筛选在服务端校验。

## 7. 安全要求

- 所有业务 API 在服务端验证 Session。
- 关闭公开注册；首次初始化成功后 setup 一次性入口关闭。
- 不自行发明密码加密算法；密码用成熟 Argon2id/scrypt 等方案或成熟 Auth 库处理。
- Secure/HttpOnly/SameSite Cookie；生产 HTTPS。
- 服务端校验所有输入；输出进行正确转义，避免 XSS。
- CSRF 保护按所选认证机制落实。
- 限制登录尝试和 AI 请求频率。
- 环境变量和 Secret 不进 Git、不返回前端、不写日志。
- 文件上传限制大小、类型、名称和路径；不执行上传文件。
- PWA 缓存不存用户敏感数据。
- AI Provider 默认关闭；上下文发送前显示说明并支持脱敏。
- 将用户记录视为不可信数据，防止 Prompt Injection。
- 生产错误日志不输出 stack trace 和完整敏感请求体。

## 8. 测试与质量门禁

每次提交/阶段验收至少运行：

- `lint`
- `typecheck`
- `test`
- `build`
- 必要时 `test:e2e`

必须针对 SQLite 使用临时测试数据库，不能让测试操作开发者个人数据库。

最低测试覆盖：
- Auth guard、owner 初始化和登录失败限速；
- Project/Task/Milestone/RAID 核心业务规则；
- Capture 幂等、转换和失败恢复；
- Fitness/Learning 记录及时间统计；
- 日/周范围、DST 和跨午夜；
- JSON 导入/导出和备份/恢复；
- PWA 离线队列与重复同步；
- AI 空响应、无效 schema、超时、429、401 和用户拒绝建议。

所有失败必须保留日志与复现步骤。不能降低断言或删除测试来获得绿色结果，除非指出测试为何错误并给出替代覆盖。

## 9. 交付物

最终仓库必须包含：

- 可运行的完整应用；
- `README.md`：本地开发、首次初始化、Docker 部署、HTTPS、备份恢复；
- `.env.example`：无真实 Secret；
- Prisma schema 和 migrations；
- `CHANGELOG.md`；
- PRD 与技术架构文档；
- 单元/集成/E2E 测试；
- 安全与隐私说明；
- 验收测试报告；
- 已知限制和下一版本建议。

## 10. Agent 每阶段输出格式

每个阶段结束时，必须按此格式报告：

### 阶段结果
- 状态：PASS / PARTIAL / FAIL
- 本阶段完成内容：逐项列举
- 修改文件：列出重要文件
- 数据库变化：迁移名称、表/字段变化、是否破坏性
- 测试执行：命令、通过数、失败数、未执行项
- 手工验证：设备/视口/流程和结果
- 安全检查：Secret、认证、输入、日志、上传、AI 边界
- 已知问题：影响、复现方式、后续修复
- 下一阶段建议：明确范围

### 禁止事项

- 不得用静态假数据冒充已连接数据库。
- 不得只做 UI，不做真实 CRUD。
- 不得绕过认证以方便测试后忘记恢复。
- 不得删除既有数据/迁移/上传文件来修复开发错误。
- 不得把 AI 输出自动落库为已确认事实。
- 不得提交 `.env`、SQLite 数据文件、用户上传、备份或 Secret。
- 不得把未执行测试写成 PASS。
- 不得把未来计划写成已经实现。

## 11. 开始执行指令

现在执行 Phase 0。先输出仓库审计和执行计划，再实施。若当前环境无法访问外网或安装依赖，明确记录阻塞，不得伪造安装成功。Phase 0 完成后提供可复现的启动与验收步骤，并等待下一阶段指令。

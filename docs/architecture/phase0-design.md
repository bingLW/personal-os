# Personal OS v0.1 — Phase 0 工程底座设计方案

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0 |
| 编写人 | 架构师 高见远（software-architect） |
| 读者 | 工程师（寇豆码） |
| 状态 | 待实施（工程师照此执行，无需再做技术选型决策） |
| 版本查证时间 | 2026-12-01，全部版本号经 `npm view` 与官方文档核对 |
| 上游文档 | `docs/product/01_PRD.md`、`02_Technical_Architecture.md`、`03_AI_Agent_Development_Prompt.md`、`04_Acceptance_Checklist.md` |

---

## 0. 边界声明

### 0.1 本文档覆盖范围

严格限定 **Phase 0 — 工程底座**，即 03 号文档 Phase 0 的 9 项任务 + 04 号文档 A 节验收项：

1. Next.js App Router 工程初始化
2. TypeScript strict / Lint / 格式化 / 测试框架
3. 模块目录、Prisma 服务端单例、错误处理结构
4. Prisma SQLite schema + 首个 migration（含全部实体，但不写业务代码）
5. `.env.example` / `.gitignore` / README / CHANGELOG
6. 单所有者初始化、登录、退出、认证保护
7. 基础布局、响应式导航、设置页骨架
8. Dockerfile、compose.yaml、持久化目录
9. 空库初始化 → 启动 → 登录 → 容器重建后数据保留的验证

### 0.2 明确不做（本阶段禁止实现）

- Project / Task / Milestone / RAID / WorkLog / QuickCapture 的 CRUD 页面与 API
- 健身、学习、复盘、时间线
- PWA / Service Worker / IndexedDB 离线队列
- AI Provider Adapter
- JSON 导入导出、备份恢复脚本
- CI 流水线（见 §8.4 取舍说明）

数据库表结构可以先建（本文档 §3 已给出全部实体），但**不写任何业务服务与业务 UI**。

### 0.3 与 02 号文档的关系

本文档是 02 号文档的「落地实现版」。02 号文档写的是方向与原则，本文档写的是**确切版本、确切文件、确切签名**。凡两者不一致处，以本文档 §13「差异与冲突登记」为准，且 §13 已逐条说明原因，不做静默修改。

---

## 1. 技术栈定版

### 1.1 版本策略：**精确锁版本（不用 `^`、不用 `latest`）**

`package.json` 中所有依赖写**精确版本号**（如 `"next": "16.4.6"`），并提交 `pnpm-lock.yaml`。

理由：

1. **本项目只有一个使用者，没有"灰度升级"需求**，工程确定性价值远高于自动获得小版本更新。
2. **已实测到 `latest` 是陷阱**（见 §1.3 风险 1）：`prisma@latest` 当前解析到 `8.0.0-rc.36`（RC 版本被发到了 latest tag），`typescript@latest` 是 `7.0.2`（原生新编译器，`typescript-eslint` 尚不支持）。任何用 `latest` 或 `^` 的写法都会在下次 `install` 时把工程带进不可用状态。
3. 升级策略：**按批次显式升级**——一次性改版本号 → 跑 `pnpm verify` → 人工验证登录与建库 → 提交。禁止逐个包自动升级。

### 1.2 定版清单

| 类别 | 包 | 锁定版本 | 用途 / 说明 |
|---|---|---|---|
| 框架 | `next` | `16.4.6` | App Router、Route Handlers、standalone 输出 |
| | `react` | `19.3.1` | Next 16 peer 要求 `^19.0.0` |
| | `react-dom` | `19.3.1` | 同上 |
| 语言 | `typescript` | `5.9.3` | **不用 7.0.2**，见 §1.3 风险 2 |
| | `@types/node` | `22.20.7` | 对齐运行时 Node 22 |
| | `@types/react` | `19.3.3` | |
| | `@types/react-dom` | `19.3.0` | |
| 样式 | `tailwindcss` | `4.3.5` | v4，CSS-first 配置，无 `tailwind.config.ts` |
| | `@tailwindcss/postcss` | `4.3.5` | v4 的 PostCSS 插件 |
| 数据 | `prisma`（CLI） | `7.10.1` | **必须显式写 7.x**，见 §1.3 风险 1 |
| | `@prisma/client` | `7.10.1` | 与 CLI 严格同版本 |
| | `@prisma/adapter-better-sqlite3` | `7.10.1` | Prisma 7 **强制要求** driver adapter；它自带 `better-sqlite3@^12.6.0` 作为依赖 |
| 校验 | `zod` | `4.6.7` | 服务端输入校验、环境变量校验、DTO |
| 认证 | `@node-rs/argon2` | `2.2.2` | Argon2id 密码哈希（Rust 实现，含 macOS arm64 预编译包） |
| | `server-only` | `0.0.1` | 编译期阻断服务端模块被打进客户端 bundle |
| 测试 | `vitest` | `5.1.2` | 单元 + 集成测试 |
| | `vite` | `8.4.0` | vitest 的 peer 依赖，需显式安装 |
| | `vite-tsconfig-paths` | `6.1.1` | 让 vitest 认识 `@/*` 别名 |
| | `@playwright/test` | `1.65.1` | E2E |
| Lint/格式 | `eslint` | `10.16.0` | flat config；要求 Node `^22.13`（本项目 22.22.2 ✓） |
| | `eslint-config-next` | `16.4.6` | 与 next 同版本 |
| | `eslint-config-prettier` | `10.1.9` | 关闭与 Prettier 冲突的规则 |
| | `prettier` | `3.10.1` | |
| | `prettier-plugin-tailwindcss` | `0.8.1` | 类名排序 |
| 脚本 | `tsx` | `4.23.15` | 运行 `scripts/*.ts` |
| | `dotenv` | `18.0.10` | Prisma 7 不再自动加载 `.env`，`prisma.config.ts` 需要 |

**不要安装 `better-sqlite3`**：它的版本必须由 `@prisma/adapter-better-sqlite3` 的依赖范围（`^12.6.0`）决定，手动装 `13.x` 会造成原生模块版本与适配器期望不一致。

**不要安装 `@vitejs/plugin-react`**：Phase 0 的测试全部是 Node 侧逻辑（服务、工具、路由），不测 React 组件；引入它会带进 `oxc-transform-react`、`@rolldown/plugin-babel` 等一串 peer 依赖，纯属风险。

### 1.3 Next.js 16 / React 19 / Prisma 7 兼容性风险（已查证）

| # | 风险 | 事实 | 应对 |
|---|---|---|---|
| 1 | `prisma@latest` 是 RC | `npm view prisma dist-tags` → `latest: 8.0.0-rc.36`，而 `@prisma/client` 的 `latest` 是 `7.10.1`。混装会直接坏 | `package.json` 写死 `"prisma": "7.10.1"`；任何文档里看到 `npm i -D prisma` 都不要照抄，必须 `prisma@7.10.1` |
| 2 | `typescript@latest` 是 7.x | `latest: 7.0.2`；`typescript-eslint@8.74` peer 是 `>=4.8.4 <6.1.0` | 锁 `5.9.3`。TS 7 等 `typescript-eslint` 支持后再评估 |
| 3 | Next 16 移除 `next lint` | `next build` 不再跑 lint，`next.config` 的 `eslint` 字段被删 | `lint` 脚本 = `eslint .`；`next.config.ts` 里不写 `eslint` 字段 |
| 4 | Next 16 把 `middleware.ts` 改名 `proxy.ts` | 且 `proxy` 运行时固定 `nodejs`，不能配 edge | 鉴权入口文件叫 `src/proxy.ts`，导出函数名 `proxy` |
| 5 | Next 16 的 `cookies()`/`headers()`/`params` 全异步 | 同步访问已被彻底移除 | 所有读取处 `await cookies()`；`route handler` 第二参数 `ctx` 的 `params` 也是 Promise |
| 6 | Turbopack 是默认构建器 | 存在自定义 webpack 配置时 `next build` 直接失败 | 本项目不写任何 webpack 配置 |
| 7 | `serverRuntimeConfig`/`publicRuntimeConfig` 已移除 | — | 只用环境变量；客户端可见变量必须 `NEXT_PUBLIC_` 前缀 |
| 8 | Prisma 7 强制 driver adapter | 不传 adapter 无法 new PrismaClient | 统一在 `src/server/db/client.ts` 里构造 `PrismaBetterSqlite3` |
| 9 | Prisma 7 要求 ESM | `package.json` 需 `"type": "module"`；`datasource.url` 移到 `prisma.config.ts`；`migrate dev` 不再自动 `generate`/`seed` | 三处都在 T01/T02 落地；`db:migrate` 脚本写成 `prisma migrate dev && prisma generate` |
| 10 | 原生模块进 Next 打包 | `better-sqlite3` 是 `.node` 原生绑定，Turbopack 打包易坏 | `next.config.ts` 配 `serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"]`，并用 `/api/health` 做真实 DB 查询来证明可用（T09） |
| 11 | `tsx` + Prisma 7 生成代码的扩展名问题 | 官方已知：生成代码用 `.js` 扩展名引用，`tsx` 可能报 `Cannot find module './internal/class.js'` | 默认保持 `importFileExtension = "js"`；若 T02 的 `scripts/db-check.ts` 报该错，改成 `importFileExtension = "ts"` 并重跑 `pnpm build` + `pnpm test` 确认无副作用（写进 T02 验收备注） |

### 1.4 认证方案：评估与决策（**本次最关键的技术决策**）

需求约束（来自 PRD 5.1 / 02 号文档 9.1）：

- 单所有者，**无公开注册**
- 首次初始化创建唯一账号，初始化后 setup 入口**永久关闭**
- 密码用**成熟哈希**（Argon2id / scrypt），禁止自创
- HttpOnly + Secure + SameSite Cookie
- **会话可撤销、可过期**
- 登录失败限速

#### 候选评估

| 候选 | 当前状态（2026-12-01 查证） | 能否满足"可撤销会话" | 结论 |
|---|---|---|---|
| **Auth.js (NextAuth)** | v4 `4.24.15`（稳定）、v5 `5.0.0-beta.32`（**长期 beta**） | ❌ **不能**。Credentials provider 与 `strategy: "database"` 组合不被支持（官方长期 issue nextauthjs/next-auth#3729），Credentials 只能走 JWT session，服务端无法逐条撤销 | 不选 |
| **Lucia** | **2025 年 3 月官方废弃**，站点已转为教学材料，不再作为 NPM 包维护 | —（不维护即不可用） | 不选 |
| **better-auth** | `1.7.29`（稳定、活跃）。支持 `emailAndPassword.disableSignUp`、数据库会话、`revokeOtherSessions`、内置限流；Prisma 适配器为独立包 `@better-auth/prisma-adapter`，支持 Prisma 7 | ✅ 可以 | **备选，不选**。理由见下 |
| **自管 session 表 + `@node-rs/argon2`** | `@node-rs/argon2@2.2.2` 是 RustCrypto argon2 的 NAPI 绑定（成熟库，非自创算法）；session 用高熵随机 token + 只存 HMAC | ✅ 完全可控 | ✅ **选定** |

**不选 better-auth 的具体理由**：

1. **语义重复**：它会引入 `user` / `session` / `account` / `verification` 四张表，而 PRD 已经定义了 `OwnerAccount`；我们要么做映射、要么接受两套账号概念并存。
2. **schema 冲突**：它的 CLI 会**直接改写 `prisma/schema.prisma`**。我们这份 schema 有 19 个业务模型，让外部 CLI 往里插入模型是不可接受的耦合。
3. **能力过剩且仍需自研**：`disableSignUp` 只关掉注册端点，**"首次初始化 + 初始化后永久关闭"这套流程仍然要我们自己写**，省下来的代码量很小。
4. **多一层调试面**：Next 16 + React 19 + Prisma 7 + better-auth 1.7 四者叠加，出问题时要跨四个项目排查；Phase 0 的目标是尽快让工具链稳定。

**选择自管 session 的合规性**：02 号文档 §5.2 明确写了「如果采用自管理 session，必须使用高熵随机 token，数据库只存 token hash，并支持撤销/过期。不可自创密码加密方案」，§9.1 也允许「标准化单用户认证实现」。本方案**完全遵守**该约束：密码哈希用成熟库的 Argon2id，token 用 `crypto.randomBytes` 生成，DB 只存 HMAC-SHA256 摘要，不存在任何自创密码学。

#### 决策细则（工程师必须照此实现，参数不得改动）

| 项 | 规定 |
|---|---|
| 密码哈希 | Argon2id，`memoryCost: 19456` KiB（19 MiB）、`timeCost: 2`、`parallelism: 1`、`outputLen: 32`（OWASP 推荐的最低档参数，移动/小 VPS 可接受）。哈希串为 PHC 字符串，直接存 `String` |
| 密码策略 | 长度 12–128；不得与邮箱相同；不得为全空白 |
| 会话 token | `crypto.randomBytes(32).toString("base64url")`（256 bit 熵，43 字符）。**只在 Set-Cookie 里出现一次**，不写日志、不落库明文 |
| token 存储 | `HMAC-SHA256(AUTH_SECRET, token)` 的 hex 存 `session.tokenHash`（`@unique`）。用 HMAC 而非裸 SHA256，使 `AUTH_SECRET` 成为真正的密钥；**轮换 AUTH_SECRET = 所有会话立即失效**（这是特性，写进 README） |
| Cookie | 名 `pos_session`；`HttpOnly`、`SameSite=Lax`、`Path=/`、`Secure`（当 `APP_URL` 以 `https://` 开头时强制 true）、`Max-Age` 与会话剩余有效期一致 |
| 过期 | 滑动过期 7 天（每次校验成功刷新 `expiresAt`，但仅当已过半 TTL 才写库，避免每请求一次 UPDATE）；绝对过期 30 天（`absoluteExpiresAt`，不刷新） |
| 撤销 | `logout` 写 `revokedAt`；改密撤销**除当前会话外**的全部会话；校验时 `revokedAt != null` 或 `expiresAt < now()` 一律视为无效 |
| CSRF | `SameSite=Lax` + 所有**非 GET** 请求校验 `Origin`（缺失时退化为 `Referer`）与 `APP_URL` 同源，不一致返回 403 `FORBIDDEN`。Server Actions 有 Next 内建校验，但 Phase 0 只用 Route Handler，必须显式校验 |
| 登录限速 | 表 `auth_throttle`，key = `login:<sha256(email.toLowerCase())>:<sha256(ip)>`。窗口 10 分钟，窗口内失败 5 次 → 锁 15 分钟，返回 `429` + `Retry-After`。登录成功即删除该 key。IP 取 `x-forwarded-for` 首段，取不到用 `"local"` |
| setup 一次性关闭 | **以数据库为唯一事实源**：`SELECT count(*) FROM owner_account`。行数 ≥ 1 时，`GET /setup` 返回 404、`POST /api/auth/setup` 返回 `409 SETUP_CLOSED`。另提供可选环境变量 `SETUP_TOKEN`：若设置，则 setup 请求必须带匹配的 token（用于公网首启场景）；未设置时仅依赖 DB 状态 |
| AUTH_SECRET | ≥ 32 字符随机串，只在服务端。启动时用 zod 校验长度，不合法直接抛错拒绝启动（fail fast，不允许"空密钥继续跑"） |

### 1.5 其他已定版决策

| 项 | 决策 | 理由 |
|---|---|---|
| UI 组件库 | **Phase 0 不引入第三方组件库**，用 Tailwind v4 + 自建 7 个 primitives（Button/Input/Field/Card/EmptyState/StatusBadge/Spinner） | MUI 需 v7 才稳妥支持 React 19，体积与 SSR 配置成本高；shadcn/ui 需要 radix + CLI 生成，Phase 0 用不到那么多控件。Phase 1 若控件复杂度上升，再引入 Radix primitives（无障碍友好），届时是一次独立决策 |
| 日期库 | **不引 date-fns / dayjs**，用原生 `Intl.DateTimeFormat` 自实现 `src/lib/dates` | 只有「时区转换 + localDate 运算 + 周范围」三类需求，`Intl` 足够；自己实现反而能把 DST、跨午夜、周起始日三个边界一次性写清楚并测试 |
| ID 生成 | Prisma `@default(cuid())` | 无外部依赖、单机可排序 |
| 表名 | 全部 `@@map` 到 snake_case | SQLite 备份/导出时人可读，用 `sqlite3` 手工排查方便 |
| 枚举 | SQLite 不支持原生 enum → 用 `String` + Zod `z.enum` 应用层校验 | 见 §3.1 |
| 单测/集成 | 同一套 vitest，两份 config | 集成测试需要"先建临时库再跑"，与纯函数单测的启动成本不同 |
| E2E | Playwright | 03 号文档指定 |

---

## 2. 目录结构（Phase 0 实际创建的文件树）

图例：`[P0]` = 本阶段创建；`[P1+]` = 预留空目录或 Phase 1 再建（**本阶段不建空目录**，Git 不跟踪空目录，建了也是噪音）。

```text
personal-os/
├── docs/
│   ├── product/                                  [P0] 已放入 5 份产品基线文档（架构师已复制）
│   └── architecture/
│       ├── phase0-design.md                      [P0] 本文档
│       ├── class-diagram.mermaid                 [P0] §5.3 类图
│       └── sequence-diagram.mermaid              [P0] §5.1 时序图
├── prisma/
│   ├── schema.prisma                             [P0] 全部实体定义（§3.2）
│   └── migrations/
│       ├── migration_lock.toml                   [P0] 自动生成
│       └── 20261201000000_init/migration.sql     [P0] 首个迁移（自动生成，勿手改）
├── public/
│   └── .gitkeep                                  [P0] 占位；PWA 图标在 Phase 3
├── scripts/
│   ├── db-check.ts                               [P0] 连接自检：打印表数量与 SQLite 版本
│   └── verify-docker.sh                          [P0] 容器持久化验证脚本
├── src/
│   ├── app/
│   │   ├── layout.tsx                            [P0] 根布局（html lang="zh-CN"、字体、globals.css）
│   │   ├── page.tsx                              [P0] 根路径：按 setup 状态重定向到 /setup 或 /dashboard
│   │   ├── globals.css                           [P0] Tailwind v4 @import + 设计令牌（颜色/间距/圆角/字号）
│   │   ├── error.tsx                             [P0] 客户端错误边界（不显示 stack）
│   │   ├── global-error.tsx                      [P0] 根错误边界
│   │   ├── not-found.tsx                         [P0] 404 页
│   │   ├── (auth)/
│   │   │   ├── layout.tsx                        [P0] 认证页居中布局（无导航）
│   │   │   ├── setup/page.tsx                    [P0] 首次初始化页（服务端判定是否 404）
│   │   │   └── login/page.tsx                    [P0] 登录页
│   │   ├── (app)/
│   │   │   ├── layout.tsx                        [P0] 应用壳：服务端 requireOwner + AppShell
│   │   │   ├── dashboard/page.tsx                [P0] 今日总览**骨架**（仅空状态，无业务查询）
│   │   │   ├── settings/page.tsx                 [P0] 设置页骨架（账号信息、时区、外观占位）
│   │   │   ├── capture/page.tsx                  [P1+]
│   │   │   ├── inbox/page.tsx                    [P1+]
│   │   │   ├── work/...                          [P1+]
│   │   │   ├── fitness/page.tsx                  [P1+]
│   │   │   ├── learning/page.tsx                 [P1+]
│   │   │   └── reviews/page.tsx                  [P1+]
│   │   └── api/
│   │       ├── health/route.ts                   [P0] GET 健康检查（含 DB 真实查询）
│   │       ├── auth/
│   │       │   ├── setup/route.ts                [P0] POST 创建唯一 owner
│   │       │   ├── login/route.ts                [P0] POST 登录
│   │       │   ├── logout/route.ts               [P0] POST 退出（撤销会话）
│   │       │   ├── session/route.ts              [P0] GET 当前会话信息
│   │       │   └── change-password/route.ts      [P0] POST 改密
│   │       └── settings/route.ts                 [P0] GET/PATCH 时区等偏好
│   ├── components/
│   │   ├── layout/
│   │   │   ├── AppShell.tsx                      [P0] 桌面左导航 + 主内容 / 移动底部导航切换
│   │   │   ├── SidebarNav.tsx                    [P0] 桌面左侧导航
│   │   │   ├── MobileTabBar.tsx                  [P0] 移动底部 5 项导航
│   │   │   └── TopBar.tsx                        [P0] 顶部标题 + 退出登录
│   │   ├── auth/
│   │   │   ├── SetupForm.tsx                     [P0] 客户端表单（调用 /api/auth/setup）
│   │   │   └── LoginForm.tsx                     [P0] 客户端表单（调用 /api/auth/login）
│   │   ├── settings/
│   │   │   └── PreferencesForm.tsx               [P0] 时区/周起始日/主题（T08 接入 API）
│   │   ├── ui/                                   [P0] 7 个基础控件
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── Field.tsx                         [P0] label + 错误提示 + aria 关联
│   │   │   ├── Card.tsx
│   │   │   ├── EmptyState.tsx
│   │   │   ├── StatusBadge.tsx                   [P0] 颜色 + 文字双编码（不只靠颜色）
│   │   │   └── Spinner.tsx
│   │   ├── forms/                                [P1+]
│   │   ├── feedback/                             [P1+]
│   │   └── charts/                               [P1+]
│   ├── modules/
│   │   ├── auth/schemas.ts                       [P0] setup/login/changePassword 的 Zod schema
│   │   ├── settings/schemas.ts                   [P0] 偏好 PATCH 的 Zod schema
│   │   ├── capture/ work/ fitness/ learning/ reviews/ ai/ analytics/   [P1+]
│   ├── server/
│   │   ├── db/client.ts                          [P0] Prisma 单例 + 工厂函数
│   │   ├── auth/
│   │   │   ├── password.ts                       [P0] Argon2id 哈希/校验/策略
│   │   │   ├── tokens.ts                         [P0] 随机 token + HMAC 摘要
│   │   │   ├── session.ts                        [P0] 会话创建/校验/撤销/清理
│   │   │   ├── cookie.ts                         [P0] 读写/清除 pos_session Cookie
│   │   │   ├── guard.ts                          [P0] requireOwner() / withOwner() 包装器
│   │   │   ├── origin.ts                         [P0] 同源校验（CSRF）
│   │   │   ├── rate-limit.ts                     [P0] 登录限速
│   │   │   └── current-owner.ts                  [P0] RSC 侧读取当前 owner（含 redirect）
│   │   ├── services/
│   │   │   ├── auth-service.ts                   [P0] 用例编排（唯一入口）
│   │   │   └── settings-service.ts               [P0] 偏好读写
│   │   ├── repositories/
│   │   │   ├── owner-repository.ts               [P0] owner 表访问
│   │   │   └── session-repository.ts             [P0] session 表访问
│   │   ├── audit/audit-service.ts                [P0] 骨架：写 AuditEvent（Phase 0 只被认证用）
│   │   ├── security/                             [P1+]
│   │   └── services/（业务服务）                  [P1+]
│   ├── lib/
│   │   ├── env.ts                                [P0] 服务端环境变量 Zod 校验（server-only）
│   │   ├── logger.ts                             [P0] 结构化日志 + 脱敏
│   │   ├── errors/
│   │   │   ├── error-codes.ts                    [P0] 错误码联合类型 + 常量
│   │   │   └── app-error.ts                      [P0] AppError 类 + 工厂方法
│   │   ├── api/
│   │   │   ├── response.ts                       [P0] ok()/fail() 统一响应体
│   │   │   └── handler.ts                        [P0] createRouteHandler() 错误映射包装
│   │   ├── dates/
│   │   │   ├── index.ts                          [P0] 对外导出
│   │   │   ├── local-date.ts                     [P0] localDate 与 UTC 互转
│   │   │   ├── range.ts                          [P0] 日/周/月区间
│   │   │   └── format.ts                         [P0] 按用户时区格式化
│   │   ├── schemas/                              [P0] 共享 Zod 片段（email、password、timezone）
│   │   │   └── common.ts
│   │   └── utils/                                [P1+]
│   ├── generated/prisma/                         [P0] `prisma generate` 产物，**加入 .gitignore**
│   ├── proxy.ts                                  [P0] Next 16 的鉴权前置（原 middleware）
│   └── styles/                                   [P1+] 设计令牌已并入 globals.css
├── storage/                                      [P0] 本地开发数据目录（.gitkeep，入 .gitignore）
├── tests/
│   ├── helpers/test-db.ts                        [P0] 临时 SQLite 库创建/销毁
│   ├── unit/
│   │   ├── smoke.test.ts                         [P0] T01 用，验证 vitest 可跑
│   │   ├── errors.test.ts                        [P0]
│   │   ├── auth-password.test.ts                 [P0]
│   │   ├── auth-tokens.test.ts                   [P0]
│   │   └── dates.test.ts                         [P0]
│   ├── integration/
│   │   └── auth-routes.test.ts                   [P0]
│   └── e2e/auth.spec.ts                          [P0]
├── .dockerignore                                 [P0]
├── .editorconfig                                 [P0]
├── .env.example                                  [P0] 只有空值/非密默认值
├── .gitignore                                    [P0]
├── .npmrc                                        [P0] save-exact=true
├── .prettierignore                               [P0]
├── .prettierrc.json                              [P0]
├── CHANGELOG.md                                  [P0]
├── Dockerfile                                    [P0]
├── compose.yaml                                  [P0]
├── eslint.config.mjs                             [P0]
├── next.config.ts                                [P0]
├── package.json                                  [P0]
├── playwright.config.ts                          [P0]
├── pnpm-lock.yaml                                [P0] 必须提交
├── postcss.config.mjs                            [P0]
├── prisma.config.ts                              [P0] Prisma 7 配置入口
├── tsconfig.json                                 [P0]
├── vitest.config.ts                              [P0] 单元测试
└── vitest.integration.config.ts                  [P0] 集成测试（串行 + 临时库）
```

**注意**：`src/generated/prisma/**` 与 `src/generated/**` 必须进 `.gitignore`（生成物不入库），但 `prisma/migrations/**` 必须入库。

---

## 3. Prisma schema 初版

### 3.1 设计说明（SQLite 约束如何落地）

1. **无原生 enum**：全部枚举字段用 `String`，取值约束由 `src/lib/schemas/enums.ts`（T02 内一并创建，或放到各 `modules/*/schemas.ts`）中的 `z.enum([...])` 在应用层保证。**迁移文件里不要写 CHECK 约束**（Prisma 会忽略，造成 schema 漂移）。取值清单见每个字段的行内注释。
2. **无数组类型**：`tags`、`facts`、`before/after` 快照统一用 `String` 存 JSON 文本，字段名后缀 `Json`（如 `tagsJson`）。读取时必须过 Zod 解析，禁止 `JSON.parse` 裸用。
3. **无 `Decimal`**：数值指标用 `Float`（体重、距离）或 `Int`（次数、分钟）。
4. **单行表约束**：`OwnerAccount` 用 `singletonKey Int @unique @default(1)` 在**数据库层**保证只能存在一行（第二行插入必然唯一约束冲突）。这是"只允许一个所有者"的第一道防线，业务层的 `count() === 0` 判断是第二道。
5. **删除策略**：
   - `Session` → `OwnerAccount`：`Cascade`（账号删除即会话消失，合理）
   - `Milestone` → `Project`：`Cascade`（里程碑脱离项目无意义）
   - `ExerciseSet` → `WorkoutSession`：`Cascade`（组属于会话）
   - `ExerciseSet` → `Exercise`：`Restrict`（保护历史训练，禁止删掉被引用的动作库条目）
   - `Task/RaidItem/WorkLog/QuickCapture` → `Project`：`SetNull`（PRD 要求「项目归档不自动删除任务」，物理删除项目也不应连带删掉工作记录）
   - `Task.parentTask`、`RaidItem.relatedTask/relatedMilestone`、`StudySession.goal`、所有 `sourceCapture`：`SetNull`
   - **所有业务实体默认不物理删除**，用 `archivedAt` / 状态字段归档；物理删除仅由后续 Phase 的显式"删除确认"路径触发
6. **索引**：按 02 号文档 §5.1 与 §5.2 建在 `status` / `phase` / `projectId` / `dueAt` / `occurredAt` / `domain` / `localDate` 上；组合索引用「筛选主字段 + 时间字段」顺序。
7. **时间字段**：所有 `DateTime` 存 UTC（Prisma + SQLite 默认以 ISO 8601 存 TEXT）；日期型（`DailyReview.localDate`、`WeeklyReview.weekStartLocalDate`）用 `String` 存 `YYYY-MM-DD`，**不是** DateTime。
8. **不铺 `ownerId` 外键**：02 号文档 §5.1 把该决策交给实现者。决策为**不铺**——单所有者场景下每张表加 `ownerId` 只增加索引与写入开销，且会让"多用户"的假象进入数据模型。访问控制由 `requireOwner()` 在应用层统一保证。

### 3.2 `prisma/schema.prisma`（可直接使用）

```prisma
// Personal OS v0.1 — Prisma schema
// 约定：
// 1. SQLite 不支持原生 enum，枚举值以 String 存储，取值由应用层 Zod 校验（见各字段注释）。
// 2. SQLite 不支持数组，JSON 数据以 String 存储，字段名以 Json 结尾。
// 3. 所有 DateTime 存 UTC；localDate 类字段用 String 存 YYYY-MM-DD。
// 4. 业务实体默认不物理删除，使用 archivedAt / status 归档。

generator client {
  provider               = "prisma-client"
  output                 = "../src/generated/prisma"
  runtime                = "nodejs"
  moduleFormat           = "esm"
  generatedFileExtension = "ts"
  // 若 scripts/*.ts（tsx 运行）报 "Cannot find module './internal/class.js'"，
  // 将下面一行改为 "ts" 并重跑 pnpm build / pnpm test 确认无副作用。
  importFileExtension    = "js"
}

datasource db {
  // Prisma 7：连接串在 prisma.config.ts 中配置，此处只声明 provider。
  provider = "sqlite"
}

// ---------------------------------------------------------------------------
// 认证 / 所有者
// ---------------------------------------------------------------------------

/// 唯一所有者账号。singletonKey 唯一约束在数据库层保证"只能存在一行"。
model OwnerAccount {
  id                String    @id @default(cuid())
  singletonKey      Int       @unique @default(1)
  email             String    @unique
  passwordHash      String
  displayName       String?
  // 用户偏好（PRD 5.1）：时区 / 语言 / 周起始日 / 日期格式 / 主题
  timezone          String    @default("Asia/Shanghai")
  locale            String    @default("zh-CN")
  weekStartsOn      Int       @default(1) // 0=周日, 1=周一
  dateFormat        String    @default("yyyy-MM-dd")
  theme             String    @default("system") // system | light | dark
  lastLoginAt       DateTime?
  passwordChangedAt DateTime?
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  sessions Session[]

  @@map("owner_account")
}

/// 服务端可撤销会话。只存 token 的 HMAC-SHA256 摘要，不存明文。
model Session {
  id                String       @id @default(cuid())
  tokenHash         String       @unique
  ownerId           String
  owner             OwnerAccount @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  createdAt         DateTime     @default(now())
  lastUsedAt        DateTime     @default(now())
  expiresAt         DateTime // 滑动过期（默认 +7d，校验时按需延长）
  absoluteExpiresAt DateTime // 绝对过期（默认 +30d，永不延长）
  revokedAt         DateTime?
  userAgent         String?
  ipHash            String?

  @@index([ownerId, expiresAt])
  @@index([expiresAt])
  @@map("session")
}

/// 登录失败限速。key = "login:<sha256(email)>:<sha256(ip)>"
model AuthThrottle {
  id             String    @id @default(cuid())
  key            String    @unique
  failureCount   Int       @default(0)
  firstFailureAt DateTime?
  lastFailureAt  DateTime?
  lockedUntil    DateTime?
  updatedAt      DateTime  @updatedAt

  @@index([lockedUntil])
  @@map("auth_throttle")
}

// ---------------------------------------------------------------------------
// 工作：项目 / 任务 / 里程碑 / RAID / 工作日志
// ---------------------------------------------------------------------------

model Project {
  id             String    @id @default(cuid())
  code           String?   @unique
  name           String
  clientName     String?
  description    String?
  // phase: PRE_SALES | KICKOFF | ENV_PREP | DEPLOYMENT | TESTING | PILOT | ACCEPTANCE | HANDOVER | ARCHIVED
  phase          String    @default("PRE_SALES")
  // status: NOT_STARTED | ON_TRACK | AT_RISK | BLOCKED | ON_HOLD | DONE | ARCHIVED
  status         String    @default("NOT_STARTED")
  plannedStartAt DateTime?
  plannedEndAt   DateTime?
  actualStartAt  DateTime?
  actualEndAt    DateTime?
  healthNote     String?
  archivedAt     DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  tasks         Task[]
  milestones    Milestone[]
  raidItems     RaidItem[]
  workLogs      WorkLog[]
  quickCaptures QuickCapture[]

  @@index([status])
  @@index([phase])
  @@index([plannedEndAt])
  @@index([updatedAt])
  @@index([archivedAt])
  @@map("project")
}

model Task {
  id              String    @id @default(cuid())
  projectId       String?
  project         Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  parentTaskId    String?
  parentTask      Task?     @relation("TaskHierarchy", fields: [parentTaskId], references: [id], onDelete: SetNull)
  subTasks        Task[]    @relation("TaskHierarchy")
  title           String
  description     String?
  // status: TODO | IN_PROGRESS | BLOCKED | DONE | CANCELLED
  status          String    @default("TODO")
  // priority: LOW | MEDIUM | HIGH | URGENT
  priority        String    @default("MEDIUM")
  assigneeLabel   String? // v0.1 为文本责任方，不是账号
  plannedStartAt  DateTime?
  dueAt           DateTime?
  completedAt     DateTime?
  estimateMinutes Int?
  actualMinutes   Int?
  tagsJson        String? // JSON string[]，应用层解析
  sourceCaptureId String?
  sourceCapture   QuickCapture? @relation("TaskSourceCapture", fields: [sourceCaptureId], references: [id], onDelete: SetNull)
  archivedAt      DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  raidItems RaidItem[] @relation("RaidRelatedTask")

  @@index([projectId, status])
  @@index([status, dueAt])
  @@index([dueAt])
  @@index([parentTaskId])
  @@index([sourceCaptureId])
  @@map("task")
}

model Milestone {
  id                 String    @id @default(cuid())
  projectId          String
  project            Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  name               String
  description        String?
  plannedAt          DateTime? // 基线计划日期，不允许被 forecast 覆盖
  forecastAt         DateTime? // 预测日期
  completedAt        DateTime? // 实际完成日期
  // status: NOT_STARTED | IN_PROGRESS | ACHIEVED | DELAYED | CANCELLED
  status             String    @default("NOT_STARTED")
  acceptanceCriteria String?
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  raidItems RaidItem[] @relation("RaidRelatedMilestone")

  @@index([projectId, status])
  @@index([plannedAt])
  @@index([forecastAt])
  @@map("milestone")
}

model RaidItem {
  id                 String    @id @default(cuid())
  projectId          String?
  project            Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  // type: RISK | ASSUMPTION | ISSUE | DEPENDENCY
  type               String
  title              String
  description        String?
  // severity: LOW | MEDIUM | HIGH | CRITICAL（风险评分只对 RISK 生效）
  severity           String?
  // likelihood: LOW | MEDIUM | HIGH
  likelihood         String?
  ownerLabel         String?
  // status: OPEN | IN_PROGRESS | WAITING_EXTERNAL | MITIGATED | CLOSED | ACCEPTED
  status             String    @default("OPEN")
  identifiedAt       DateTime  @default(now())
  targetResolutionAt DateTime?
  mitigation         String?
  closureNote        String?
  closedAt           DateTime?
  relatedTaskId      String?
  relatedTask        Task?     @relation("RaidRelatedTask", fields: [relatedTaskId], references: [id], onDelete: SetNull)
  relatedMilestoneId String?
  relatedMilestone   Milestone? @relation("RaidRelatedMilestone", fields: [relatedMilestoneId], references: [id], onDelete: SetNull)
  sourceCaptureId    String?
  sourceCapture      QuickCapture? @relation("RaidSourceCapture", fields: [sourceCaptureId], references: [id], onDelete: SetNull)
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  @@index([projectId, status])
  @@index([type])
  @@index([status, targetResolutionAt])
  @@index([severity])
  @@map("raid_item")
}

model WorkLog {
  id              String    @id @default(cuid())
  projectId       String?
  project         Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  occurredAt      DateTime
  // category: GENERAL | MEETING | DEPLOYMENT | TESTING | SUPPORT | DOCUMENTATION | OTHER
  category        String    @default("GENERAL")
  content         String
  outcome         String?
  blocker         String?
  nextAction      String?
  durationMinutes Int?
  sourceCaptureId String?
  sourceCapture   QuickCapture? @relation("WorkLogSourceCapture", fields: [sourceCaptureId], references: [id], onDelete: SetNull)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@index([projectId, occurredAt])
  @@index([occurredAt])
  @@map("work_log")
}

// ---------------------------------------------------------------------------
// 通用：快速记录 / 活动时间线 / 审计
// ---------------------------------------------------------------------------

model QuickCapture {
  id              String    @id @default(cuid())
  clientCaptureId String    @unique // 离线幂等键，客户端生成 UUID
  rawText         String
  // domain: WORK | FITNESS | LEARNING | PERSONAL | UNCLASSIFIED
  domain          String    @default("UNCLASSIFIED")
  entryType       String?
  occurredAt      DateTime
  // status: DRAFT | PENDING_TRIAGE | CONFIRMED | ARCHIVED
  status          String    @default("DRAFT")
  projectId       String?
  project         Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  // source: WEB | PWA_OFFLINE | IMPORT | AI_CONVERTED
  source          String    @default("WEB")
  suggestionJson  String? // 仅存 AI 建议，不作为业务事实
  confirmedAt     DateTime?
  archivedAt      DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  derivedTasks     Task[]    @relation("TaskSourceCapture")
  derivedRaidItems RaidItem[] @relation("RaidSourceCapture")
  derivedWorkLogs  WorkLog[]  @relation("WorkLogSourceCapture")

  @@index([domain, status])
  @@index([occurredAt])
  @@index([projectId])
  @@index([status])
  @@map("quick_capture")
}

/// 跨领域统一时间线（展示索引，不是业务事实的唯一来源）
model ActivityEvent {
  id            String    @id @default(cuid())
  // domain: WORK | FITNESS | LEARNING | PERSONAL | SYSTEM
  domain        String
  eventType     String
  summary       String
  occurredAt    DateTime
  entityType    String?
  entityId      String?
  invalidatedAt DateTime? // 源实体被删除/归档时置位，时间线据此隐藏
  createdAt     DateTime  @default(now())

  @@index([occurredAt])
  @@index([domain, occurredAt])
  @@index([entityType, entityId])
  @@map("activity_event")
}

/// 关键操作审计。不记录密码、Token、完整敏感文本。
model AuditEvent {
  id         String   @id @default(cuid())
  action     String
  entityType String
  entityId   String
  beforeJson String?
  afterJson  String?
  // actor: OWNER | SYSTEM | AI_PROPOSAL
  actor      String   @default("OWNER")
  ipHash     String?
  createdAt  DateTime @default(now())

  @@index([entityType, entityId])
  @@index([action, createdAt])
  @@index([createdAt])
  @@map("audit_event")
}

// ---------------------------------------------------------------------------
// 健身
// ---------------------------------------------------------------------------

model WorkoutSession {
  id              String    @id @default(cuid())
  // workoutType: STRENGTH | CARDIO | CYCLING | CUSTOM
  workoutType     String    @default("STRENGTH")
  occurredAt      DateTime
  durationMinutes Int?
  perceivedEffort Int? // 1-10
  notes           String?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  sets ExerciseSet[]

  @@index([occurredAt])
  @@index([workoutType, occurredAt])
  @@map("workout_session")
}

model Exercise {
  id        String   @id @default(cuid())
  name      String   @unique
  category  String?
  isCustom  Boolean  @default(false)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  sets ExerciseSet[]

  @@map("exercise")
}

model ExerciseSet {
  id                   String         @id @default(cuid())
  sessionId            String
  session              WorkoutSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  exerciseId           String?
  exercise             Exercise?      @relation(fields: [exerciseId], references: [id], onDelete: Restrict)
  exerciseNameSnapshot String // 保留历史名称，动作库改名/删除不影响历史展示
  setOrder             Int
  weight               Float?
  weightUnit           String? // kg | lb
  reps                 Int?
  durationSeconds      Int?
  distance             Float?
  distanceUnit         String? // km | mi | m
  notes                String?
  createdAt            DateTime       @default(now())

  @@unique([sessionId, setOrder])
  @@index([exerciseId])
  @@map("exercise_set")
}

model BodyMetric {
  id         String   @id @default(cuid())
  // metricType: WEIGHT | BODY_FAT | WAIST | CHEST | CUSTOM
  metricType String
  value      Float
  unit       String
  measuredAt DateTime
  method     String?
  notes      String?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@index([metricType, measuredAt])
  @@index([measuredAt])
  @@map("body_metric")
}

// ---------------------------------------------------------------------------
// 学习
// ---------------------------------------------------------------------------

model LearningGoal {
  id          String    @id @default(cuid())
  title       String
  subject     String // 语言 / 主题
  description String?
  // status: NOT_STARTED | IN_PROGRESS | PAUSED | DONE | ARCHIVED
  status      String    @default("NOT_STARTED")
  startAt     DateTime?
  targetAt    DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  studySessions StudySession[]

  @@index([status])
  @@index([targetAt])
  @@map("learning_goal")
}

model StudySession {
  id             String        @id @default(cuid())
  goalId         String?
  goal           LearningGoal? @relation(fields: [goalId], references: [id], onDelete: SetNull)
  occurredAt     DateTime
  durationMinutes Int
  content        String
  resource       String?
  completionNote String?
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  @@index([goalId, occurredAt])
  @@index([occurredAt])
  @@map("study_session")
}

// ---------------------------------------------------------------------------
// 复盘
// ---------------------------------------------------------------------------

model DailyReview {
  id           String   @id @default(cuid())
  localDate    String   @unique // YYYY-MM-DD（用户时区下的日期）
  timezone     String
  highlights   String?
  unfinished   String?
  reasons      String?
  personalNote String?
  aiDraft      String? // AI 草稿，与 finalText 分离
  finalText    String?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  @@map("daily_review")
}

model WeeklyReview {
  id                 String   @id @default(cuid())
  weekStartLocalDate String   @unique // YYYY-MM-DD（按用户 weekStartsOn 计算的周首日）
  timezone           String
  factsJson          String // 事实统计快照（JSON）
  aiDraft            String?
  finalText          String?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  @@map("weekly_review")
}
```

**表数量核对**：`owner_account`、`session`、`auth_throttle`、`project`、`task`、`milestone`、`raid_item`、`work_log`、`quick_capture`、`activity_event`、`audit_event`、`workout_session`、`exercise`、`exercise_set`、`body_metric`、`learning_goal`、`study_session`、`daily_review`、`weekly_review` = **19 张表**。T02 验收时用这个数字核对。

### 3.3 `prisma.config.ts`

```ts
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // 用 process.env 而不是 env()：env() 在变量缺失时会抛错，
    // 会让不需要连库的 `prisma generate` 在 CI/新机器上直接失败。
    url: process.env.DATABASE_URL ?? "file:./storage/personal-os.db",
  },
});
```

> 说明：Prisma 7.10 及以后用 `prisma init` 生成的文件名可能是 `prisma7.config.ts`。**我们统一用 `prisma.config.ts`**（官方推荐名，两个名字都有效），避免与未来 Prisma 8 并存时产生歧义。

### 3.4 迁移命令与首个迁移

```bash
pnpm db:migrate          # = prisma migrate dev && prisma generate
```

首个迁移目录名由 Prisma 生成，形如 `20261201xxxxxx_init`。**不要手改 `migration.sql`**；如需修正 schema，改 `schema.prisma` 后新增第二个迁移。

Prisma 7 行为变化（务必记住）：

- `migrate dev` **不再自动** `generate`，也**不再自动** seed
- 环境变量**不再自动**从 `.env` 加载 → 所有需要读 env 的入口（`prisma.config.ts`、`scripts/*.ts`）第一行必须 `import "dotenv/config"`
- `db execute` 的 `--schema` / `--url` 已移除，连接串只在 `prisma.config.ts` 里配

### 3.5 不建 `prisma/seed.ts`

理由：唯一 owner 只能由 **setup 流程**（Web 页面或 API）创建，这是 PRD 的硬要求。如果再加一个 seed 脚本创建 owner，就有了两条创建路径，破坏"只允许一个所有者"的可验证性。Phase 1 需要演示数据时再单独加 `seed.ts`（只造业务样例，不造 owner）。

---

## 4. 分层与代码约定

### 4.1 分层规则（不可越界）

| 层 | 位置 | 允许做 | 禁止做 |
|---|---|---|---|
| UI（RSC/Client Component） | `src/app/**`、`src/components/**` | 渲染、表单状态、调用同源 API | 直接 import Prisma、import `server/services/*`、读 `process.env` 中非 `NEXT_PUBLIC_` 变量 |
| Route Handler | `src/app/api/**` | 认证（`withOwner`）、Zod 校验、调用 service、映射 HTTP | 直接写 Prisma 查询、返回整个 Prisma 对象 |
| Service（用例层） | `src/server/services/**` | 业务规则、事务、审计、权限判定 | 感知 `Request`/`Response`、感知 React |
| Repository（数据访问） | `src/server/repositories/**` | Prisma 查询封装、`select`/`include` 白名单 | 业务规则 |
| Infrastructure | `src/server/db`、`src/server/auth`、`src/lib` | 客户端单例、哈希、日期、日志 | 业务编排 |

### 4.2 关键文件骨架（签名已定死，实现细节由工程师补全）

#### `src/lib/env.ts` — 服务端环境变量（唯一读取入口）

```ts
import "server-only";
import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET 必须至少 32 个字符"),
  SETUP_TOKEN: z.string().min(16).optional(),
  STORAGE_DIR: z.string().default("./storage/uploads"),
  BACKUP_DIR: z.string().default("./storage/backups"),
  DEFAULT_TIMEZONE: z.string().default("Asia/Shanghai"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  AI_ENABLED: z.enum(["true", "false"]).default("false"),
});

const parsed = serverEnvSchema.safeParse(process.env);
if (!parsed.success) {
  // 启动即失败，不允许"配置不对但继续跑"
  throw new Error(`环境变量校验失败: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
}

export const serverEnv = parsed.data;
export const isProduction = serverEnv.NODE_ENV === "production";
export const isTest = serverEnv.NODE_ENV === "test";
```

> 注意：`z.url()` / `z.email()` 是 Zod 4 的顶层 API（`z.string().url()` 已废弃）。全项目统一用 Zod 4 写法。

#### `src/server/db/client.ts` — Prisma 单例（防 dev 热重载多实例）

```ts
import "server-only";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";
import { serverEnv } from "@/lib/env";

export function createPrismaClient(databaseUrl: string = serverEnv.DATABASE_URL): PrismaClient {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  return new PrismaClient({
    adapter,
    log: serverEnv.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as { __personalOsPrisma?: PrismaClient };

export const prisma: PrismaClient = globalForPrisma.__personalOsPrisma ?? createPrismaClient();

if (serverEnv.NODE_ENV !== "production") {
  globalForPrisma.__personalOsPrisma = prisma;
}
```

> `createPrismaClient(url)` 供集成测试传入临时库路径使用；生产代码只 import `prisma`。
> **不要把 `prisma` 从任何 Client Component 可达的文件里导出**（`server-only` 会在构建期拦住，这是第二道保险）。

#### `src/lib/errors/error-codes.ts` 与 `app-error.ts` — 统一错误模型

```ts
// error-codes.ts
export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "SETUP_CLOSED",
  "RATE_LIMITED",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SETUP_CLOSED: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

// app-error.ts
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
  get status(): number { return ERROR_STATUS[this.code]; }

  static validation(message = "输入不合法", details?: unknown): AppError;
  static unauthenticated(message = "未登录或会话已失效"): AppError;
  static forbidden(message = "请求来源不被允许"): AppError;
  static notFound(message = "资源不存在"): AppError;
  static conflict(message: string, details?: unknown): AppError;
  static setupClosed(): AppError;              // "系统已完成初始化，setup 入口已关闭"
  static rateLimited(retryAfterSeconds: number): AppError;
  static internal(message = "服务器内部错误", cause?: unknown): AppError;
}

export function isAppError(e: unknown): e is AppError;
```

#### `src/lib/api/response.ts` — 统一响应体

```ts
export type ApiSuccess<T> = { data: T; meta?: Record<string, unknown> };
export type ApiFailure = { code: ErrorCode; message: string; details?: unknown };

export function ok<T>(data: T, init?: { status?: number; meta?: Record<string, unknown>; headers?: HeadersInit }): Response;
export function fail(error: unknown, opts?: { requestId?: string }): Response; // 内部把任意 throw 归一为 ApiFailure
```

约定：

- 成功：`{ "data": ..., "meta": { ... } }`，HTTP 200/201
- 失败：`{ "code": "VALIDATION_FAILED", "message": "邮箱格式不正确", "details": { "fieldErrors": {...} } }`
- **生产环境响应体永不包含 stack**；`fail()` 内部 `logger.error` 记录 `code + message + path + requestId`，不记录请求体

#### `src/lib/api/handler.ts` — Route Handler 包装器（签名定死）

```ts
import type { NextRequest } from "next/server";

/** 通用包装：捕获异常 → 映射 HTTP → 统一响应体 */
export function createRouteHandler<Ctx = unknown>(
  handler: (req: NextRequest, ctx: Ctx) => Promise<Response>,
): (req: NextRequest, ctx: Ctx) => Promise<Response>;

/** 需要认证的包装：同源校验 + 会话校验 + 注入 owner，未通过直接返回 401/403 */
export function withOwner<Ctx = unknown>(
  handler: (args: { req: NextRequest; ctx: Ctx; owner: AuthenticatedOwner }) => Promise<Response>,
): (req: NextRequest, ctx: Ctx) => Promise<Response>;

export type AuthenticatedOwner = {
  id: string;
  email: string;
  timezone: string;
  weekStartsOn: number;
  sessionId: string;
};
```

执行顺序（`withOwner` 内部，顺序不可调整）：

1. `assertSameOrigin(req)`（仅对非 GET/HEAD 生效）
2. 读 `pos_session` Cookie → 无则 `AppError.unauthenticated()`
3. `sessionService.validate(token)` → 无效则 `AppError.unauthenticated()`
4. 注入 `owner` 调业务 handler
5. 任何异常由 `createRouteHandler` 的 catch 归一

#### `src/server/auth/password.ts`

```ts
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id, // @node-rs/argon2 的 Algorithm 枚举
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

/** 生成 PHC 格式哈希串 */
export function hashPassword(plain: string): Promise<string>;

/** 校验；哈希串格式非法时返回 false 而不是抛错 */
export function verifyPassword(hash: string, plain: string): Promise<boolean>;

/** 密码策略：12–128 字符、非全空白、不得等于邮箱（忽略大小写） */
export function assertPasswordPolicy(plain: string, email: string): void; // 失败抛 AppError.validation
```

#### `src/server/auth/tokens.ts`

```ts
/** 32 字节 CSPRNG → base64url（43 字符）。只在 Set-Cookie 中出现一次 */
export function generateSessionToken(): string;

/** HMAC-SHA256(AUTH_SECRET, token) → hex */
export function hashSessionToken(token: string): string;

/** 用于日志/限速的不可逆摘要 */
export function sha256Hex(input: string): string;

/** 从请求头取客户端 IP（x-forwarded-for 首段，取不到返回 "local"） */
export function getClientIp(req: Request): string;
```

#### `src/server/auth/session.ts`

```ts
export type SessionRecord = {
  id: string;
  ownerId: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
};

export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;      // 7 天
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 天
export const SESSION_RENEW_THRESHOLD_MS = SESSION_IDLE_MS / 2;

export function createSession(ownerId: string, meta: { userAgent?: string; ip?: string }):
  Promise<{ token: string; expiresAt: Date }>;

/** 校验并（按需）延长；返回 null 表示无效 */
export function validateSession(token: string): Promise<{ session: SessionRecord; owner: AuthenticatedOwner } | null>;

export function revokeSession(sessionId: string): Promise<void>;

/** 撤销某 owner 的全部会话，可保留一个（改密时用） */
export function revokeAllSessions(ownerId: string, exceptSessionId?: string): Promise<number>;

/** 清理已过期会话（Phase 0 供 health/运维脚本调用） */
export function purgeExpiredSessions(): Promise<number>;
```

#### `src/server/auth/cookie.ts`

```ts
export const SESSION_COOKIE_NAME = "pos_session";

/** 用 next/headers 的 cookies()（Next 16 中必须 await） */
export function setSessionCookie(token: string, expiresAt: Date): Promise<void>;
export function clearSessionCookie(): Promise<void>;
export function readSessionCookie(): Promise<string | null>;
```

Cookie 属性：`httpOnly: true, sameSite: "lax", path: "/", secure: serverEnv.APP_URL.startsWith("https://")`。

#### `src/server/auth/rate-limit.ts`

```ts
export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

/** 抛 AppError.rateLimited 表示当前被锁 */
export function assertLoginAllowed(email: string, ip: string): Promise<void>;
export function recordLoginFailure(email: string, ip: string): Promise<void>;
export function clearLoginFailures(email: string, ip: string): Promise<void>;
```

#### `src/server/services/auth-service.ts`（用例唯一入口）

```ts
export const authService = {
  /** setup 是否仍可用（owner 不存在 且 SETUP_TOKEN 校验通过） */
  isSetupRequired(): Promise<boolean>,

  /** 创建唯一 owner；已存在则抛 AppError.setupClosed() */
  createOwner(input: { email: string; password: string; timezone?: string; setupToken?: string }):
    Promise<{ owner: AuthenticatedOwner; sessionToken: string; expiresAt: Date }>,

  /** 登录；被限速抛 rateLimited，凭据错误抛 unauthenticated（不区分"用户不存在"和"密码错"） */
  login(input: { email: string; password: string; ip: string; userAgent?: string }):
    Promise<{ owner: AuthenticatedOwner; sessionToken: string; expiresAt: Date }>,

  logout(sessionId: string): Promise<void>,

  /** 改密：校验旧密码 → 更新哈希 → 撤销其它会话 */
  changePassword(input: { ownerId: string; sessionId: string; currentPassword: string; newPassword: string }): Promise<void>,

  /** 供 withOwner 使用 */
  validate(token: string): Promise<{ owner: AuthenticatedOwner; sessionId: string } | null>,
};
```

#### `src/server/auth/current-owner.ts`（RSC 侧）

```ts
/** 在 Server Component / Layout 中调用；未登录时 redirect("/login") */
export function requireOwner(): Promise<AuthenticatedOwner>;

/** 只查询不跳转，用于根路径分流 */
export function getOptionalOwner(): Promise<AuthenticatedOwner | null>;
```

#### `src/lib/logger.ts`

```ts
type LogFields = Record<string, unknown>;

export const logger = {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, error?: unknown, fields?: LogFields): void;
};

/** 递归脱敏：password/passwordHash/token/authorization/cookie/secret/apiKey → "[REDACTED]" */
export function redact(value: unknown): unknown;
```

日志规范（硬约束）：

- 输出 JSON 行，字段固定为 `{ ts, level, msg, ...fields }`
- **永不记录**：密码明文、`passwordHash`、session token、`tokenHash`、`AUTH_SECRET`、Cookie 头、完整请求体
- `error` 级别记录 `code`、`status`、`path`、`requestId`，不记录 stack（开发环境可记 stack，用 `NODE_ENV` 判断）

#### `src/lib/dates/*`（接口定死，见 §6）

#### `src/modules/auth/schemas.ts`

```ts
export const emailSchema = z.email().max(254).transform((v) => v.trim().toLowerCase());
export const passwordSchema = z.string().min(12).max(128);
export const timezoneSchema = z.string().refine(isValidTimeZone, "无效的 IANA 时区");

export const setupInputSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  timezone: timezoneSchema.optional(),
  setupToken: z.string().optional(),
});

export const loginInputSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const changePasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type SetupInput = z.infer<typeof setupInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
```

#### `src/proxy.ts`（Next 16，原 middleware）

```ts
import { NextResponse, type NextRequest } from "next/server";

/**
 * 只做"乐观重定向"：没有会话 Cookie 且访问 (app) 路由 → 跳 /login。
 * 真正的鉴权在 (app)/layout.tsx 的 requireOwner() 与每个 Route Handler 的 withOwner()。
 * 理由：proxy 不应依赖数据库；且仅靠 proxy 做鉴权存在被绕过的历史教训（CVE-2025-29927）。
 */
export function proxy(req: NextRequest): NextResponse;

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
```

### 4.3 命名与导入规则

| 项 | 规则 |
|---|---|
| 路径别名 | `@/*` → `./src/*`（`tsconfig.json` 的 `paths`，同时被 `vite-tsconfig-paths` 继承） |
| 生成代码导入 | `@/generated/prisma/client`（服务端）、`@/generated/prisma/enums`（前后端共用枚举，如需要） |
| 文件命名 | 组件 `PascalCase.tsx`；其余 `kebab-case.ts`；路由目录 `kebab-case`（Next 约定） |
| 类型命名 | DTO 用 `XxxDto`；Zod 推断类型用 `XxxInput`；数据库模型直接用 Prisma 生成的类型 |
| 服务导出 | 每个 service 导出**单个对象**（`authService`），不导出裸函数，便于 mock |
| 禁止 | 禁止 `export default` 于 service/repository/lib；禁止 `any`（`tsconfig` 已开 `noImplicitAny`，用 `unknown` + Zod 解析） |
| 事务 | 多表写入必须 `prisma.$transaction(async (tx) => ...)`，service 内完成，不跨层 |

### 4.4 DTO 与 Prisma 模型的边界

- **Route Handler 绝不直接返回 Prisma 模型对象**。必须经过 `modules/<domain>/dto.ts` 的 `toXxxDto(model)` 映射（Phase 0 只有 `toOwnerDto`）。
- 任何含 `passwordHash` / `tokenHash` 的模型，映射函数必须显式列举输出字段（白名单），禁止 `...model` 展开。

---

## 5. 认证与初始化流程

### 5.1 时序图

见 `docs/architecture/sequence-diagram.mermaid`，同时内嵌如下：

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户浏览器
    participant P as proxy.ts
    participant Page as RSC (setup/login/(app) layout)
    participant H as Route Handler
    participant S as authService
    participant PW as password.ts
    participant TK as tokens.ts
    participant DB as Prisma + SQLite
    participant C as Cookie (pos_session)

    Note over U,DB: ① 首次启动：创建唯一所有者
    U->>Page: GET /setup
    Page->>S: isSetupRequired()
    S->>DB: count(owner_account)
    alt count = 0
        Page-->>U: 渲染 SetupForm
        U->>H: POST /api/auth/setup {email, password, setupToken?}
        H->>H: assertSameOrigin() + setupInputSchema.parse()
        H->>S: createOwner()
        S->>S: 校验 SETUP_TOKEN（若配置）
        S->>PW: assertPasswordPolicy() + hashPassword()
        PW-->>S: PHC 哈希串
        S->>DB: INSERT owner_account (singletonKey=1)
        Note right of DB: 唯一约束保证只能一行
        S->>TK: generateSessionToken() + hashSessionToken()
        S->>DB: INSERT session(tokenHash, expiresAt, absoluteExpiresAt)
        S->>DB: INSERT audit_event(action="OWNER_CREATED")
        S-->>H: {owner, sessionToken, expiresAt}
        H->>C: setSessionCookie(token)
        H-->>U: 201 {data:{owner}}
    else count >= 1
        Page-->>U: 404（setup 入口已永久关闭）
    end

    Note over U,DB: ② 登录
    U->>Page: GET /login
    U->>H: POST /api/auth/login {email, password}
    H->>H: assertSameOrigin() + loginInputSchema.parse()
    H->>S: login({email, password, ip})
    S->>DB: SELECT auth_throttle WHERE key
    alt 被锁定
        S-->>H: AppError.rateLimited(retryAfter)
        H-->>U: 429 + Retry-After
    else 未锁定
        S->>DB: SELECT owner_account WHERE email
        S->>PW: verifyPassword(hash, password)
        alt 失败
            S->>DB: UPSERT auth_throttle(failureCount+1)
            S->>DB: INSERT audit_event(action="LOGIN_FAILED")
            S-->>H: AppError.unauthenticated()
            H-->>U: 401 {code:"UNAUTHENTICATED"}
        else 成功
            S->>DB: DELETE auth_throttle WHERE key
            S->>TK: generateSessionToken() + hashSessionToken()
            S->>DB: INSERT session(...)
            S->>DB: UPDATE owner_account SET lastLoginAt
            S->>DB: INSERT audit_event(action="LOGIN_SUCCEEDED")
            S-->>H: {owner, sessionToken, expiresAt}
            H->>C: setSessionCookie(token)
            H-->>U: 200 {data:{owner}}
        end
    end

    Note over U,DB: ③ 访问受保护页面 / 接口
    U->>P: GET /dashboard (Cookie: pos_session)
    alt 无 Cookie
        P-->>U: 302 /login
    else 有 Cookie
        P->>Page: 放行
        Page->>S: requireOwner() → validate(token)
        S->>TK: hashSessionToken(token)
        S->>DB: SELECT session WHERE tokenHash
        alt 不存在 / revokedAt != null / expiresAt < now
            Page-->>U: redirect("/login")（并清除 Cookie）
        else 有效
            opt 已过半 TTL
                S->>DB: UPDATE session SET lastUsedAt, expiresAt += 7d
            end
            Page->>DB: 查询页面数据（Phase 0 无业务数据，仅 owner 信息）
            Page-->>U: 200 HTML
        end
    end
    U->>H: POST /api/settings (PATCH)
    H->>H: assertSameOrigin()
    H->>S: validate(token) → owner
    H->>DB: UPDATE owner_account SET timezone...
    H-->>U: 200 {data:{...}}

    Note over U,DB: ④ 退出登录
    U->>H: POST /api/auth/logout
    H->>S: logout(sessionId)
    S->>DB: UPDATE session SET revokedAt = now()
    H->>C: clearSessionCookie()
    H-->>U: 204
```

### 5.2 "只允许一个所有者"的两道保证

| 层 | 机制 | 可被绕过的情形 |
|---|---|---|
| 数据库层 | `owner_account.singletonKey Int @unique @default(1)`：第二行插入必然唯一约束冲突（`P2002`） | 无（除非手工改库） |
| 业务层 | `authService.createOwner()` 先 `count()`，> 0 抛 `AppError.setupClosed()`；并把 `P2002` 也映射为 `setupClosed()` | 并发首启（两人同时 setup）：由 DB 唯一约束兜底，后者拿到 409 |
| 入口层 | `GET /setup` 在 owner 存在时 `notFound()`；`POST /api/auth/setup` 同样 409 | 无 |
| 额外门禁 | 可选 `SETUP_TOKEN` 环境变量：设置后 setup 请求必须携带匹配值（公网部署建议设置） | 无（未配置时退化为"仅 DB 状态"） |

**"永久关闭"的定义**：不存在任何配置开关能把 setup 重新打开。需要重置时只能走运维手段（Phase 1 提供 `scripts/reset-owner.ts`，Phase 0 不提供，README 写明"删库重建 = 唯一重置方式，先备份"）。

### 5.3 类图

见 `docs/architecture/class-diagram.mermaid`，内嵌：

```mermaid
classDiagram
    class OwnerAccount {
        +String id
        +Int singletonKey
        +String email
        +String passwordHash
        +String timezone
        +String locale
        +Int weekStartsOn
        +String dateFormat
        +String theme
        +DateTime lastLoginAt
        +DateTime createdAt
        +DateTime updatedAt
    }
    class Session {
        +String id
        +String tokenHash
        +String ownerId
        +DateTime expiresAt
        +DateTime absoluteExpiresAt
        +DateTime revokedAt
        +DateTime lastUsedAt
    }
    class AuthThrottle {
        +String key
        +Int failureCount
        +DateTime lockedUntil
    }
    class AuthenticatedOwner {
        +String id
        +String email
        +String timezone
        +Int weekStartsOn
        +String sessionId
    }
    class AuthService {
        +isSetupRequired() Promise~boolean~
        +createOwner(input) Promise~AuthResult~
        +login(input) Promise~AuthResult~
        +logout(sessionId) Promise~void~
        +changePassword(input) Promise~void~
        +validate(token) Promise~AuthResult | null~
    }
    class PasswordHasher {
        +ARGON2_OPTIONS
        +hashPassword(plain) Promise~string~
        +verifyPassword(hash, plain) Promise~boolean~
        +assertPasswordPolicy(plain, email) void
    }
    class TokenService {
        +generateSessionToken() string
        +hashSessionToken(token) string
        +sha256Hex(input) string
        +getClientIp(req) string
    }
    class SessionManager {
        +createSession(ownerId, meta) Promise~SessionIssued~
        +validateSession(token) Promise~SessionValid | null~
        +revokeSession(id) Promise~void~
        +revokeAllSessions(ownerId, exceptId) Promise~int~
        +purgeExpiredSessions() Promise~int~
    }
    class LoginRateLimiter {
        +assertLoginAllowed(email, ip) Promise~void~
        +recordLoginFailure(email, ip) Promise~void~
        +clearLoginFailures(email, ip) Promise~void~
    }
    class OwnerRepository {
        +count() Promise~int~
        +findByEmail(email) Promise~OwnerAccount | null~
        +create(data) Promise~OwnerAccount~
        +updateLastLogin(id) Promise~void~
        +updatePassword(id, hash) Promise~void~
        +updatePreferences(id, prefs) Promise~void~
    }
    class SessionRepository {
        +create(data) Promise~Session~
        +findByTokenHash(hash) Promise~Session | null~
        +touch(id, expiresAt) Promise~void~
        +revoke(id) Promise~void~
        +revokeAllForOwner(ownerId, exceptId) Promise~int~
    }
    class AuditService {
        +record(event) Promise~void~
    }
    class DateUtility {
        +nowUtc() Date
        +toLocalDate(instant, tz) string
        +localDayRange(date, tz) UtcRange
        +localWeekRange(date, tz, weekStartsOn) UtcRange
        +addLocalDays(date, days) string
        +isValidTimeZone(tz) boolean
        +formatInTimeZone(instant, tz, opts) string
    }
    class AppError {
        +ErrorCode code
        +int status
        +string message
        +unknown details
        +validation() AppError
        +unauthenticated() AppError
        +setupClosed() AppError
        +rateLimited(retryAfter) AppError
    }

    OwnerAccount "1" --> "0..*" Session : has
    AuthService --> PasswordHasher
    AuthService --> TokenService
    AuthService --> SessionManager
    AuthService --> OwnerRepository
    AuthService --> LoginRateLimiter
    AuthService --> AuditService
    SessionManager --> SessionRepository
    SessionManager --> TokenService
    AuthService ..> AppError : throws
    OwnerRepository ..> OwnerAccount
    SessionRepository ..> Session
    LoginRateLimiter ..> AuthThrottle
```

### 5.4 认证端点清单（Phase 0 全部实现）

| Method | Path | 鉴权 | 请求体 | 成功响应 | 主要失败码 |
|---|---|---|---|---|---|
| GET | `/api/health` | 无 | — | `{data:{status,db,version}}` | 503 `INTERNAL` |
| POST | `/api/auth/setup` | 无（DB 状态门禁 + 可选 SETUP_TOKEN） | `{email,password,timezone?,setupToken?}` | 201 `{data:{owner}}` + Set-Cookie | 400 / 409 `SETUP_CLOSED` |
| POST | `/api/auth/login` | 无 | `{email,password}` | 200 `{data:{owner}}` + Set-Cookie | 401 / 429 `RATE_LIMITED` |
| POST | `/api/auth/logout` | 需会话 | — | 204 | 401 |
| GET | `/api/auth/session` | 需会话 | — | 200 `{data:{owner}}` | 401 |
| POST | `/api/auth/change-password` | 需会话 | `{currentPassword,newPassword}` | 204 | 400 / 401 / 429 |
| GET | `/api/settings` | 需会话 | — | 200 `{data:{timezone,weekStartsOn,dateFormat,theme,locale}}` | 401 |
| PATCH | `/api/settings` | 需会话 | 同上，部分字段 | 200 `{data:{...}}` | 400 / 401 |

---

## 6. 时间与时区约定

### 6.1 三条铁律

1. **所有 `DateTime` 字段存 UTC**，数据库里不出现"本地时间"。写入一律 `new Date()`（本身就是 UTC 毫秒）。
2. **"某一天"用 `YYYY-MM-DD` 字符串**（`DailyReview.localDate`、`WeeklyReview.weekStartLocalDate`），**不要**把它当 UTC 午夜时间戳存来存去。
3. **时区边界只能由 `src/lib/dates` 计算**。任何页面、服务里出现手写 `new Date().getDate()` 或 `toISOString().slice(0,10)` 都是 bug（后者是 UTC 日期，不是用户日期）。

### 6.2 `src/lib/dates` 接口（签名定死）

```ts
// local-date.ts
export type LocalDate = string; // 严格 YYYY-MM-DD
export function isValidLocalDate(value: string): value is LocalDate;
export function isValidTimeZone(tz: string): boolean;             // 用 Intl.DateTimeFormat 试探
export function nowUtc(): Date;
export function toLocalDate(instant: Date, timeZone: string): LocalDate;
export function addLocalDays(date: LocalDate, days: number): LocalDate;
export function diffLocalDays(a: LocalDate, b: LocalDate): number;

// range.ts
export type UtcRange = { startUtc: Date; endUtcExclusive: Date };
export type LocalRange = { startLocalDate: LocalDate; endLocalDate: LocalDate };
export function localDayRange(date: LocalDate, timeZone: string): UtcRange;
export function localWeekRange(
  date: LocalDate,
  timeZone: string,
  weekStartsOn: 0 | 1, // 0=周日 1=周一；默认 1
): LocalRange & UtcRange;
export function localMonthRange(date: LocalDate, timeZone: string): LocalRange & UtcRange;

// format.ts
export function formatInTimeZone(
  instant: Date,
  timeZone: string,
  options?: Intl.DateTimeFormatOptions,
): string;
export function formatLocalDateHuman(date: LocalDate, locale: string): string; // 2026-12-01 → 2026年12月1日
```

实现要点（工程师注意）：

- 只用 `Intl.DateTimeFormat` + `Date`，不引入日期库
- `localDayRange` 的 `endUtcExclusive` 是**次日零点**（半开区间），不要用 `23:59:59.999`
- DST 跨越日（如 `America/New_York` 的 3 月第二个周日）必须测：当天只有 23 小时
- 周范围用 `weekStartsOn` 参数，**不要**在函数内部读环境变量或全局配置

### 6.3 Phase 0 需要落地的部分

- 上述工具函数**完整实现**（它们是纯函数，测试成本低、后续收益大）
- `OwnerAccount` 上的偏好字段（`timezone` / `locale` / `weekStartsOn` / `dateFormat` / `theme`）已建好
- `/api/settings` 的 GET/PATCH + 设置页表单（T08）
- **不实现**任何统计与复盘区间计算（Phase 2 才用）

### 6.4 单元测试要求（T08 验收）

`tests/unit/dates.test.ts` 至少覆盖：

1. `toLocalDate` 跨时区：`2026-12-01T16:30:00Z` 在 `Asia/Shanghai` 是 `2026-12-02`，在 `UTC` 是 `2026-12-01`
2. `localDayRange` 在 `Asia/Shanghai` 下 `2026-12-01` → `[2026-11-30T16:00:00Z, 2026-12-01T16:00:00Z)`
3. DST：`America/New_York` 春季前跳日，日区间长度 = 23 小时
4. `localWeekRange` 在 `weekStartsOn=1` 与 `0` 下分别返回不同的周首日
5. `addLocalDays` 跨月、跨年
6. `isValidTimeZone("Asia/Shanghai") === true`、`("Mars/Base") === false`

---

## 7. Docker 与持久化

### 7.1 路径约定

| 内容 | 容器内路径 | 宿主机 |
|---|---|---|
| SQLite 数据库 | `/app/data/personal-os.db` | 命名卷 `personal-os-data` 或 `./data` 绑定挂载 |
| 上传文件 | `/app/data/uploads/` | 同上 |
| 备份 | `/app/data/backups/` | 同上 |
| 日志 | 标准输出（`docker logs`），**不写文件** | — |

`DATABASE_URL=file:/app/data/personal-os.db`（**绝对路径**，不要用相对路径，否则解析到 `WORKDIR` 之外）。

### 7.2 Dockerfile（多阶段 + standalone）

```dockerfile
# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
RUN corepack enable && apk add --no-cache libc6-compat sqlite
WORKDIR /app

# ---- 依赖 ----
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# ---- 构建 ----
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm prisma generate && pnpm build

# ---- 迁移专用（保留完整 node_modules 与 prisma CLI）----
FROM base AS migrator
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml prisma.config.ts ./
COPY prisma ./prisma
CMD ["pnpm", "prisma", "migrate", "deploy"]

# ---- 运行（standalone，最小体积）----
FROM base AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /app/data/uploads /app/data/backups && chown -R nextjs:nodejs /app/data
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
```

### 7.3 compose.yaml

```yaml
services:
  migrate:
    build:
      context: .
      target: migrator
    environment:
      DATABASE_URL: file:/app/data/personal-os.db
    volumes:
      - personal-os-data:/app/data
    restart: "no"

  app:
    build:
      context: .
      target: runner
    depends_on:
      migrate:
        condition: service_completed_successfully
    environment:
      NODE_ENV: production
      APP_URL: ${APP_URL:-http://localhost:3000}
      DATABASE_URL: file:/app/data/personal-os.db
      AUTH_SECRET: ${AUTH_SECRET:?AUTH_SECRET 必须设置（>=32 字符随机串）}
      SETUP_TOKEN: ${SETUP_TOKEN:-}
      DEFAULT_TIMEZONE: ${DEFAULT_TIMEZONE:-Asia/Shanghai}
      STORAGE_DIR: /app/data/uploads
      BACKUP_DIR: /app/data/backups
      AI_ENABLED: "false"
    ports:
      - "3000:3000"
    volumes:
      - personal-os-data:/app/data
    restart: unless-stopped

volumes:
  personal-os-data:
```

**为什么单独拆 `migrate` 服务**：runner 是 standalone 镜像，不含 `prisma` CLI。用 `service_completed_successfully` 让迁移"跑完即退"，应用只在迁移成功后启动，避免应用先起来连到空库。

### 7.4 macOS 上 SQLite 放在挂载卷的注意事项

1. **首选命名卷**（上面 compose 的默认做法）。Docker Desktop 的命名卷在 VM 内部文件系统上，SQLite 的 WAL/文件锁行为正常。
2. 如果坚持绑定挂载（`./data:/app/data`）：
   - 必须挂到 **APFS 本地磁盘**目录，不要挂到 SMB/NFS/iCloud Drive/外置 HFS+ 盘
   - 绑定挂载经过 gRPC-FUSE / virtiofs 转发，SQLite 的 `fcntl` 锁在某些版本上不完整，可能出现 `SQLITE_BUSY` 或 WAL 恢复问题；表现为偶发 `database is locked`
   - 出现该现象时的处置：换命名卷；或把 `journal_mode` 降级为 `DELETE`（牺牲并发，单用户可接受）
3. **不要把 `data/` 放进 iCloud/Obsidian 同步目录**——同步服务会在 SQLite 写入过程中复制文件，造成损坏。**仓库已迁至 `/Users/bing/personal-os`，不在同步目录内**（早期版本曾位于 Obsidian 库，已迁出）。即便如此，仍推荐开发时把 `DATABASE_URL` 指向仓库外的绝对路径（如 `~/.personal-os-data/personal-os.db`），避免仓库被整体复制/备份时损坏数据库；已定案并写进 README §2.3。

### 7.5 "容器重建后数据仍在"的验证脚本

`scripts/verify-docker.sh`（T10 交付）：

```bash
#!/usr/bin/env bash
set -euo pipefail
BASE=http://localhost:3000

echo "1) 启动"
docker compose up -d --build
until curl -fsS "$BASE/api/health" >/dev/null; do sleep 2; done

echo "2) 创建 owner（首次初始化）"
curl -fsS -X POST "$BASE/api/auth/setup" -H 'content-type: application/json' \
  -d '{"email":"owner@example.com","password":"a-very-long-password-1"}' >/dev/null

echo "3) 登录并保存 cookie"
curl -fsS -c /tmp/pos-cookie.txt -X POST "$BASE/api/auth/login" \
  -H 'content-type: application/json' \
  -d '{"email":"owner@example.com","password":"a-very-long-password-1"}' >/dev/null

echo "4) 会话有效"
curl -fsS -b /tmp/pos-cookie.txt "$BASE/api/auth/session" | grep -q owner@example.com

echo "5) 记录数据指纹"
BEFORE=$(docker compose exec -T app sh -c 'ls -l /app/data && md5sum /app/data/personal-os.db' | md5)

echo "6) 销毁容器（保留卷）并重建"
docker compose down
docker compose up -d
until curl -fsS "$BASE/api/health" >/dev/null; do sleep 2; done

echo "7) 重建后仍可登录（setup 仍关闭）"
curl -fsS -c /tmp/pos-cookie2.txt -X POST "$BASE/api/auth/login" \
  -H 'content-type: application/json' \
  -d '{"email":"owner@example.com","password":"a-very-long-password-1"}' >/dev/null
curl -fsS -b /tmp/pos-cookie2.txt "$BASE/api/auth/session" | grep -q owner@example.com
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/setup" \
  -H 'content-type: application/json' -d '{"email":"x@y.com","password":"aaaaaaaaaaaa"}')
[ "$CODE" = "409" ] || { echo "FAIL: setup 未被关闭 ($CODE)"; exit 1; }

echo "PASS: 容器重建后数据保留，setup 保持关闭"
```

---

## 8. 质量门禁

### 8.1 `package.json` scripts（确切内容）

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint .",
    "lint:fix": "eslint . --fix",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:integration": "vitest run --config vitest.integration.config.ts",
    "test:e2e": "playwright test",
    "verify": "pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm build",
    "db:generate": "prisma generate",
    "db:migrate": "prisma migrate dev && prisma generate",
    "db:deploy": "prisma migrate deploy",
    "db:status": "prisma migrate status",
    "db:studio": "prisma studio",
    "db:check": "tsx scripts/db-check.ts"
  }
}
```

**四条门禁命令的确切定义**：

| 命令 | 定义 | 通过标准 |
|---|---|---|
| `pnpm lint` | `eslint .`（flat config，含 next core-web-vitals + typescript + prettier 兼容） | 退出码 0，0 error（warning 允许但需在 PR 说明） |
| `pnpm typecheck` | `tsc --noEmit`（strict + noUncheckedIndexedAccess） | 退出码 0 |
| `pnpm test` | `vitest run`（单元测试，无 DB、无网络） | 全绿 |
| `pnpm build` | `next build`（Turbopack） | 退出码 0，产出 `.next/standalone/server.js` |

`pnpm verify` 是提交前必须跑的总门禁。

### 8.2 测试数据库隔离（硬要求）

- **绝不允许**测试连 `storage/personal-os.db`
- 集成测试启动时：`fs.mkdtemp(path.join(os.tmpdir(), "personal-os-test-"))` → `DATABASE_URL=file:<tmp>/test.db` → `execSync("pnpm prisma migrate deploy", { env })` → 用 `createPrismaClient(url)` 建客户端
- 结束后：关闭客户端 + `fs.rm(tmpDir, { recursive: true, force: true })`
- 集成测试串行执行（`vitest.integration.config.ts` 里 `poolOptions: { threads: { singleThread: true } }` 或 `fileParallelism: false`），避免同一临时库被并发写

`tests/helpers/test-db.ts` 骨架：

```ts
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPrismaClient } from "@/server/db/client";

export async function createTestDatabase(): Promise<{
  prisma: ReturnType<typeof createPrismaClient>;
  url: string;
  cleanup: () => Promise<void>;
}>;
```

### 8.3 E2E

- `playwright.config.ts`：`webServer` 启动 `pnpm dev`（`reuseExistingServer: !process.env.CI`），`baseURL: http://localhost:3000`
- E2E 使用**独立的 `DATABASE_URL`**（`file:./storage/e2e.db`，每次 `test:e2e` 前删除），避免污染开发库
- Phase 0 只需 1 条用例：`setup → dashboard → logout → login → dashboard`

### 8.4 CI：v0.1 不做

**决策：不建 `.github/workflows`**。理由：

1. 单开发者 + 单机自托管，`pnpm verify` 已是同一套门禁，本地跑一次成本 < 1 分钟
2. 仓库尚未确定托管平台（可能在个人 Git 服务器），现在写 GitHub Actions 可能是废纸
3. Phase 0 引入 CI 会额外牵扯缓存配置、Secret 配置，与"尽快稳定工具链"目标冲突

**替代方案**：提供 `pnpm verify` 作为唯一门禁命令；README 写明"提交前必须 `pnpm verify` 全绿"。Phase 3 或用户明确要求时再加 CI（届时只需一行 `run: pnpm verify`）。

### 8.5 格式化与 lint 配置文件

`eslint.config.mjs`（Next 16 官方 flat config 写法）：

```js
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/generated/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);
```

> 若 `eslint-config-next/core-web-vitals` 的导入形态与预期不符（报"不是数组"），用 `node -e "import('eslint-config-next/core-web-vitals').then(m=>console.log(Object.keys(m)))"` 确认实际导出后再调整——T01 的验收就是 `pnpm lint` 退出码 0，形态以实际导出为准。

`.prettierrc.json`：

```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 100,
  "plugins": ["prettier-plugin-tailwindcss"]
}
```

`tsconfig.json` 关键项：

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] },
    "baseUrl": "."
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules", "src/generated"]
}
```

> `exclude` 掉 `src/generated` 是为了不让 Prisma 生成代码参与我们自己代码的 lint/类型检查（它自带类型，被引用时仍会检查）。若 `tsc` 因引用缺失报错，改为保留 include 但在 eslint 中忽略。

---

## 9. 任务列表（按实现顺序，共 11 个任务）

> 粒度原则：每个任务工程师一次能写完并自验；每个任务结束时 `pnpm lint && pnpm typecheck && pnpm build` 必须仍绿。

### T01 — 工程脚手架、依赖安装、工具链跑通（**第一个任务**）

| 项 | 内容 |
|---|---|
| 目标 | 从空目录得到一个能 `dev` / `build` / `lint` / `typecheck` / `test` 的 Next 16 骨架。**先证明工具链装得上、跑得通，再写业务** |
| 涉及文件 | `package.json`、`pnpm-lock.yaml`、`.npmrc`（`save-exact=true`）、`tsconfig.json`、`next.config.ts`、`postcss.config.mjs`、`eslint.config.mjs`、`.prettierrc.json`、`.prettierignore`、`.editorconfig`、`.gitignore`、`src/app/layout.tsx`、`src/app/page.tsx`、`src/app/globals.css`、`src/app/api/health/route.ts`（先返回静态 ok）、`vitest.config.ts`、`vitest.integration.config.ts`、`tests/unit/smoke.test.ts`、`README.md`（骨架）、`public/.gitkeep`、`storage/.gitkeep` |
| 关键配置 | `next.config.ts`：`output: "standalone"`、`serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"]`、`reactStrictMode: true`；**不写** `eslint` 字段、不写 webpack 配置 |
| 验收标准 | ① `pnpm install` 成功（peer warning 可接受，error 不可）；② `pnpm lint` 退出 0；③ `pnpm typecheck` 退出 0；④ `pnpm test` 1 个 smoke 用例通过；⑤ `pnpm build` 成功且存在 `.next/standalone/server.js`；⑥ `pnpm dev` 后 `curl -s localhost:3000/api/health` 返回 `{"data":{"status":"ok"}}`，浏览器访问 `/` 返回 200；⑦ `git init` 后首次提交，`git status` 干净，`.env`/`node_modules`/`.next`/`storage/*.db` 未入库 |
| 依赖 | 无 |
| 优先级 | P0 |

### T02 — Prisma + SQLite 基座（schema、首个 migration、单例、env）

| 项 | 内容 |
|---|---|
| 目标 | 建库成功、19 张表就位、Prisma 单例可用、环境变量 fail-fast |
| 涉及文件 | `prisma/schema.prisma`（§3.2 全文）、`prisma/migrations/**`（生成）、`prisma.config.ts`、`src/lib/env.ts`、`src/server/db/client.ts`、`src/lib/schemas/common.ts`、`.env.example`、`.env`（本地，不入库）、`scripts/db-check.ts`、`tests/unit/env.test.ts`（可选） |
| 关键点 | `package.json` 加 `"type": "module"`；`.env.example` 只放空值/非密默认值；`DATABASE_URL` 默认指向 `storage/personal-os.db` |
| 验收标准 | ① `pnpm db:migrate` 成功；② `sqlite3 storage/personal-os.db ".tables"` 输出包含 §3.2 全部 19 张表；③ `pnpm db:generate` 产出 `src/generated/prisma/client.ts`；④ `pnpm db:check` 打印 `ok tables=19`；⑤ `pnpm build` 仍成功；⑥ 故意把 `AUTH_SECRET` 置空后启动，进程报错退出（fail-fast 生效） |
| 备注 | 若 `tsx scripts/db-check.ts` 报 `Cannot find module './internal/class.js'`，按 §1.3 风险 11 处理 |
| 依赖 | T01 |
| 优先级 | P0 |

### T03 — 错误模型、统一响应体、日志、Route Handler 包装器

| 项 | 内容 |
|---|---|
| 目标 | 全项目只有一种错误表达方式、一种响应格式、一种日志方式 |
| 涉及文件 | `src/lib/errors/error-codes.ts`、`src/lib/errors/app-error.ts`、`src/lib/api/response.ts`、`src/lib/api/handler.ts`（`createRouteHandler`）、`src/lib/logger.ts`、`tests/unit/errors.test.ts` |
| 验收标准 | ① 单测覆盖：每个 `ErrorCode` 映射到正确 HTTP 状态；`fail()` 输出结构为 `{code,message,details?}` 且不含 stack；`redact()` 把 `password/passwordHash/token/authorization/cookie/secret` 替换为 `[REDACTED]`；② `createRouteHandler` 抛 `AppError` → 对应状态码；抛普通 `Error` → 500 且响应体无 stack；③ `pnpm test` 绿 |
| 依赖 | T01 |
| 优先级 | P0 |

### T04 — 认证内核：密码哈希、Token、会话、仓储、服务

| 项 | 内容 |
|---|---|
| 目标 | 不经过 HTTP，纯服务层即可完成"建 owner / 登录 / 校验 / 撤销 / 改密" |
| 涉及文件 | `src/server/auth/password.ts`、`src/server/auth/tokens.ts`、`src/server/auth/session.ts`、`src/server/auth/cookie.ts`、`src/server/repositories/owner-repository.ts`、`src/server/repositories/session-repository.ts`、`src/server/services/auth-service.ts`、`src/modules/auth/schemas.ts`、`src/server/audit/audit-service.ts`、`tests/unit/auth-password.test.ts`、`tests/unit/auth-tokens.test.ts` |
| 验收标准 | ① 单测：同一密码两次哈希不同但都能校验通过；错误密码返回 false；损坏哈希串返回 false 而不抛；密码 <12 字符被拒；token 长度 43 且两次不同；`hashSessionToken` 稳定且不可逆（同 token 同结果）；② 手工脚本验证：在临时库里 `createOwner` 两次，第二次抛 `SETUP_CLOSED`；③ `pnpm test` 绿 |
| 依赖 | T02、T03 |
| 优先级 | P0 |

### T05 — 认证路由层：setup / login / logout / session / change-password / 限速 / 同源校验

| 项 | 内容 |
|---|---|
| 目标 | 六个端点可用，安全属性可被 curl 直接验证 |
| 涉及文件 | `src/server/auth/origin.ts`、`src/server/auth/rate-limit.ts`、`src/server/auth/guard.ts`、`src/app/api/auth/setup/route.ts`、`src/app/api/auth/login/route.ts`、`src/app/api/auth/logout/route.ts`、`src/app/api/auth/session/route.ts`、`src/app/api/auth/change-password/route.ts`、`tests/helpers/test-db.ts`、`tests/integration/auth-routes.test.ts` |
| 验收标准 | ① `POST /api/auth/setup` 201 且 `Set-Cookie` 含 `HttpOnly`、`SameSite=Lax`、`Path=/`；② 再次 setup → 409 `SETUP_CLOSED`；③ 错误密码 5 次 → 第 6 次 429 且带 `Retry-After`；④ 正确密码 200；⑤ `GET /api/auth/session` 带 Cookie 200 / 不带 401；⑥ `POST /api/auth/logout` 后原 Cookie 访问 session 返回 401；⑦ 伪造 `Origin: https://evil.com` 的 POST 返回 403；⑧ `change-password` 成功后其它会话失效、当前会话仍有效；⑨ `pnpm test:integration` 绿，且跑完后 `storage/personal-os.db` 的 mtime 未变（证明用的是临时库） |
| 依赖 | T04 |
| 优先级 | P0 |

### T06 — 认证页面与路由保护（proxy + RSC 守卫）

| 项 | 内容 |
|---|---|
| 目标 | 浏览器里能完成首次初始化、登录、退出；未登录访问业务路由被挡 |
| 涉及文件 | `src/proxy.ts`、`src/app/(auth)/layout.tsx`、`src/app/(auth)/setup/page.tsx`、`src/app/(auth)/login/page.tsx`、`src/components/auth/SetupForm.tsx`、`src/components/auth/LoginForm.tsx`、`src/server/auth/current-owner.ts`、`src/app/page.tsx`（改为按 setup 状态分流） |
| 验收标准 | ① 全新库访问 `/` → 重定向 `/setup`；② `/setup` 提交后进入 `/dashboard`；③ 再次访问 `/setup` → 404；④ 退出后访问 `/dashboard` → 302 `/login`；⑤ 手工把 `pos_session` 改成随机串 → 访问 `/dashboard` 被重定向（证明是服务端校验，不是只看 Cookie 存在）；⑥ 表单具备 label、错误提示、loading 态、键盘可提交 |
| 依赖 | T05 |
| 优先级 | P0 |

### T07 — 应用壳：布局、响应式导航、基础控件、dashboard 与设置页骨架

| 项 | 内容 |
|---|---|
| 目标 | 桌面左导航 + 移动底部导航，360px 起可用；首页与设置页有真实骨架 |
| 涉及文件 | `src/app/(app)/layout.tsx`、`src/components/layout/AppShell.tsx`、`SidebarNav.tsx`、`MobileTabBar.tsx`、`TopBar.tsx`、`src/components/ui/{Button,Input,Field,Card,EmptyState,StatusBadge,Spinner}.tsx`、`src/app/(app)/dashboard/page.tsx`、`src/app/(app)/settings/page.tsx`、`src/app/globals.css`（补设计令牌） |
| 验收标准 | ① 360/390/430/1440 四个宽度下无横向滚动条（手测并截图说明）；② 所有可点击元素 ≥44px 高；③ 导航可 Tab 遍历且焦点可见；④ dashboard 无数据时显示空状态文案，**不出现任何 0 分/健康分/假进度**；⑤ 设置页展示 owner 邮箱、时区、周起始日、主题（Phase 0 只读展示 + 占位说明）；⑥ `StatusBadge` 同时用颜色与文字表达状态 |
| 依赖 | T06 |
| 优先级 | P0 |

### T08 — 时间工具与用户偏好设置 API

| 项 | 内容 |
|---|---|
| 目标 | 时区/日期工具完备且有测试；设置页可真正保存偏好 |
| 涉及文件 | `src/lib/dates/index.ts`、`src/lib/dates/local-date.ts`、`src/lib/dates/range.ts`、`src/lib/dates/format.ts`、`src/modules/settings/schemas.ts`、`src/server/services/settings-service.ts`、`src/app/api/settings/route.ts`、`src/components/settings/PreferencesForm.tsx`、`src/app/(app)/settings/page.tsx`（接入表单）、`tests/unit/dates.test.ts` |
| 验收标准 | ① §6.4 列出的 6 组日期测试全绿；② `PATCH /api/settings {timezone:"Europe/London"}` 返回 200，刷新页面后显示新时区；③ 传非法时区 `"Mars/Base"` → 400 `VALIDATION_FAILED`；④ 未登录 PATCH → 401；⑤ `pnpm test` 绿 |
| 依赖 | T02、T03、T07 |
| 优先级 | P0 |

### T09 — 健康检查（真实 DB）、错误页、审计骨架

| 项 | 内容 |
|---|---|
| 目标 | 运维可探活；任何未捕获错误有体面的兜底页且不泄露细节 |
| 涉及文件 | `src/app/api/health/route.ts`（升级为 `SELECT 1` + 迁移状态）、`src/app/error.tsx`、`src/app/global-error.tsx`、`src/app/not-found.tsx`、`src/server/audit/audit-service.ts`（若 T04 已建则完善） |
| 验收标准 | ① `GET /api/health` 返回 `{data:{status:"ok",db:"ok",version:"0.1.0"}}`；② 把 `DATABASE_URL` 指向不可写路径后重启，health 返回 503 且响应体不含 stack/SQL；③ 访问不存在路由渲染 `not-found.tsx`；④ 故意在页面抛错，渲染 `error.tsx` 且不显示堆栈；⑤ `pnpm build` 绿 |
| 依赖 | T02、T03 |
| 优先级 | P0 |

### T10 — Docker 化与持久化验证

| 项 | 内容 |
|---|---|
| 目标 | 一条 `docker compose up` 起完整应用，容器重建数据不丢 |
| 涉及文件 | `Dockerfile`（§7.2）、`compose.yaml`（§7.3）、`.dockerignore`、`scripts/verify-docker.sh`（§7.5）、`README.md`（补 Docker 章节） |
| 验收标准 | ① `docker compose up -d --build` 成功，`migrate` 服务退出码 0；② `curl /api/health` 200；③ 完成 setup + login；④ `docker compose down && docker compose up -d` 后仍能登录，且 setup 返回 409；⑤ `docker compose exec app ls -l /app/data` 能看到 `personal-os.db`、`uploads/`、`backups/`；⑥ `bash scripts/verify-docker.sh` 输出 PASS；⑦ `AUTH_SECRET` 未设置时 `docker compose up` 直接报错退出（证明没有默认弱密钥） |
| 依赖 | T09 |
| 优先级 | P0 |

### T11 — E2E 冒烟、文档收尾、整体验收

| 项 | 内容 |
|---|---|
| 目标 | 一条真实浏览器链路证明认证闭环；新环境可照 README 复现；对照 04 号 A 节出验收报告 |
| 涉及文件 | `playwright.config.ts`、`tests/e2e/auth.spec.ts`、`README.md`（完整：安装/初始化/开发/测试/Docker/HTTPS/时区/重置说明）、`CHANGELOG.md`、`docs/architecture/phase0-acceptance-report.md` |
| 验收标准 | ① `pnpm test:e2e` 全绿（setup → dashboard → logout → login → dashboard）；② `pnpm verify` 全绿；③ 按 README 在 `/tmp` 全新 clone 后从 `pnpm install` 到登录成功全程走通；④ 验收报告逐条对应 04 号 A 节 8 项，状态只能是 PASS/FAIL/NOT RUN；⑤ `git log` 能看到每个任务至少一次提交 |
| 依赖 | T05、T06、T09、T10 |
| 优先级 | P0 |

### 9.1 任务依赖图

```mermaid
graph TD
    T01[T01 脚手架与工具链]
    T02[T02 Prisma/SQLite 基座]
    T03[T03 错误/响应/日志]
    T04[T04 认证内核]
    T05[T05 认证路由层]
    T06[T06 认证页面与路由保护]
    T07[T07 应用壳与页面骨架]
    T08[T08 时间工具与偏好设置]
    T09[T09 健康检查与错误页]
    T10[T10 Docker 与持久化]
    T11[T11 E2E 与验收收尾]

    T01 --> T02
    T01 --> T03
    T02 --> T04
    T03 --> T04
    T04 --> T05
    T05 --> T06
    T06 --> T07
    T02 --> T08
    T03 --> T08
    T07 --> T08
    T02 --> T09
    T03 --> T09
    T09 --> T10
    T05 --> T11
    T06 --> T11
    T09 --> T11
    T10 --> T11
```

**关键路径**：T01 → T02 → T04 → T05 → T06 → T07 → T08（可与 T09/T10 并行）。

---

## 10. 依赖包清单

### 10.1 `dependencies`

| 包 | 版本 | 用途 |
|---|---|---|
| `next` | 16.4.6 | Web 框架（App Router、Route Handlers、standalone） |
| `react` | 19.3.1 | UI 运行时 |
| `react-dom` | 19.3.1 | DOM 渲染 |
| `@prisma/client` | 7.10.1 | 类型化数据库客户端 |
| `@prisma/adapter-better-sqlite3` | 7.10.1 | Prisma 7 必需的 SQLite driver adapter（自带 `better-sqlite3@^12.6.0`） |
| `zod` | 4.6.7 | 运行时校验（输入、环境变量、DTO） |
| `@node-rs/argon2` | 2.2.2 | Argon2id 密码哈希（Rust NAPI，含 darwin-arm64 预编译） |
| `server-only` | 0.0.1 | 阻断服务端模块进入客户端 bundle |

### 10.2 `devDependencies`

| 包 | 版本 | 用途 |
|---|---|---|
| `prisma` | 7.10.1 | CLI（**不可用 latest**） |
| `typescript` | 5.9.3 | 编译器（**不可用 7.x**） |
| `@types/node` | 22.20.7 | Node 类型 |
| `@types/react` | 19.3.3 | React 类型 |
| `@types/react-dom` | 19.3.0 | ReactDOM 类型 |
| `tailwindcss` | 4.3.5 | 原子化 CSS（v4） |
| `@tailwindcss/postcss` | 4.3.5 | Tailwind v4 的 PostCSS 插件 |
| `eslint` | 10.16.0 | Lint 引擎（flat config） |
| `eslint-config-next` | 16.4.6 | Next/React/TS 规则集 |
| `eslint-config-prettier` | 10.1.9 | 关闭格式类规则冲突 |
| `prettier` | 3.10.1 | 格式化 |
| `prettier-plugin-tailwindcss` | 0.8.1 | 类名排序 |
| `vitest` | 5.1.2 | 单元 + 集成测试 |
| `vite` | 8.4.0 | vitest 的 peer 依赖 |
| `vite-tsconfig-paths` | 6.1.1 | vitest 解析 `@/*` 别名 |
| `@playwright/test` | 1.65.1 | E2E |
| `tsx` | 4.23.15 | 运行 `scripts/*.ts` |
| `dotenv` | 18.0.10 | Prisma 7 不再自动加载 `.env` |

**不安装**：`better-sqlite3`（版本由 adapter 决定）、`@vitejs/plugin-react`（Phase 0 不测 React 组件）、`date-fns`/`dayjs`（用 Intl）、任何 UI 组件库。

---

## 11. 跨文件共享约定（Shared Knowledge）

工程师在写任何文件前必须先读完本节。

1. **响应包络**：所有 API 成功返回 `{ data, meta? }`，失败返回 `{ code, message, details? }`。HTTP 状态码由 `ERROR_STATUS` 映射表决定，不得各写各的。
2. **错误传播**：服务层只抛 `AppError`；`createRouteHandler` 是唯一的 catch 点；**禁止**在 Route Handler 里 `try/catch` 后手写 `NextResponse.json`。
3. **认证**：任何需要登录的 Route Handler 必须用 `withOwner`；任何需要登录的 RSC/Layout 必须用 `requireOwner()`。**没有任何例外**，包括 Phase 1 之后新增的所有端点。
4. **时间**：`DateTime` 一律 UTC；"日期"一律 `YYYY-MM-DD` 字符串；日期计算一律走 `src/lib/dates`；禁止 `toISOString().slice(0,10)`。
5. **环境变量**：
   - 服务端：只能通过 `src/lib/env.ts` 的 `serverEnv` 读取，禁止裸 `process.env.X`
   - 客户端可见：必须 `NEXT_PUBLIC_` 前缀，且**不得**包含任何 Secret（Phase 0 无客户端环境变量）
   - `.env` 不入库；`.env.example` 只有空值或非密默认值
6. **路径别名**：`@/*` → `src/*`。相对导入最多一层（`./`），跨目录一律用 `@/`。
7. **DTO 边界**：Prisma 模型不出 service 层。返回前用 `toXxxDto()` 白名单映射；含 `passwordHash`/`tokenHash` 的模型**永不**返回。
8. **日志**：只用 `logger`，禁止 `console.log`（`eslint` 规则加 `no-console: error`）。日志不含 Secret、密码、Token、完整请求体。
9. **Zod 位置**：跨模块共享的片段放 `src/lib/schemas/common.ts`；模块专属放 `src/modules/<domain>/schemas.ts`。Route Handler 负责 `schema.parse()`，service 不再重复校验格式（但业务规则校验仍在 service）。
10. **审计**：认证类事件（`OWNER_CREATED`、`LOGIN_SUCCEEDED`、`LOGIN_FAILED`、`PASSWORD_CHANGED`、`LOGOUT`）必须写 `AuditEvent`；Phase 1 的业务状态变更沿用同一 service。
11. **数据库访问**：只有 `src/server/repositories/**` 和 `src/server/services/**` 可以 import `prisma`。RSC 页面也不直接查库（Phase 0 唯一例外：`current-owner.ts` 通过 service 拿 owner）。
12. **表名与字段**：数据库层是 snake_case（`@@map`），代码层是 camelCase，中间由 Prisma 处理，**不要**在 SQL 里手写 camelCase。
13. **枚举值**：字符串常量集中定义，禁止在业务代码里散落字符串字面量（如 `"TODO"`），从 `modules/<domain>/schemas.ts` 导出的 `z.enum` 里取值。
14. **测试**：单测放 `tests/unit`，纯函数、不连库；集成测试放 `tests/integration`，必须用 `createTestDatabase()`；E2E 放 `tests/e2e`，用独立 `e2e.db`。任何测试都不得触碰 `storage/personal-os.db`。
15. **提交粒度**：一个任务至少一次提交，commit message 用 `feat(T01): ...` 格式；每个任务结束时 `pnpm lint && pnpm typecheck && pnpm build` 必须绿。

---

## 12. 待明确事项（需用户/主理人拍板）

以下 7 项我都有默认决策，**不阻塞开发**。若无异议，工程师直接按"默认建议"执行。

| # | 事项 | 选项 | 我的默认建议 | 影响 |
|---|---|---|---|---|
| 1 | **认证方案** | Auth.js / better-auth / 自管 session | **自管 session + `@node-rs/argon2`**（理由见 §1.4） | 决定 §4 与 §5 全部实现方式。若用户要求用 better-auth，T04/T05 需重写（约 +1 天） |
| 2 | **UI 组件库** | 无 / MUI / shadcn(Radix) / Ant Design | **Phase 0 不引入**，Phase 1 再评估 Radix | 影响 T07 工作量；不引入则 Phase 1 表单控件需自建 |
| 3 | **`SETUP_TOKEN` 是否强制** | 可选 / 生产必填 | **可选**，README 标注"公网部署强烈建议设置" | 强制会让 `docker compose up` 多一步，降低首次体验 |
| 4 | **数据库文件位置** | 仓库内 `storage/` / 仓库外 `~/personal-os-data/` | **仓库外 `~/.personal-os-data/personal-os.db`（已定案）**。仓库已迁至 `/Users/bing/personal-os`，不在同步目录内；仍推荐仓库外路径，避免仓库被整体复制/备份时损坏 SQLite。`.gitignore` 仍覆盖 `storage/`、`*.db*` 作为兜底 | 已落地：`.env` 用绝对路径，`.env.example` 与 README §2.3 说明两种做法 |
| 5 | **`code` 字段是否唯一** | `Project.code` 唯一 / 不唯一 | **唯一**（`@unique`，允许 NULL） | 若用户会有重复项目代号，需去掉 |
| 6 | **是否保留 `MeetingNote`/`Deliverable`/`ChangeRecord` 表** | Phase 0 建 / Phase 1 建 | **Phase 1 建**（PRD 标为 P1，Phase 0 建了也没有代码用） | 少 3 张表、少一次迁移 |
| 7 | **是否现在就加 CI** | 现在 / Phase 3 | **Phase 3 再加**（理由见 §8.4） | 不影响功能，只影响自动化程度 |

---

## 13. 与 02 号文档的差异与冲突登记

以下是实施中必须偏离 02 号文档的地方，**全部有据可查，不是随意改动**：

| # | 02 号文档的说法 | 实际情况 / 我的处理 | 原因 |
|---|---|---|---|
| 1 | §3 目录结构示例 `prisma/seed.ts` | Phase 0 不建 seed | 唯一 owner 只能由 setup 流程创建，seed 会引入第二条创建路径（§3.5） |
| 2 | §5.2 未列 settings 表 | 把 `timezone/locale/weekStartsOn/dateFormat/theme` 作为列放在 `OwnerAccount` | 单所有者场景下 preferences 属于 owner，单独建表是为多租户预留，本项目不需要 |
| 3 | §5.2 未列限速表 | 新增 `AuthThrottle` | "限制登录失败速率"是 PRD 6.3 硬要求，需要持久化计数（内存计数重启即失效） |
| 4 | §5.2 只列了 `prisma-client-js` 时代的用法（`from "@prisma/client"`） | 改用 `prisma-client` generator + `output` + driver adapter + `prisma.config.ts` | Prisma 7 的强制要求，旧写法直接跑不起来 |
| 5 | §5.1「SQLite 采用外键约束」 | Prisma + better-sqlite3 默认开启 `PRAGMA foreign_keys=ON`；T02 用脚本验证一次 | 需要实测确认，不能假设 |
| 6 | §9.2 环境变量示例含 `AI_*` 全套 | Phase 0 只保留 `AI_ENABLED` 占位，其余 `AI_*` 留到 Phase 4 再加 | 避免 `.env.example` 里塞一堆当前无代码读取的变量 |
| 7 | §6 API 端点草案里没有 `/api/auth/*` | 新增 5 个认证端点（§5.4） | 认证是 Phase 0 范围，02 号文档只写了业务端点 |
| 8 | §5.2 `OwnerAccount` 只有 `id/email/passwordHash/timestamps` | 增加 `singletonKey`、偏好字段、`passwordChangedAt` | 单行约束、PRD 5.1 设置项、改密追踪 |
| 9 | 03 号文档 Phase 0 第 6 项只要求"初始化/登录/退出" | 额外实现 `change-password` | PRD 5.1 与 04 号文档 H 节要求"改密"可用，成本极低，一次做完 |
| 10 | 02 号文档 §7.3 冲突策略 | Phase 0 不涉及，schema 里**不预置 `version` 字段** | 离线只支持新增 Capture，无版本冲突场景；提前加字段属于过度设计 |

---

## 14. Phase 0 完成判定（对照 04 号文档 A 节）

| 04 号 A 节验收项 | 由哪个任务保证 | 验证方式 |
|---|---|---|
| 全新环境可按 README 安装依赖 | T01、T11 | `/tmp` 全新 clone 走一遍 |
| 数据库空库迁移成功 | T02 | 删库后 `pnpm db:migrate` + `sqlite3 .tables` |
| Seed/Owner 初始化可用且只允许一个所有者 | T04、T05 | 二次 setup 返回 409；DB 唯一约束单测 |
| 初始化完成后公开 setup 入口关闭 | T06 | 访问 `/setup` → 404；`POST /api/auth/setup` → 409 |
| 未登录访问业务页面/API 被拒绝 | T05、T06 | curl 401；浏览器 302 |
| `lint`/`typecheck`/`test`/`build` 通过 | 全部 | `pnpm verify` |
| `.env`/数据库/上传/备份/构建目录已 Git ignore | T01 | `git status` + `git check-ignore` |
| Docker 容器重建后数据库与上传文件仍存在 | T10 | `scripts/verify-docker.sh` |

Phase 0 完成的**最终判定**：T11 的验收报告里上表 8 项全部为 PASS，且 `pnpm verify` 与 `bash scripts/verify-docker.sh` 均有实际执行记录（未执行的必须标 NOT RUN，不得写 PASS）。

---

## 附录 A：`next.config.ts` 参考实现

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  // 原生模块与 Prisma driver adapter 不参与打包，运行时从 node_modules 解析
  serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"],
  // 注意：Next 16 已移除 next.config 的 eslint 字段；lint 由 `eslint .` 负责
};

export default nextConfig;
```

## 附录 B：`.env.example`

```env
# 复制为 .env 后填写。.env 不得提交到 Git。
NODE_ENV=development
APP_URL=http://localhost:3000

# SQLite 文件路径（相对仓库根目录或绝对路径）
DATABASE_URL=file:./storage/personal-os.db

# 必填：>= 32 字符随机串。生成方式：openssl rand -base64 48
# 轮换此值会使所有已登录会话立即失效。
AUTH_SECRET=

# 可选：设置后，首次初始化必须提供该 token（公网部署建议设置）
SETUP_TOKEN=

# 用户默认时区（首次初始化时的默认值）
DEFAULT_TIMEZONE=Asia/Shanghai

# 文件存储（Phase 3 才真正使用，先占位）
STORAGE_DIR=./storage/uploads
BACKUP_DIR=./storage/backups

# 日志级别 debug | info | warn | error
LOG_LEVEL=info

# AI 默认关闭（Phase 4 才实现）
AI_ENABLED=false
```

## 附录 C：`.gitignore` 关键条目

```gitignore
# 依赖与构建
node_modules/
.next/
out/
build/
dist/
*.tsbuildinfo

# 环境变量（保留示例文件）
.env
.env.*
!.env.example

# 数据库 / 存储 / 备份（绝不入库）
storage/
data/
*.db
*.db-journal
*.db-wal
*.db-shm

# Prisma 生成物
src/generated/

# 测试产物
playwright-report/
test-results/
coverage/

# 系统与编辑器
.DS_Store
.idea/
.vscode/*
!.vscode/extensions.json
```

# Personal OS v0.1 — Phase 0 验收报告

| 项 | 内容 |
|---|---|
| 版本 | 0.1.0 |
| 阶段 | Phase 0 — 工程底座 |
| 报告日期 | 2026-12-02 |
| 验收依据 | `docs/product/04_Personal_OS_v0.1_Acceptance_Checklist.md` A 节（工程基础，8 项） |
| 架构依据 | `docs/architecture/phase0-design.md` |
| 代码状态 | `master` 分支，工作区干净 |
| 验证环境 | macOS（arm64）、Node v22.22.2、pnpm 9.15.9、Docker 29.8.2 + Compose v5.5.0（OrbStack）、系统 Chrome |

**状态定义**：`PASS` = 已实际执行并通过；`FAIL` = 已执行且未通过；`NOT RUN` = 未执行（附原因）。
本报告中**没有任何一项**是"看起来应该没问题"就写 PASS 的。

---

## A. 工程基础（8 项）

### A1. 全新环境可按 README 安装依赖 — **PASS**

**主证据（实际执行）**：`Dockerfile` 的 `deps` 阶段在 `node:22-alpine` **干净容器**里只拷贝
`package.json` + `pnpm-lock.yaml` + `.npmrc`，执行 `pnpm install --frozen-lockfile` 成功；
随后 `builder` 阶段在同一份全新 `node_modules` 上 `pnpm prisma generate && pnpm build` 成功，
`migrator` 阶段 `prisma migrate deploy` 成功。即 README §2 的第 1、4、5 步在全新环境中已被完整跑通
（`docker compose up --build` 全程通过，见 A8）。

**补充证据（本机开发库）**：本仓库本身即由该流程安装（`pnpm install` → `pnpm db:generate` →
`pnpm db:migrate` → `pnpm dev`），`pnpm verify` 与 `pnpm test:e2e` 均在其上通过。

**⚠️ 未完成的验证与原因（如实记录）**：本机尝试 `git clone` 到 `/tmp/pos-fresh` 与 `/Users/bing/pos-fresh`
后执行 `pnpm install`，两处均报：

```
Progress: resolved 543, reused 543, downloaded 0, added 543
 ERR_PNPM_EIO  No such file or directory (os error 2)
```

`--ignore-scripts` 同样失败，说明不是某个包的生命周期脚本问题，而是本机 pnpm 在**全新
node_modules 链接阶段**的环境问题（第一轮开发时也遇到过同类错误
`ERR_PNPM_CODEBUDDY_BROKER_DENY: Brokered two-path operation is not allowed by file policy`，
当时靠提权解决；本次提权后仍复现）。同一份 lockfile 在容器内安装成功，因此判定为**本机环境问题，
不是项目缺陷**——但这也意味着「macOS 宿主机全新 clone 安装」这一条我**没有**亲自跑通，
故此处只以容器内证据判定 PASS，并把这个缺口写明。

### A2. 数据库空库迁移成功 — **PASS**

**证据**：`DATABASE_URL="file:/tmp/<tmpdir>/verify.db" pnpm exec prisma migrate deploy` 在全新空目录下输出：

```
migrations/
  └─ 20261201134310_init/
    └─ migration.sql
All migrations have been successfully applied.
```

`sqlite_master` 中 19 张业务表 + `_prisma_migrations` 共 20 行，71 个索引；`PRAGMA foreign_keys = 1`。
集成测试（16 例）与 E2E（8 例）每次运行都在 `os.tmpdir()` 下重新建库并跑同一迁移，全部通过。

### A3. Seed/Owner 初始化流程可用且只允许创建一个所有者 — **PASS**

**证据**：
- E2E `auth.spec.ts` ›「空库首次访问被引导到 /setup」「创建所有者账号后进入 /dashboard」——真实浏览器完成初始化
- 集成测试 `tests/integration/auth-routes.test.ts`：第二次 `POST /api/auth/setup` → **409 `SETUP_CLOSED`**
- 数据库层约束：`owner_account.singletonKey` 唯一索引（`@unique @default(1)`），并发场景下由唯一索引兜底，
  服务层捕获 Prisma `P2002` 转成 `SETUP_CLOSED`

### A4. 初始化完成后公开 setup 入口关闭 — **PASS**

**证据**：
- E2E ›「初始化后 /setup 永久关闭（404）」：`GET /setup` 返回 **404** 并渲染 `not-found.tsx`（不是重定向，也不是"隐藏入口"）
- `scripts/verify-docker.sh` 步骤 8：容器重建后 `POST /api/auth/setup` 仍返回 **409**
- 代码层：`SetupPage` 在 `isSetupRequired() === false` 时直接 `notFound()`；`authService.createOwner` 在已有 owner 时抛 `SETUP_CLOSED`

### A5. 未登录访问业务页面/API 被拒绝 — **PASS**

**证据**：
- 页面：`curl -s -o /dev/null -D - /dashboard`（无 Cookie）→ `307` + `location: /login`
- API：`PATCH /api/settings`（无 Cookie）→ **401** `{"code":"UNAUTHENTICATED","message":"未登录或会话已失效"}`
- 伪造 Cookie：`pos_session=forged-random-token-value` → `/dashboard` 仍被 `307` 到 `/login`
  （证明权威校验在 RSC 的 `requireOwner()`，不是只看 Cookie 存在）
- 代码层：所有受保护 Route Handler 走 `withOwner`，所有受保护 Layout/Page 走 `requireOwner()`，无例外

### A6. `lint`、`typecheck`、`test`、`build` 通过 — **PASS**

**证据**：`pnpm verify` 串行执行五项，全部退出码 0：

| 命令 | 结果 |
|---|---|
| `pnpm lint` | 0 error / 0 warning |
| `pnpm typecheck` | `tsc --noEmit` 无输出 |
| `pnpm test` | **89 passed**（7 个文件） |
| `pnpm test:integration` | **16 passed**（2 个文件） |
| `pnpm build` | 成功，13 条路由 + proxy，产出 `.next/standalone/server.js` |

**附加**：`pnpm test:e2e` **8 passed**（6.6s，真实 Chrome，独立临时库 + 独立 dev server）。
E2E 刻意不并入 `verify`（需要图形化 Chrome 与真实端口），理由写在 README §3。

### A7. `.env`、数据库、上传、备份、构建目录已正确 Git ignore — **PASS**

**证据**（`git check-ignore` 实测，逐项）：

```
.env                         IGNORED
storage/personal-os.db       IGNORED
storage/uploads/x.txt        IGNORED
storage/backups/x.db         IGNORED
data/personal-os.db          IGNORED
.next/server.js              IGNORED
node_modules/.bin            IGNORED
node_modules/x               IGNORED
foo.db                       IGNORED
```

`git ls-files | grep -E '\.env$|\.db$|node_modules/|^\.next/'` → **无匹配**，即受版本控制的文件里没有任何敏感物。
`.env.example` 通过 `!.env.example` 例外保留。

### A8. Docker 容器重建后数据库与上传文件仍存在 — **PASS**

**证据**：`bash scripts/verify-docker.sh` → 末尾输出 `PASS`。完整链路：

| 步骤 | 实测结果 |
|---|---|
| `docker compose up -d --build` | migrate 容器退出码 **0** |
| health | `200 {"data":{"status":"ok","db":"ok","version":"0.1.0"}}` |
| `POST /api/auth/setup` | **201** |
| `POST /api/auth/login` | **200**，`GET /api/auth/session` 返回 `owner@example.com` |
| 写入探针 `echo probe-... > /app/data/uploads/.persistence-probe` | 成功 |
| `docker compose down`（保留卷）→ `up -d` | 成功，health 200 |
| 重建后登录 | **200**，session 仍有效 |
| 重建后 `POST /api/auth/setup` | **409**（入口保持关闭） |
| 重建后 `/app/data` | `backups` / `personal-os.db` / `uploads` 三项齐全 |
| 重建后探针文件 | `probe-1796204966` **仍在**（卷确实被保留） |
| 未设 `AUTH_SECRET` 时 `docker compose up` | 退出码 **1**，`error while interpolating ... required variable AUTH_SECRET is missing a value` |
| 镜像体积 | `app` **238 MB**，`migrate` **1.12 GB** |
| 镜像内是否泄漏密钥 | `Config.Env` 无 `AUTH_SECRET` / `DATABASE_URL`；`/app` 下无 `.env` |

> 关于"上传文件仍存在"：Phase 0 还没有上传功能，所以用 `/app/data/uploads/.persistence-probe`
> 这个探针文件代替真实上传件，验证的是**同一件事**——`/app/data` 目录内容跨容器重建存活。
> 之所以不用 md5 相等来证明：每次登录都会写 session 行，DB 的 md5 必然变化，
> 用 md5 相等当判据会得出错误结论。

**A 节小结：8 / 8 PASS。**

---

## B–I. 其他章节

| 章节 | 状态 | 说明 |
|---|---|---|
| B. 快速记录 | **NOT RUN（Phase 1）** | 功能不存在；导航中标注「Phase 1」且不是链接 |
| C. 工作交付管理 | **NOT RUN（Phase 1）** | 19 张表已建好，但无 UI / API |
| D. 健身与学习 | **NOT RUN（Phase 1）** | 同上 |
| E. 首页、时间线与复盘 | **NOT RUN（Phase 1）** | 首页目前是真实空状态；时区/周起始日工具已就绪并已测 |
| F. 手机/PWA/离线 | **NOT RUN（Phase 1）** | 仅完成响应式（360/390/430/1440 无横向滚动已实测）；无 PWA manifest / Service Worker / 离线队列 |
| G. AI 安全与可靠性 | **NOT RUN（Phase 4）** | 无 AI 代码；`AI_ENABLED=false` 仅占位 |
| H. 备份、导入导出和安全 | **NOT RUN（部分）** | 备份/恢复文档已写入 README §7；导入导出、依赖扫描未执行（见下） |
| I. 发布结论 | 见下方「Phase 0 结论」 | 本报告只对 A 节负责 |

H 节中与 Phase 0 相关、已可判定的子项（仅作参考，不计入 A 节统计）：

- 「HTTPS/反向代理配置文档明确」→ README §6（Nginx + Caddy 示例、`X-Forwarded-For` 必须覆写的理由）
- 「密码哈希安全；Cookie 属性正确」→ Argon2id（m=19456/t=2/p=1）；Cookie `HttpOnly` + `SameSite=Lax` + `Path=/` + 生产 `Secure`
- 「日志不含 Secret/API Key/密码」→ `redact()` 递归脱敏，单测断言 `[REDACTED]`
- 「备份包含数据库和 uploads」→ README §7.1 两种做法，均覆盖 `/app/data` 全量
- 「实际恢复测试通过」→ **NOT RUN**（Phase 0 无真实数据可恢复；流程已文档化，建议 Phase 1 首次有真实数据后补做）
- 「依赖扫描无未处置 Critical/High」→ **NOT RUN**（未引入审计工具；Phase 0 依赖数量少且全部锁死版本）

---

## 已知限制（与验收结论相关的部分）

1. `AUTH_SECRET` 非法时，Next 仍会先打印 `✓ Ready in Xms` 再退出——`start-server.js` 在加载配置之前就打印
   Ready 并 `listen`，这是框架内部顺序，无法从应用侧改变。可保证的是**退出码 1、进程立即结束、任何请求都拿不到 200**。
2. 主题偏好已入库但不生效（界面配色切换属 Phase 1），设置页已明写这一点。
3. 修改密码只有 API，没有页面入口。
4. 登录限速依赖 `X-Forwarded-For`，反向代理必须覆写该头（README §6.3 已给正确写法与错误写法对比）。
5. `migrate` 镜像 1.12 GB（需保留完整 `node_modules` 跑 prisma CLI）；`app` 镜像 238 MB。
6. 删除路由后 `pnpm typecheck` 可能因 `.next/dev/types/validator.ts` 残留引用而报错，`rm -rf .next/dev` 即可。

## Phase 0 结论

**READY（工程底座可用，可进入 Phase 1）**

依据：
- A 节 8 项全部 PASS，且每一项都有可复现的命令或文件级证据；
- 质量门禁 `pnpm verify` 全绿（lint / typecheck / 89 单测 / 16 集成 / build），E2E 8 例全绿；
- Docker 部署链路真实跑通，含"容器重建后数据保留"这一最容易被糊弄过去的一项；
- 安全基线（CSRF 同源校验、Argon2id、会话摘要存储、限速、日志脱敏、错误响应不泄露内部信息）已落地并有单测/实测覆盖。

**未覆盖**：B–G 全部业务功能、PWA/离线、AI、导入导出、依赖扫描、真实数据恢复演练——这些属于 Phase 1 及以后，
本报告不对其做任何"应该没问题"的推断。

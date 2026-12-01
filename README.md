# Personal OS

个人单用户的工作与生活管理 Web 应用（工作交付管理 / 快速记录 / 健身 / 学习 / 复盘）。

- 技术栈：Next.js 16（App Router）+ React 19 + TypeScript 5.9 + Tailwind CSS v4 + Prisma 7 + SQLite
- 当前阶段：**Phase 0 — 工程底座**（脚手架、数据层、认证内核、认证路由）
- 产品与架构文档见 `docs/product/`、`docs/architecture/`

---

## 1. 环境要求

| 项 | 要求 |
|---|---|
| Node.js | `>= 22.13.0`（开发机实测 v22.22.2） |
| pnpm | `9.15.9`（`corepack enable` 后自动按 `packageManager` 字段取用） |
| SQLite CLI | 仅用于人工排查（`sqlite3 storage/xxx.db ".tables"`），非运行时依赖 |

```bash
node -v && pnpm -v
```

## 2. 本地开发

### 2.1 安装依赖

```bash
pnpm install
```

> 所有依赖都锁死精确版本（`.npmrc` 里 `save-exact=true`）。**不要**把版本号改成 `^x.y.z` 或 `latest`，
> 原因见 `docs/architecture/phase0-design.md` §1.1/§1.3（`prisma@latest` 当前解析到 8.x RC，
> `typescript@latest` 是 7.x，都会直接把工程带进不可用状态）。

### 2.2 配置环境变量

```bash
cp .env.example .env
```

然后编辑 `.env`：

1. **`AUTH_SECRET` 必填**，至少 32 字符。生成方式：

   ```bash
   openssl rand -base64 48
   ```

   > 轮换 `AUTH_SECRET` 会使**所有已登录会话立即失效**（这是设计特性，不是 bug）。

2. **`DATABASE_URL` 请指向同步目录之外的绝对路径**，见下节。

### 2.3 ⚠️ 数据库文件位置（重要）

本仓库位于 **`/Users/bing/personal-os`**，已经**不在** Obsidian / iCloud / Dropbox 等云同步目录内
（早期版本曾放在 Obsidian 库里，因同步服务会持续触碰 SQLite 与 `node_modules` 而迁出）。

即便如此，**仍推荐把 SQLite 文件放在仓库之外的独立目录**，理由：

1. 仓库可能被整体复制/备份/压缩（`git clone`、Time Machine、云盘整目录同步），
   而 SQLite 在写入过程中被复制会**造成数据库损坏**（表现为 `database disk image is malformed`）。
2. 数据库不属于源码，放在仓库外可以让 `git status` 永远干净，也避免误提交。

**推荐做法（本机默认）**：

```env
DATABASE_URL="file:/Users/<你的用户名>/.personal-os-data/personal-os.db"
```

```bash
mkdir -p ~/.personal-os-data
```

即数据库落在用户主目录下的独立目录，**不在任何同步目录内**。

**备选做法**：如果你的仓库目录确认**不在**任何云同步目录内，也可以用仓库内相对路径：

```env
DATABASE_URL="file:./storage/personal-os.db"
```

该路径已被 `.gitignore` 覆盖（`storage/`、`*.db`、`*.db-wal`、`*.db-shm`），绝不会入库。

> 无论选哪种，**测试永远使用 `os.tmpdir()` 下的临时库**（见 §4），不会触碰开发库。

### 2.4 建库与启动

```bash
pnpm db:migrate   # prisma migrate dev && prisma generate
pnpm dev          # http://localhost:3000
```

> ⚠️ **`next start` 与本项目不兼容**：`next.config.ts` 使用 `output: "standalone"`，
> 实测 `pnpm start` 会打 `⚠ "next start" does not work with "output: "standalone" configuration`。
> 生产/类生产环境请用 standalone 产物：
>
> ```bash
> pnpm build
> node .next/standalone/server.js      # 端口用 PORT 覆盖，默认 3000
> ```
>
> standalone 目录下 Next 会自动复制 `.env`；也可用进程环境变量覆盖（进程环境优先）。

健康检查：

```bash
curl -s localhost:3000/api/health
```

## 3. 质量门禁

> **前置条件（全新 clone 必读）**：`src/generated/prisma/` 是 `prisma generate` 的产物且**不入库**，
> 而 `typecheck` / `build` / `test` 都依赖它。全新克隆后请先执行一次：
>
> ```bash
> pnpm db:generate     # 或 pnpm db:migrate（会顺带 generate）
> ```
>
> 否则会看到 `Cannot find module '@/generated/prisma/client'` 一类报错。
> 之所以不放进 `postinstall`：Dockerfile 的 `deps` 阶段只拷贝 `package.json` + lockfile，
> 没有 `prisma/` 目录，`postinstall` 会在那里失败。

| 命令 | 作用 |
|---|---|
| `pnpm lint` | ESLint（flat config，含 next core-web-vitals + typescript + prettier 兼容） |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | 单元测试（纯函数，不连库） |
| `pnpm test:integration` | 集成测试（临时库 + 真实 migration） |
| `pnpm build` | `next build`（Turbopack，产出 `.next/standalone/server.js`） |
| `pnpm verify` | 上述五项串行执行，**提交前必须全绿** |

Phase 0 不建 CI（决策见 §8.4），`pnpm verify` 就是唯一门禁。

## 4. 测试数据隔离

- 单元测试：`tests/unit/**`，纯函数，无 DB、无网络。
- 集成测试：`tests/integration/**`，由 `tests/helpers/test-db.ts` 在
  `fs.mkdtemp(os.tmpdir())` 下建临时库，跑 `prisma migrate deploy`，结束后删除目录。
- **任何测试都不得触碰开发库 `personal-os.db`。**

## 5. 目录结构（要点）

```text
src/
├── app/            # App Router：页面与 Route Handler
├── components/     # UI（layout / auth / settings / ui）
├── modules/        # 前端与服务端共享的 Zod schema、DTO
├── server/         # 服务端专用：db / auth / repositories / services / audit
└── lib/            # 通用：env、logger、errors、api、dates、schemas
prisma/             # schema.prisma + migrations（入库）
scripts/            # db-check.ts 等运维脚本
tests/              # unit / integration / e2e
```

分层规则（不可越界）见 `docs/architecture/phase0-design.md` §4.1。

## 6. 重置所有者账号

Phase 0 **不提供**重置脚本，且**没有任何配置开关能把 setup 重新打开**（这是 PRD 硬要求）。

需要重置时的唯一方式：**删库重建**。请先备份：

```bash
# 1) 备份
cp ~/.personal-os-data/personal-os.db ~/.personal-os-data/personal-os.db.bak

# 2) 删除并重新迁移
rm ~/.personal-os-data/personal-os.db*
pnpm db:deploy
```

之后重新创建唯一所有者。**Phase 0 阶段 `/setup` 页面尚未提供（属 T06）**，
请直接调接口：

```bash
curl -X POST http://localhost:3000/api/auth/setup \
  -H 'content-type: application/json' \
  -H 'Origin: http://localhost:3000' \
  -d '{"email":"owner@example.com","password":"a-very-long-password-1"}'
```

> `Origin` 头必填：所有非 GET 请求都做同源校验（与 `APP_URL` 比对），缺失会被 403 拒绝。
> 初始化成功后响应会带 `Set-Cookie: pos_session=...`，用 `-c cookies.txt` 保存即可继续调其它接口。

## 7. 版本升级策略

按**批次**显式升级：一次性改 `package.json` 里的版本号 → `pnpm install` → `pnpm verify` →
人工验证登录与建库 → 提交。禁止逐个包自动升级。

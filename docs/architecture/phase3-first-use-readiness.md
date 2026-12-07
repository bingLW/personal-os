# Phase 3 首次使用验收检查单（First Use Readiness）

> 日期：2026-12-07　状态：**11 / 12 PASS；第 12 项真机 PWA MANUAL NOT RUN**
> 环境：`/tmp` 全新副本 + 临时库 + 临时 uploads / backups，端口 3412；真实库与真实 uploads 未触碰。
> 汇总与风险见 `phase3-release-closure-report.md`，安全项见 `phase3-security-audit-report.md`。

## 验收环境

| 项 | 值 |
|---|---|
| 应用来源 | `git` 工作区副本（排除 `node_modules` / `.next` / `.env*` / `data` / `storage` / `backups`） |
| 安装 | `pnpm install --frozen-lockfile`（Node v24.22.1 / pnpm 9.15.9） |
| 数据库 | `file:/tmp/.../fresh.db`，`prisma migrate deploy` 建 19 表 |
| 启动 | `pnpm dev --port 3412`，`APP_URL=http://localhost:3412` |
| 附件 | 临时 `STORAGE_DIR` 下 1 个文本文件（模拟既有 uploads） |
| 备份 | 临时 `BACKUP_DIR` |

## 检查项与结果

| # | 检查项 | 状态 | 关键证据 |
|---|---|---|---|
| 1 | 全新环境安装和启动 | PASS | 安装 + 生成 + 迁移成功；`db:check` → `ok tables=19 sqlite=3.53.2`；`/api/health` 200 |
| 2 | 单用户 setup 与登录 | PASS | setup 201、Cookie 下发；重复 setup 409 `SETUP_CLOSED`；logout 204 → session 401 → login 200 |
| 3 | 项目 / 任务 / 里程碑 / RAID | PASS | 各 201；任务 → `DONE`（completedAt 写入）；里程碑 → `ACHIEVED` |
| 4 | 工作日志 | PASS | 201，关联项目、45 分钟 |
| 5 | 健身训练与身体指标 | PASS | CARDIO 30 分钟 + 5 km；体重 70.5 kg |
| 6 | 学习目标与学习记录 | PASS | 目标 → `IN_PROGRESS`；学习 45 分钟，`resource` 原样返回 |
| 7 | `/analytics` 数据分析 | PASS | 200，220 KB 渲染 HTML；其余 8 个主页面同批 200 |
| 8 | 日复盘与周复盘 | PASS | 日 facts：完成 1 / 训练 30 分钟 / 学习 45 分钟；周复盘服务端重算 facts（12 字段） |
| 9 | 导出 JSON | PASS | 4,712 B、`attachment`、1 项目 / 1 任务、无 `passwordHash`；CSV 与 Markdown 200 |
| 10 | 备份数据库与 uploads | PASS | 服务运行中备份成功：`tables=15 rows=14 uploads=1`，manifest 含 SHA-256、完整性 ok |
| 11 | 临时库恢复演练 | PASS | 删除临时库与附件后恢复：`rows=14 uploadsRestored=true`；计数与附件一致；重启后登录 / 导出 / 首页正常 |
| 12 | 真机 PWA 安装与离线快速记录 | **MANUAL NOT RUN** | 无真实 iOS / Android 设备。桌面自动化：`pwa.spec.ts` 3、`offline-capture.spec.ts` 2、`phase3-mobile.spec.ts` 3 宽度全通过；T39 production CDP `installabilityErrors: []`。**不将桌面结果记为真机通过** |

## 第 12 项的发布前置动作（人工）

1. Android Chrome：打开 HTTPS 地址（或 `localhost` 例外）→ 安装到主屏幕 → 断网 → 在 `/capture` 写一条 → 确认显示“待同步” → 联网 → 确认同步且无重复。
2. iOS Safari：分享 → 添加到主屏幕 → 断网打开 → 同上验证；注意 iOS 的离线队列行为与存储清理策略。
3. 两台设备均通过后，将本节状态改为 PASS 并附设备型号 / 系统版本。

## 复现方式

```bash
# 1) 全新副本（示例）
rsync -a --exclude node_modules --exclude .next --exclude .git --exclude '.env*' \
  --exclude data --exclude storage --exclude backups ./ /tmp/pos-fresh/
cd /tmp/pos-fresh && pnpm install --frozen-lockfile && pnpm exec prisma generate

# 2) 临时库与目录
export ACC=/tmp/pos-acceptance
mkdir -p "$ACC/db" "$ACC/storage/uploads" "$ACC/backups"
export DATABASE_URL="file:$ACC/db/fresh.db"
pnpm db:deploy && pnpm db:check

# 3) 启动（APP_URL 必须与访问地址一致）
DATABASE_URL="$DATABASE_URL" AUTH_SECRET="至少 32 字符" APP_URL="http://localhost:3412" \
STORAGE_DIR="$ACC/storage/uploads" BACKUP_DIR="$ACC/backups" \
DEFAULT_TIMEZONE="Asia/Shanghai" pnpm dev --port 3412

# 4) 按 §检查项 调用 API / 页面；备份与恢复
DATABASE_URL="$DATABASE_URL" STORAGE_DIR="$ACC/storage/uploads" BACKUP_DIR="$ACC/backups" \
DEFAULT_TIMEZONE="Asia/Shanghai" pnpm backup
# 停服后：
DATABASE_URL="$DATABASE_URL" STORAGE_DIR="$ACC/storage/uploads" BACKUP_DIR="$ACC/backups" \
DEFAULT_TIMEZONE="Asia/Shanghai" pnpm restore --from "$ACC/backups/personal-os-<时间戳>" --yes
```

注意：所有步骤只指向 `/tmp` 路径；不要对 `~/.personal-os-data/` 执行删除或恢复。

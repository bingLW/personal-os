# 日记系统 v1.0 · 部署与使用手册

## 1. 前置条件

| 项 | 要求 |
|---|---|
| Node.js | ≥ 22.13.0 |
| pnpm | 9.15.9 |
| Memos | 稳定版 HTTP API（实测契约：`GET /api/auth/me`、`GET /api/memos?pageSize=&pageToken=&filter=`、`GET /api/memos/{uid}`） |
| 网络 | Personal OS 服务端能访问 Memos 的 `https://` 地址；浏览器可访问 Personal OS |
| 数据库 | 沿用现有 SQLite（`DATABASE_URL`），本次仅新增 4 张表 |

Memos 26.12.0-rc.1 的 RC 专属能力不作为运行依赖。

## 2. 环境变量

```dotenv
# Memos（只读镜像）
MEMOS_SYNC_ENABLED=true
MEMOS_BASE_URL=https://memos.example.com
MEMOS_API_BASE_PATH=/api
MEMOS_PAT=             # 在 Memos「设置 → 访问令牌」创建，只填在服务端
MEMOS_WEBHOOK_SECRET=  # 形如 whsec_<base64>，与 Memos Webhook 配置一致

# 日记 AI（默认全关）
DIARY_AI_ENABLED=false
DIARY_AI_CONTEXT_MAX_CHARS=60000
DIARY_AUTO_ANALYSIS_ENABLED=false
DIARY_JOB_SECRET=

# 复用 Phase 4 的 AI 配置（日记 AI 需要 AI_ENABLED=true 且以下完整）
AI_ENABLED=false
AI_BASE_URL=
AI_API_KEY=
AI_MODEL=
AI_TIMEOUT_MS=20000
```

约束：

- `MEMOS_BASE_URL` 必须 `https://`；仅 `localhost` / `127.0.0.1` / `::1` 允许 `http://`。
- `MEMOS_API_BASE_PATH` 以 `/` 开头、不以 `/` 结尾。
- `DIARY_AI_CONTEXT_MAX_CHARS` 范围 2,000–200,000。
- `DIARY_AI_ENABLED=true` 只有在 `AI_ENABLED=true` 且 Provider 配置完整时生效。
- PAT / secret / AI Key 不写进 Git、日志、前端状态或截图。

## 3. 升级步骤（已有实例）

```bash
cd /Users/bing/personal-os
git pull origin master
pnpm install
pnpm db:generate
pnpm db:deploy          # 只应用增量迁移，幂等
pnpm build
pnpm start              # 或 pm2/systemd 托管；本机日常用 pnpm dev（3001 端口）
```

迁移仅创建 `diary_memo_mirror`、`diary_sync_state`、`diary_webhook_event`、`diary_analysis_run`，不修改既有表。升级前仍建议备份：

```bash
pnpm backup
```

## 4. Memos 侧配置

1. **创建 PAT**：Memos → 设置 → 访问令牌 → 新建，复制到 `MEMOS_PAT`。
2. **验证连接**：登录 Personal OS → `/diary` → 「测试连接」，应返回账号标签与 host。
3. **全量同步**：点击「全量同步」并二次确认；首次同步建议在低峰执行。
4. **增量同步**：日常点击「增量同步」，或用 §5 的定时任务。
5. **Webhook**（可选，实时性更好）：
   - Memos → 设置 → Webhook → 新建。
   - URL：`https://<你的域名>/api/diary/webhook/memos`
   - 事件：memo 创建 / 更新 / 删除（含恢复）
   - 将生成的 `whsec_...` 填入 `MEMOS_WEBHOOK_SECRET` 并重启服务。
   - 用 Memos 的「测试」或新建一条 memo 验证；Personal OS 无需 Cookie，只验 HMAC。

> 深链假设 Memos 使用 `/m/{uid}`。若你的实例路径不同，详情页深链会指向该固定格式；可在 `src/server/diary/memos-config.ts` 的 `memosMemoWebUrl` 调整。

## 5. 定时任务

`POST /api/diary/jobs/run` 只认 Bearer，不接受 Cookie。crontab 示例：

```cron
# 每小时增量同步
5 * * * * curl -fsS -X POST https://<域名>/api/diary/jobs/run \
  -H "Authorization: Bearer $DIARY_JOB_SECRET" \
  -H "content-type: application/json" \
  -d '{"job":"sync"}' >/dev/null

# 每天 07:10 自动分析昨天（需 DIARY_AUTO_ANALYSIS_ENABLED=true 且日记 AI 已启用）
10 7 * * * curl -fsS -X POST https://<域名>/api/diary/jobs/run \
  -H "Authorization: Bearer $DIARY_JOB_SECRET" \
  -H "content-type: application/json" \
  -d '{"job":"daily-analysis"}' >/dev/null
```

任务返回 200 且 `data.ok=false` 时，`skippedReason` 说明跳过原因（未启用自动分析、日记 AI 未开启、区间数据过多）。`weekly-analysis` / `monthly-analysis` 以**周一**为周首日、按 `DEFAULT_TIMEZONE` 计算区间。

## 6. 使用说明

| 操作 | 路径 |
|---|---|
| 查看统计、时间线、同步面板、AI 分析 | `/diary` |
| 查看单条日记（只读、Memos 深链） | `/diary/{id}` |
| 全部分析历史 | `/diary/analysis` |
| 单份报告详情 | `/diary/analysis/{id}` |
| 导出 | `/diary` 内「导出 Markdown ZIP」「导出 JSONL」 |

AI 使用流程：

1. 选择类型（日 / 周 / 月 / 自定义 / 定向问答）与区间。
2. 按需勾选「纳入工作/学习/健身/复盘事实」「纳入身体指标」「纳入复盘正文」。
3. 「生成预览」→ 核对将发送的条数、省略数、脱敏数、上下文 hash。
4. 「确认生成报告」→ 报告落库；任何字段改动都会清空预览，必须重新预览。
5. AI 不会修改 Memos、项目、任务、工作日志、健身、学习、复盘事实。

清空镜像：`/diary` →「清空本地镜像」→ 二次确认 + 输入「清空镜像」。只删 diary 表数据，审计保留；Memos 原文不受影响。

## 7. 验收与排障

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
```

常见错误码：

| 码 | 处理 |
|---|---|
| `DIARY_DISABLED` | `MEMOS_SYNC_ENABLED=true` 后重启 |
| `MEMOS_UNCONFIGURED` | 检查 `MEMOS_BASE_URL` / `MEMOS_PAT` |
| `MEMOS_UNAUTHORIZED` | PAT 失效，重新创建 |
| `MEMOS_UNAVAILABLE` | 网络或 Memos 上游异常；看 `/diary` 的「最近同步」错误码 |
| `SYNC_INCOMPLETE` | 扫描未完成，未做删除对账；重试同步 |
| `WEBHOOK_SIGNATURE_INVALID` | secret 不一致或代理改写了 body；确认原始 body 透传 |
| `DIARY_AI_DISABLED` | 同时开启 `AI_ENABLED` 与 `DIARY_AI_ENABLED` 并补齐 Provider |
| `AI_CONTEXT_TOO_LARGE` | 缩短区间或关闭部分纳入来源 |
| `CONTEXT_CHANGED` | 数据在预览后变化，重新预览 |

## 8. 回滚

- 应用回滚：`git checkout <上一版本>` 并重新 `pnpm build && pnpm start`。
- 数据库：4 张 diary 表与既有表无外键耦合；如需彻底移除，先停服务、备份后执行新的迁移删除这 4 张表。**不要**直接手工删除生产库文件。
- 关闭功能：`MEMOS_SYNC_ENABLED=false`、`DIARY_AI_ENABLED=false` 即可让入口保持只读空态，不影响既有模块。

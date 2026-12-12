# 日记系统 v1.0 · 架构设计

## 1. 定位与边界

Memos 是日记原文的**唯一写入来源**；Personal OS 保存只读镜像，并在用户明确确认后调用受控 AI 生成分析报告。系统不反向写 Memos，不修改任何既有业务事实。

```
Memos（编辑 / 删除）
   │  Bearer PAT：/api/auth/me、/api/memos（分页）
   │  Webhook：Standard Webhooks 签名
   ▼
Personal OS 同步层（sync-service）
   ▼
SQLite 四张 diary 表（镜像 / 同步状态 / Webhook 事件 / 分析运行）
   ▼
查询统计层（query-service / export-service）
   ▼
/diary 页面 + 受控 AI（context → preview → generate → 证据过滤）
```

## 2. 数据模型（4 张新表，纯增量迁移）

| 表 | 作用 | 关键字段 |
|---|---|---|
| `diary_memo_mirror` | 日记只读镜像 | `memosName` 唯一、`memosUid`、`content`、`contentHash`、`tagsJson`、`attachmentsJson`、`createTime`/`updateTime`、`localDate`、`syncedAt`、`deletedAt` |
| `diary_sync_state` | 同步水位与游标 | `key`（如 `default`）、`incrementalCursor`、`lastIncrementalSyncAt`、`lastFullSyncAt`、`lastSuccessfulFullSyncAt`、`lastErrorCode`、`status` |
| `diary_webhook_event` | Webhook 幂等记录 | `webhookId` 唯一、`activityType`、`memosName`、`status`、`error`、`receivedAt`、`processedAt` |
| `diary_analysis_run` | AI 分析运行 | `analysisType`、`periodStart`/`periodEnd`、`promptVersion`、`model`、`contextHash`、`resultJson`、`sourceRefsJson`、`memosCount`、`wasTruncated`、`createdAt` |

- 日期：`localDate` 统一 `YYYY-MM-DD`，按 owner 时区（`DEFAULT_TIMEZONE`）计算；时间戳统一 UTC。
- 标签/附件/结果为 JSON 字符串，读写经 Zod/DTO 归一化。
- 删除采用墓碑：`deletedAt` 非空且清空正文与标签，保留行用于幂等对账与“已删除”计数。

## 3. 同步流程

### 3.1 连接测试

`GET {base}/api/auth/me` → 返回账号标签与 host；不落库、不写日志中的 PAT。

### 3.2 全量同步

1. 按 `pageSize=100` 遍历 `GET /api/memos?filter=parent == null && creator == "users/N"`。
2. 逐条 upsert：内容/标签/附件/时间任一变化 → 更新；完全相同 → `unchanged`。
3. 乱序保护：仅当远端 `updateTime` 不早于本地 `updateTime` 才覆盖。
4. 全部页成功后才做缺失对账：本地存在但本次未出现 → 墓碑。
5. 中途任一分页失败：**不**执行缺失对账，返回 `complete=false` 与错误码。

### 3.3 增量同步

使用 `diary_sync_state.incrementalCursor` 作为 `pageToken` 起点，语义与全量相同；成功后推进水位。重复执行幂等。

### 3.4 Webhook

- 头：`webhook-id`、`webhook-timestamp`、`webhook-signature`（`v1,<base64>`，可多值）。
- 签名原文：`webhook-id.timestamp.rawBody`；HMAC-SHA256；secret 为 `whsec_<base64>`。
- 时间窗 300 秒；先读原始 body 再验签。
- `webhook-id` 唯一入库；重复投递返回已处理状态，不重复拉取。
- `memo.created` / `memo.updated` / `memo.undeleted` → 按 resource name 拉取权威内容 upsert；`memo.deleted` → 墓碑；评论与非 memo 事件忽略。
- 未配置 `MEMOS_WEBHOOK_SECRET` 时路由返回配置错误，不静默接受。

### 3.5 清空镜像

只删 `diary_memo_mirror`、`diary_webhook_event` 与对应 `diary_analysis_run`；审计 `DIARY_MIRROR_CLEARED` 保留。不触碰任何业务表。

## 4. 查询与导出

- 列表：排除墓碑；`from/to`（本地日期）、`tag`、`q` 关键词；偏移游标（base64）分页；扫描上限 20,000 行。
- 统计：默认近 90 天；按本地日期计桶；标签计数区分大小写归一（小写聚合）；领域只认显式标签映射，UI 标注“来源：用户标签”。
- 导出：JSONL 每行 `{source:"memos", memosName, uid, localDate, tags, createTime, updateTime, displayTime, contentHash, content}`；Markdown 为 STORE-only ZIP（每条一个 `YYYY-MM-DD-uid.md`），单次最多 10,000 条，空结果 404。

## 5. 受控 AI

### 5.1 开关

必须同时满足：`DIARY_AI_ENABLED=true`、`AI_ENABLED=true`、Provider 配置完整。任一不满足：`DIARY_AI_DISABLED`(503) 或 `AI_UNAVAILABLE`(503)。

### 5.2 上下文

- 白名单来源：日记镜像、工作日志、学习记录、学习目标、训练记录、身体指标（默认不发）、日/周复盘（正文默认不发）。
- 区间校验：DAILY 同日；WEEKLY 7 天且从 owner 周首日开始；MONTHLY 自然整月；CUSTOM/QUESTION ≤92 天；结束不晚于今天。
- 预算：`DIARY_AI_CONTEXT_MAX_CHARS`（默认 60,000，范围 2,000–200,000）。按优先级（日记 10 → 工作/学习/健身 20 → 目标/指标 30 → 复盘 40）顺序装入，逐条裁剪；一条日记都放不下 → `AI_CONTEXT_TOO_LARGE`。
- 脱敏后计算 SHA-256 作为 `contextHash`；预览返回 DTO 与 hash。

### 5.3 生成

1. 重新构建上下文；hash 与预览不一致 → `CONTEXT_CHANGED`(409)。
2. 调用 Provider，`temperature=0`、`stream=false`、超时中止。
3. JSON 解析 + `.strict()` Schema；不合规 → `AI_OUTPUT_INVALID`(502)。
4. 证据过滤：`evidenceRefs` 必须是服务端 `sourceRefs` 子集；非法条目整条丢弃；所有小节被丢光的条目不计入报告。
5. 覆盖统计：`coverage` 一律用服务端计数，不信任模型输出。
6. 只写 `diary_analysis_run`；审计 `DIARY_ANALYSIS_GENERATED`（actor `AI_PROPOSAL`，不含正文）。
7. 页面以纯文本 `whitespace-pre-wrap` 渲染正文，不执行模型返回的 Markdown/HTML。

## 6. 安全模型

| 面 | 措施 |
|---|---|
| 认证 | `/api/diary/*`（除 Webhook/Job）沿用 `withOwner`：同源 + 会话 + owner |
| Webhook | 签名 + 时间窗 + `webhook-id` 去重；无 Cookie 依赖 |
| 定时任务 | 仅 `Authorization: Bearer <DIARY_JOB_SECRET>`，`timingSafeEqual`；拒绝 Cookie |
| 密钥 | PAT / secret / AI Key 仅服务端；状态接口只返回 host 与布尔 |
| AI 工具面 | 无 Shell、文件系统、任意网络、Memos 写入、MCP mutation |
| 数据泄露 | 预览/报告不含密钥；日志不打印正文与密钥；错误响应只给安全文案 |
| XSS | 日记正文与 AI 报告使用纯文本渲染 |
| 测试隔离 | 集成与 E2E 全部临时 SQLite；审计写入跟随注入库 |

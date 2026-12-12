# 日记系统 v1.0 · API 契约

所有响应统一为 `{ "data": ... }`（成功）或 `{ "code", "message", "details?" }`（失败）。
`/api/diary/*` 默认经 `withOwner`：**同源请求 + 有效会话 + owner**。Webhook 与 Job 例外，见 §3、§4。

## 1. 查询与同步（Cookie 会话）

### GET `/api/diary/status`

响应 `data: DiaryStatusDto`：

```json
{
  "syncEnabled": false,
  "configured": false,
  "connected": false,
  "aiEnabled": false,
  "baseUrlHost": null,
  "apiBasePath": "/api",
  "lastIncrementalSyncAt": null,
  "lastFullSyncAt": null,
  "lastSuccessfulFullSyncAt": null,
  "memoCount": 0,
  "deletedCount": 0,
  "pendingWebhookEvents": 0,
  "lastErrorCode": null,
  "syncStatus": "idle"
}
```

只暴露 host 与布尔；永不返回 PAT、Webhook secret、AI Key。

### POST `/api/diary/connection/test`

请求体：无（`{}` 亦可）。响应 `data: DiaryConnectionTestDto`：
`connected`、`baseUrlHost`、`apiBasePath`、`accountLabel`、`message`、`errorCode`。

### POST `/api/diary/sync`

请求（`.strict()`）：

```json
{ "mode": "incremental" }
{ "mode": "full", "confirmFullSync": true }
```

`full` 必须显式 `confirmFullSync: true`（输入 Schema 层拒绝缺省）。响应 `data: DiarySyncResultDto`：
`mode`、`created`、`updated`、`unchanged`、`tombstoned`、`failed`、`skipped`、`complete`、`startedAt`、`finishedAt`、`errorCode`。

- 未启用 → `DIARY_DISABLED`(503)；配置缺失 → `MEMOS_UNCONFIGURED`(503)
- 扫描不完整 → 结果 `complete=false`，错误码 `SYNC_INCOMPLETE`(502)
- 并发同步 → `SYNC_ALREADY_RUNNING`(409)

### GET `/api/diary/entries`

查询参数（`.strict()`）：`from`、`to`（`YYYY-MM-DD`）、`tag`（≤50）、`q`（≤100）、`limit`（1–100，默认 50）、`cursor`（不透明 base64url）。

响应：`data: DiaryEntryDto[]`，`meta: { nextCursor }`。已删除条目不返回；`summary` 已去除 `#` 与多余空白。

### GET `/api/diary/entries/{id}`

响应 `data: DiaryEntryDetailDto`：包含 `content`、`attachments[]`、`visibility`、`creatorName`、`deletedAt`、`memoWebUrl`。
不存在或已删除 → `NOT_FOUND`(404)。

### GET `/api/diary/analytics`

查询参数：`from`、`to`、`groupBy=day|week|month`（默认 `day`）。默认区间为近 90 天。

响应 `data: DiaryAnalyticsDto`：`from`、`to`、`groupBy`、`totalEntries`、`activeDays`、`entriesByDay[]`、`entriesByTag[]`、`entriesByDomain[]`（含 `sourceLabel:"用户标签"`）、`firstEntryDate`、`lastEntryDate`、`deletedCount`、`timeZone`。

### POST `/api/diary/mirror/clear`

请求：`{ "confirm": true }`。清空镜像、Webhook 事件、分析运行；保留业务数据与审计。
响应：`data: { memos, analyses, events }`。

### GET `/api/diary/export?format=jsonl|md`

- `jsonl`：`application/x-ndjson`，一行一条；字段 `source`、`memosName`、`uid`、`localDate`、`tags`、`createTime`、`updateTime`、`displayTime`、`contentHash`、`content`。
- `md`：`application/zip`，每条一个 `YYYY-MM-DD-uid.md`，STORE 压缩。
- 空结果 → 404；上限 10,000 条；响应头 `cache-control: no-store`、`x-content-type-options: nosniff`。

## 2. 受控 AI 分析（Cookie 会话）

### POST `/api/diary/analysis/preview`

请求（`.strict()`）：

```json
{
  "analysisType": "DAILY | WEEKLY | MONTHLY | CUSTOM | QUESTION",
  "periodStart": "2026-12-01",
  "periodEnd": "2026-12-01",
  "includePersonalOSContext": true,
  "includeBodyMetrics": false,
  "includeReviewText": false,
  "question": null
}
```

响应 `data: DiaryAnalysisPreviewDto`：`context`（已脱敏）、`contextHash`、`maskedCount`、`excluded[]`、`counts`、`omittedCount`、`wasTruncated`、`chunkCount`、`maxChars`、`warnings[]`、`model`、`promptVersion`。**不调用模型。**

错误：`DIARY_AI_DISABLED`(503)、`AI_UNAVAILABLE`(503)、`AI_CONTEXT_TOO_LARGE`(413)、区间非法 `VALIDATION_FAILED`(400)。

### POST `/api/diary/analysis/generate`

请求 = preview 请求 + `contextHash`（64 位小写 hex）+ `confirm: true`。

响应 201 `data: { run: DiaryAnalysisRunDto, droppedRefs, droppedItems }`。

错误：

| 码 | HTTP | 含义 |
|---|---|---|
| `CONTEXT_CHANGED` | 409 | 预览后数据变化，需重新预览 |
| `AI_OUTPUT_INVALID` | 502 | 模型输出非 JSON 或不符合 Schema |
| `AI_UNAVAILABLE` | 503 | 上游失败/超时/鉴权 |
| `DIARY_AI_DISABLED` | 503 | 双开关未同时满足 |

服务端行为：证据 refs 仅保留白名单内项；所有 refs 被过滤的条目整条丢弃；`coverage` 用服务端计数覆盖；只写 `diary_analysis_run`。

### GET `/api/diary/analysis`

查询：`analysisType`、`from`、`to`、`limit`（1–50，默认 20）、`cursor`。
响应：`data: { items: DiaryAnalysisRunSummaryDto[], nextCursor }`。

### GET `/api/diary/analysis/{id}`

响应 `data: DiaryAnalysisRunDto`；不存在 → 404。

## 3. Webhook（无 Cookie）

### POST `/api/diary/webhook/memos`

必需头：

```
webhook-id: msg_...
webhook-timestamp: 1800000000
webhook-signature: v1,<base64 HMAC-SHA256(webhook-id.timestamp.rawBody)>
content-type: application/json
```

负载（Memos 活动）：

```json
{ "activityType": "memo.created", "memo": { "name": "memos/<uid>" } }
```

响应 `data: { status: "processed" | "ignored" | "duplicate", ... }`。

| 情况 | HTTP / 码 |
|---|---|
| secret 未配置 | 503 `MEMOS_UNCONFIGURED` |
| 签名错误 / 缺 webhook-id | 401 `WEBHOOK_SIGNATURE_INVALID` |
| 时间戳超 300 秒 | 400 `WEBHOOK_TIMESTAMP_EXPIRED` |
| 负载非法 | 400 `VALIDATION_FAILED` |
| 重复 webhook-id | 200（幂等，`WEBHOOK_REPLAYED` 语义） |

## 4. 定时任务（Bearer）

### POST `/api/diary/jobs/run`

鉴权：`Authorization: Bearer <DIARY_JOB_SECRET>`（`timingSafeEqual`；不接受 Cookie）。

请求：`{ "job": "sync" | "daily-analysis" | "weekly-analysis" | "monthly-analysis" }`

响应 `data: DiaryJobResultDto`：`job`、`ok`、`skippedReason`、`sync`、`analysisRunId`、`finishedAt`。

- `DIARY_JOB_SECRET` 为空 → 503
- 密钥缺失/错误 → 401
- 自动分析未启用 → 200，`ok=false`，`skippedReason="自动分析未启用（DIARY_AUTO_ANALYSIS_ENABLED）"`
- 上下文过大 / 日记 AI 未启用 → 200，`ok=false`，`skippedReason` 为对应中文原因

## 5. 证据引用格式（`evidenceRefs`）

允许的前缀：

```
memos/<uid>
work-log/<id>
study-session/<id>
learning-goal/<id>
workout-session/<id>
body-metric/<id>
daily-review/<YYYY-MM-DD>
weekly-review/<weekStart>
```

不在白名单 → 丢弃并计入 `droppedRefs`。任何情况下模型都不能凭 refs 触发写操作。

# Phase 3 施工图 — 移动与数据韧性

> 状态：v1.0（开工基线，2026-12-06）
> 依据：PRD §9 Phase 3、§10 移动与离线验收、技术架构 §7（PWA 与离线同步）、§9.4（备份恢复）、开发提示词 Phase 3。
> 前置：Phase 0–2.1 已收尾；Phase 2 的 K1（首页今日健身/学习）已由 Phase 2.1 关闭；K2/K3 测试缺口并入本阶段 T39。

---

## 0. 范围与硬边界

### 0.1 本阶段交付

1. **PWA 外壳**：manifest、安装图标、Service Worker、离线提示页；可安装，应用名与图标正确。
2. **离线快速记录**：IndexedDB `pendingCaptures` 队列；断网创建显示「本机待同步」；联网后自动/手动同步；`clientCaptureId` 幂等，重复提交只落一条；失败保留并可重试。
3. **数据导出**：全量 JSON（可回环导入）、按数据集的 CSV、可读的 Markdown 摘要。
4. **数据导入**：JSON 预览（校验 + 计数 + 错误清单）与事务式应用；**仅允许导入到空业务库**。
5. **备份与恢复**：SQLite 一致性备份（`VACUUM INTO`）+ uploads + 校验清单；实际恢复演练报告；可选口令加密。
6. **移动端验收**：360 / 390 / 430px 无关键横向溢出；新入口触控目标 ≥44px。
7. **收尾**：K2（`studySession.resource` 断言）、K3（有氧/骑行 UI 录入）补测；README / CHANGELOG / PRD / 验收清单 / HANDOFF / 验收报告更新。

### 0.2 明确不做

- 不做离线修改项目、任务、里程碑、RAID、健身、学习等权威数据；离线**只新增快速记录**。
- 不做多设备双向合并、last-write-wins 或服务端推送；冲突只在幂等键层面暴露。
- 不把认证响应、个人页面 HTML、个人 API 响应放入 Cache Storage。
- 不把密码、Session Cookie、API Key 写入 IndexedDB / localStorage。
- 不新增 Prisma 表、列或 migration；Phase 3 保持 `init` + `riskScoreOverride` 两条迁移。
- 不引入第三方 PWA / IndexedDB / 图表 / 加密依赖；加密用 Node `crypto`。
- 不做 JSON 增量合并；导入是「空库迁移 / 灾后恢复」工具，不是同步协议。

### 0.3 关键决策（开工前拍板）

| # | 决策 | 理由 |
|---|---|---|
| P3-D1 | Service Worker **只缓存静态资源**（`/_next/static/*`、图标、`/offline.html`）；导航请求 network-first，失败回离线页；**不缓存任何页面 HTML 与 `/api/*`** | 满足 PRD / 架构 §7.1；避免个人数据落入共享 Cache Storage |
| P3-D2 | Service Worker 仅在 `NODE_ENV=production` 注册 | dev / E2E 不引入缓存竞态；离线队列本身不依赖 SW，功能仍可验收 |
| P3-D3 | 离线提交采用「先请求、网络失败再入队」；服务端已明确返回的校验错误不入队 | 保留现有在线表单的字段错误体验；只有真正“没到服务端”的记录才暂存 |
| P3-D4 | 队列记录状态：`pending` → `syncing` → 成功后删除；失败置 `failed` 并保留，记录 `retryCount` / `lastError` | PRD 要求“同步失败不清空、不误认为已同步” |
| P3-D5 | 新增可选请求字段 `source: "WEB" \| "PWA_OFFLINE"`（默认 `WEB`），落 `QuickCapture.source` | 来源可追溯；不信任客户端传任意值；无 schema 变更 |
| P3-D6 | 同 `clientCaptureId` 的服务端记录若 `rawText` / `domain` 与本地不同，客户端标记「冲突」并保留本地副本，提供「保留服务端并移除本地」 | 不改变服务端既有幂等语义（返回既有记录）；冲突对用户可见，不静默覆盖 |
| P3-D7 | JSON 导出包含业务数据与 owner 展示偏好；**排除** `passwordHash`、Session、AuthThrottle、AuditEvent、ActivityEvent、`suggestionJson` | 不泄露凭据；审计与时间线是派生/系统数据，导入不还原 |
| P3-D8 | JSON 导入**只允许空业务库**（所有业务表计数为 0）；owner 不导入、不覆盖 | 避免破坏性合并；导入失败整体回滚 |
| P3-D9 | 导入保留原 ID 与关系；按依赖顺序写入（项目 → 快速记录 → 任务父级 → 子任务 → 里程碑 → RAID → 工作日志 → 健身 → 学习 → 复盘） | SQLite 外键即时校验，父级必须先存在 |
| P3-D10 | 备份使用 `VACUUM INTO` 生成一致性快照（同连接、无需停服），再复制 uploads 与写 manifest（SHA-256 + 行数） | 避免复制正在写入的 `.db` / `-wal`；不新增依赖 |
| P3-D11 | 恢复要求服务已停止；恢复前自动对当前库做安全备份；校验 SHA-256 与 `PRAGMA integrity_check` 后才替换 | 恢复是破坏性操作，必须先留退路 |
| P3-D12 | 加密备份用 AES-256-GCM，口令来自 `BACKUP_PASSPHRASE`，文件含 salt/iv/tag；非加密备份 manifest 明示 `encrypted:false` | 满足“云盘备份应加密”，且不引入依赖 |
| P3-D13 | CSV 每数据集一个文件；Markdown 为可读摘要；两者只读，不承诺回环导入 | 降低格式复杂度；回环只由 JSON 保证 |

---

## 1. PWA 外壳（T34）

### 1.1 文件与行为

- `public/manifest.webmanifest`
  - `name: "Personal OS"`，`short_name: "Personal OS"`，`lang: "zh-CN"`，`start_url: "/"`，`scope: "/"`，`display: "standalone"`。
  - `background_color` / `theme_color` 取现有浅色主题色（`#f7f7f8`）。
  - 图标：192×192、512×512、512×512 `purpose: "maskable"`；另有 `apple-touch-icon` 180×180。
- 图标源：仓库内静态 SVG 源（`public/icons/icon.svg`）→ 一次性生成为 PNG 并提交；运行时不依赖图像库。
- `public/offline.html`：无个人信息，说明“当前离线、页面不可用；快速记录会暂存在本机”，不引用认证接口。
- `public/sw.js`：
  - `install`：预缓存 `offline.html`、manifest、图标；`skipWaiting`。
  - `activate`：删除旧版本缓存；`clients.claim`。
  - `fetch`：
    - 非 GET 或跨源 → 直接 `fetch`；
    - `/api/*` → 直接 `fetch`（不读不写缓存）；
    - 导航请求 → network-first，失败回 `offline.html`；
    - `/_next/static/*` 与图标 → cache-first，运行时写入带版本缓存；
    - 其它 → network-only。
- 注册组件：`PwaRegister`（client），仅 production 注册；在根布局挂载，失败静默并 `console.warn`。
- 元数据：根布局增加 `manifest`、`icons`、`appleWebApp`、`formatDetection`；不改现有 viewport 语义。

### 1.2 验收

- `next build` 产物含 manifest / SW / 图标；`sw.js` 不含 `/api/` 缓存分支的反向行为。
- E2E：manifest 可访问且 JSON 字段正确；`/offline.html` 可访问；production 注册逻辑不存在于 dev（单测源文本或构建产物断言）。
- 现有页面在 360/390/430px 无横向溢出。

---

## 2. 离线快速记录（T35）

### 2.1 数据模型（IndexedDB）

库：`personal-os-offline`，版本 `1`，store `pendingCaptures`，`keyPath: "clientCaptureId"`。

```ts
type PendingCapture = {
  clientCaptureId: string; // UUID，草稿创建时生成一次
  rawText: string;         // 逐字保存
  domain: CaptureDomain;
  projectId?: string;
  occurredAt: string;      // ISO，入队时定稿
  entryType?: string;
  createdAt: string;       // ISO
  syncStatus: "pending" | "syncing" | "failed";
  retryCount: number;
  lastError?: string;
  conflict?: { serverRawText: string; serverDomain: string };
};
```

不存任何凭据。IndexedDB 不可用（隐私模式/禁用）时降级：离线提交直接报错，不入队。

### 2.2 提交流程

1. 在线优先：`POST /api/captures` 带 `source: "PWA_OFFLINE"`（仅离线队列/离线失败转存时；在线普通保存保持 `WEB`）。
2. 网络异常（fetch 抛错 / `status === 0`）→ 生成或复用 `clientCaptureId` 入队 `pending`，清空表单，提示「已暂存本机，待同步」。
3. 服务端明确拒绝（400/409 等）→ 按现有方式展示字段错误，**不入队**。
4. 401 → 跳登录，不入队。

> 在线普通保存仍显示「已保存」；只有入队记录显示「待同步」。两者文案不得混用。

### 2.3 同步

- 触发：`online` 事件、页面挂载时（`navigator.onLine`）、用户点「立即同步」、单条「重试」。
- 单飞：模块级 Promise 防并发重复 POST；每条先置 `syncing`。
- 请求体：`{ clientCaptureId, rawText, domain, occurredAt, projectId?, entryType?, source: "PWA_OFFLINE" }`。
- 成功：
  - 服务端返回 `created: true` 或 `false`（幂等命中）均视为成功；
  - 若返回记录与本地 `rawText` / `domain` 不一致 → 标记 `failed` + `conflict`，保留本地并提示；
  - 一致 → 从队列删除，累计「已同步 N 条」。
- 失败：
  - 401 → 停止同步，提示重新登录，队列保留；
  - 网络错误 / 5xx → `failed`，`retryCount++`，保留；
  - 400 → `failed`，展示服务端消息，保留供用户删除或修正数据源后重试。
- 冲突操作：「保留服务端并移除本地」只删本地队列项，不写服务端；「复制本地内容」提供文本复制入口。

### 2.4 UI

- `/capture` 表单下方新增 `OfflineQueuePanel`（client）：
  - 标题「本机待同步」+ 计数；在线/离线状态文字；
  - 空态不渲染或显示一行「本机没有待同步记录」；
  - 每条：领域徽章、原文预览（换行保留）、状态、错误/冲突说明、`重试` / `删除本地副本`（危险操作二次确认可简化为原生 confirm，或复用对话框）；
  - 「立即同步」按钮，同步中禁用并显示进度；
  - 成功后显示 `role="status"` 的「已同步 N 条」；失败显示 `role="alert"`。
- 页面标题旁/面板内标注：「离线记录只暂存本机，未同步前不会进入服务端备份」。

### 2.5 测试

- 单元：`syncPendingCaptures` 编排器（注入 store 与 send）覆盖：成功删除、失败保留并计数、冲突保留、401 停止、并发只发一次、部分成功。
- 集成：`source` 持久化（`PWA_OFFLINE` / 默认 `WEB`）；同 UUID 重复提交只一行。
- E2E：登录 → `/capture` → `context.setOffline(true)` → 提交唯一文本 → 见「待同步」→ 恢复网络 → 点同步 → 见「已同步」→ 通过 `/api/captures?q=唯一文本` 断言 `total === 1`；再点一次同步不产生重复。另一个用例：刷新页面后待同步项仍在（IndexedDB 持久化）。

---

## 3. 数据导出（T36）

### 3.1 JSON 全量导出

`GET /api/export?format=json`（owner）：

```json
{
  "format": "personal-os-export",
  "version": 1,
  "exportedAt": "ISO",
  "appVersion": "0.1.0",
  "timezone": "Asia/Shanghai",
  "data": {
    "owner": { "email": "...", "displayName": null, "timezone": "...", "locale": "zh-CN", "weekStartsOn": 1, "dateFormat": "yyyy-MM-dd", "theme": "system" },
    "projects": [],
    "quickCaptures": [],
    "tasks": [],
    "milestones": [],
    "raidItems": [],
    "workLogs": [],
    "exercises": [],
    "workoutSessions": [],
    "exerciseSets": [],
    "bodyMetrics": [],
    "learningGoals": [],
    "studySessions": [],
    "dailyReviews": [],
    "weeklyReviews": []
  }
}
```

- 所有日期为 ISO 字符串；`tagsJson` 保留原字符串（不解析再序列化，避免语义漂移）。
- 响应头：`content-type: application/json; charset=utf-8`、`content-disposition: attachment; filename="personal-os-export-YYYYMMDD-HHmmss.json"`、`cache-control: no-store`。
- 空库也导出合法结构；不因某表为空省略键。

### 3.2 CSV / Markdown

- `GET /api/export?format=csv&dataset=<name>`：`projects | tasks | milestones | raid-items | work-logs | captures | workout-sessions | body-metrics | learning-goals | study-sessions`。
  - UTF-8 BOM；CRLF；RFC 4180 双引号转义；列名中文；日期 ISO 或 `YYYY-MM-DD`。
  - 单次上限沿用各表全量（v0.1 单用户，数据量有限）；响应 `no-store`。
- `GET /api/export?format=markdown`：一份摘要，含生成时间、时区、各域计数、项目/任务/RAID/工作日志/训练/学习/复盘表格。只读展示，不做导入。
- 非法 `format` / `dataset` → 400 `VALIDATION_FAILED`（zod）。

### 3.3 UI

- `/settings` 新增「数据导出」Card：
  - 「下载 JSON 全量备份（可导入）」按钮；
  - CSV 数据集下拉 + 下载；
  - 「下载 Markdown 摘要」按钮；
  - 说明：JSON 含个人数据，请妥善保管；导出不包含密码、会话与审计。
- 全部使用原生 `<a download>`，不引入客户端状态；链接带 `data-testid` 便于 E2E。

### 3.4 测试

- 单元：CSV 转义（逗号、引号、换行、BOM）、Markdown 分区与计数、非法参数 schema。
- 集成：临时库造多域数据 → 导出 JSON 结构与排除字段（无 `passwordHash` / Session / Audit）→ CSV 行数；空库导出空数组。
- E2E：设置页下载 JSON，断言文件名与 `format` 字段；Markdown/CSV 各下载一次。

---

## 4. 数据导入（T37）

### 4.1 预览

`POST /api/import/preview`，body 为导出 JSON 原文（`content-type: application/json`，上限 10 MB）：

返回：

```json
{
  "valid": true,
  "version": 1,
  "counts": { "projects": 1, "tasks": 3, "...": 0 },
  "existing": { "totalBusinessRows": 0 },
  "errors": [],
  "warnings": []
}
```

- 用 zod 校验顶层格式、版本、每类记录字段与枚举；引用完整性在内存图校验（`projectId`、`parentTaskId`、`goalId`、`sourceCaptureId`、`relatedTaskId` 等）。
- `errors` 最多返回前 20 条，含 `path` 与中文消息；`warnings` 记录“将忽略的派生/未知字段”。
- 预览**不写库**。

### 4.2 应用

`POST /api/import`，body `{ payload: <导出 JSON 原文>, confirm: true }`：

- 先重复预览校验；若 `errors` 非空 → 400。
- 若业务库非空（任一业务表 count > 0）→ 409「仅支持导入到空库；请先备份并清空数据」。
- 单事务写入；任一步失败整体回滚。
- 写入顺序：projects → quickCaptures → tasks（先无父级，再子级）→ milestones → raidItems → workLogs → exercises → workoutSessions → exerciseSets → bodyMetrics → learningGoals → studySessions → dailyReviews → weeklyReviews。
- owner 不导入；`source` 原样保留（含 `IMPORT` / `PWA_OFFLINE`）。
- 成功写审计 `DATA_IMPORTED`（只记计数，不记内容），返回各表导入数。
- 事务外不留下部分数据；导入后时间线/分析/首页直接按既有查询读新数据。

### 4.3 UI

- `/settings` 新增「数据导入」Card（client `ImportPanel`）：
  - 文件选择 `.json`（≤10MB）+「预览」；
  - 预览显示每表计数、库是否为空、错误/警告；
  - 仅当 `valid && existing.totalBusinessRows === 0` 时启用「确认导入」；
  - 二次确认文案：「导入会写入当前空数据库，无法撤销；建议先下载 JSON 备份」；
  - 成功后显示计数并 `router.refresh()`；失败显示 `role="alert"`。
- 上传用 `fetch` 直接发送原始 JSON（`content-type: application/json`），不经 `postJson` 包一层，避免二次转义。

### 4.4 测试

- 单元：导入 schema（版本、未知字段、枚举、日期）、引用完整性错误定位。
- 集成：造数据 → 导出 → 清空临时库 → 预览 → 应用 → 逐表比对行数与关键字段；重复应用（库非空）→ 409；中途外键错误 → 回滚（目标表仍为空）；空库导入空导出 → 0。
- E2E：设置页上传导出的 JSON → 预览计数 → 因库非空提示不可导入（共享 E2E 库非空，这是真实保护路径）。空库应用路径由集成测试覆盖。

---

## 5. 备份与恢复（T38）

### 5.1 备份

`pnpm backup`（`tsx scripts/backup.ts`）：

1. 从 `DATABASE_URL` 解析 SQLite 文件路径；拒绝 `:memory:`。
2. `VACUUM INTO '<out>/personal-os.db'`（目标必须不存在）；写前创建临时目录。
3. `PRAGMA integrity_check` + 关键表计数（owner/project/task/capture/…）。
4. 复制 `STORAGE_DIR` 到 `<out>/uploads/`（不存在则建空目录）。
5. 可选加密：设置 `BACKUP_PASSPHRASE` 时，用 AES-256-GCM 加密数据库文件为 `personal-os.db.enc`，删除明文；manifest 记 `encrypted: true`、salt/iv/tag、原文件 SHA-256。
6. 写 `manifest.json`：格式版本、创建时间、appVersion、数据库 SHA-256、各表计数、uploads 文件数、加密信息。
7. 输出目录路径；默认 `<BACKUP_DIR>/personal-os-YYYYMMDD-HHmmss`。

### 5.2 恢复

`pnpm restore --from <dir> [--yes] [--skip-safety-backup]`：

1. 必须显式 `--yes`；不提供交互式确认（脚本用于演练/灾后恢复）。
2. 校验 manifest 与 SHA-256；加密备份要求 `BACKUP_PASSPHRASE`，解密到临时文件后校验。
3. 要求服务已停止（文档写明；脚本对目标库做 `BEGIN IMMEDIATE` 试探，能被其他连接锁住则中止）。
4. 默认先对当前库做一次安全备份（同 5.1 的 `VACUUM INTO`）。
5. 用 `prisma.$disconnect()` 关闭连接 → 替换数据库文件 → 删除旧 `-wal` / `-shm` → 重新连接。
6. `PRAGMA integrity_check`、`_prisma_migrations` 存在性、关键表计数；全部通过才算成功。
7. uploads：默认整体替换，替换前把当前 uploads 移到 `<out>/uploads-before-restore-<ts>`；`--skip-uploads` 可跳过。
8. 失败时不覆盖当前库（解密/校验阶段失败直接退出；替换后校验失败则提示用安全备份回滚）。

### 5.3 演练

- 在临时库 + 临时 STORAGE_DIR 上执行：造数据 → 备份 → 破坏/清空 → 恢复 → 逐表计数与关键字段一致 → `vendor` 完整性检查通过。
- 报告：`docs/architecture/phase3-backup-restore-drill.md`，记录命令、输出摘要、时间、环境；不写真实库路径。
- 加密备份另跑一次：设置口令 → 备份 → 解密恢复 → 计数一致；错误口令必须失败且不覆盖。

### 5.4 测试

- 单元：manifest 校验、SHA-256、加解密往返、错误口令、路径解析。
- 集成/脚本测试：临时库备份 + 恢复 + 计数；`pnpm backup` / `restore` 子进程退出码。
- 不新增运行时依赖；`tsx` 已在 devDependencies。

---

## 6. 收尾与验收（T39）

### 6.1 补测

- K2：集成测试断言 `studySession.resource` 创建/更新/DTO 原样返回。
- K3：E2E 在 `/fitness` 填一次 CARDIO（时长、距离）并断言保存后可见。

### 6.2 移动验收

- 360/390/430px：`/capture`（含待同步面板）、`/settings`（导出/导入卡片）、`/fitness` 无横向溢出；按钮/链接命中区 ≥44px。
- 断网 + 离线提交 + 恢复网络同步的 E2E 已在 T35；PWA manifest/offline 页在 T34。

### 6.3 文档

- `README`：PWA 安装、离线记录、导出/导入、备份/恢复命令与 Docker 注意事项、已知限制。
- `CHANGELOG`：T34–T39 分组记录，门禁实测值。
- PRD / 验收清单：Phase 3 条目状态（PASS / NOT RUN 如实记录）。
- `HANDOFF.md`：阶段进度、任务台账、Schema 实况（仍为 0 变更）、基线数字、新坑。
- `docs/architecture/phase3-acceptance-report.md`：逐条证据、已知限制。

### 6.4 门禁

`pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm build`；`pnpm test:e2e` 单独跑。所有数字以 HEAD 实跑为准，不先写死。

---

## 7. 风险与缓解

| 风险 | 缓解 |
|---|---|
| Service Worker 缓存旧静态资源导致升级后白屏 | 缓存名带版本；activate 清旧缓存；导航 network-first；dev 不注册 |
| IndexedDB 在隐私模式不可用 | 捕获 `open` 失败并降级为“离线不可暂存”，明确提示，不假装已保存 |
| 并发同步产生重复记录 | 单飞 Promise + 服务端唯一索引 + 集成/E2E 重复点击断言 |
| 导入部分写入 | 单事务 + 预览 + 空库限制 + 回滚测试 |
| 备份复制到正在写入的库 | `VACUUM INTO` 一致性快照，不直接 `cp` |
| 恢复误覆盖 | 必须 `--yes`、服务停止、SHA-256、安全备份、完整性检查 |
| 加密口令丢失 | manifest 明示加密；文档写明口令丢失不可恢复；不把口令写入备份目录 |
| PWA 缓存泄露个人数据 | SW 对 `/api/*` 与导航 HTML 零缓存；设置 `Cache-Control: no-store` 的 API 不受影响 |
| 新功能拖慢现有门禁 | 任务小步提交；每任务 lint/typecheck/相关测试；最终全量 |

---

## 8. 任务台账与提交约定

| 任务 | 内容 | 主要落点 | 验收 |
|---|---|---|---|
| T34 | PWA 外壳 | `public/manifest.webmanifest`、`public/sw.js`、`public/offline.html`、图标、`PwaRegister`、根布局元数据 | manifest/离线页可访问；dev 不注册；构建通过 |
| T35 | 离线快速记录 | `src/lib/offline/*`、`OfflineQueuePanel`、CaptureForm、capture schema/repository `source` | 断网暂存 → 联网同步一条；失败保留；冲突可见 |
| T36 | 导出 | `src/modules/export/*`、`src/app/api/export/route.ts`、设置页导出卡片 | JSON/CSV/Markdown 下载；无敏感字段 |
| T37 | 导入 | `src/modules/import/*`、`src/app/api/import/{preview,route}.ts`、`ImportPanel` | 预览、空库限制、事务回滚、回环一致 |
| T38 | 备份恢复 | `scripts/backup.ts`、`scripts/restore.ts`、package scripts、演练报告 | 备份/恢复/加密往返；临时库演练 |
| T39 | 收尾 | K2/K3、移动验收、文档与验收报告 | 全量门禁 + E2E；文档同步 |

提交格式：`feat(T3x): 中文摘要`；每任务收尾跑对应测试；最终统一跑全量门禁后推送 `origin/master`。

---

## 9. 与既有规范的衔接

- 所有 Route Handler 走 `withOwner` / `createRouteHandler`；导出/导入同样。
- 服务层只抛 `AppError`；导入“库非空”用 `CONFLICT`，格式/引用错误用 `VALIDATION_FAILED`。
- 日期字符串沿用 `@/lib/dates`；导出/导入不自行解析时区。
- 审计动作扩展集中在 `AUDIT_ACTIONS`；不散落字符串。
- 导航诚实性：Phase 3 不新增主导航项；导出/导入放在 `/settings` 内。
- 空态/错误/成功三态沿用现有组件与 `role="status"` / `role="alert"`。
- 不修改 `prisma/schema.prisma`；若未来确需变更，必须单独拍板并登记。

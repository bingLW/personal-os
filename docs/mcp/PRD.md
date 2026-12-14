# Personal OS MCP Server v1.0

> 产品需求文档（PRD）  
> 版本：v1.0  
> 日期：2026-12-14  
> 目标仓库：<https://github.com/bingLW/personal-os>  
> 目标目录：`docs/mcp/PRD.md`  
> 状态：待开发；本文件是开发基线，不代表功能已实现。

---

## 1. 执行摘要

Personal OS MCP Server 为现有 Personal OS 增加一个标准化、受控、只读的 Model Context Protocol（MCP）接口，使 WorkBuddy、OpenClaw、Hermes、Codex 及其他兼容 MCP 的 Agent 客户端能够通过统一协议查询个人工作、健身、学习、日记、复盘和分析数据。

本项目**不开发新的 Agent Runtime，不在 Personal OS 内实现 LLM 对话编排**。Agent Host 负责自然语言交互、推理、记忆和任务规划；Personal OS 负责数据真实性、业务规则、权限校验、结构化结果和审计。

核心原则：

1. **复用现有 Service 层**：MCP 是适配层，不是第二套业务后端。
2. **只读优先**：v1.0 不提供创建、修改、删除任何个人事实数据的 MCP 工具。
3. **最小权限**：每个 Agent 客户端使用独立 Bearer Token，并按领域授予只读 scope。
4. **证据可追溯**：摘要和统计结果必须包含时间范围、数据来源、记录 ID、数据新鲜度和局限性。
5. **Agent 可替换**：不绑定 WorkBuddy、OpenClaw、Hermes 或 Codex 中的任何一家。
6. **默认关闭**：未启用 MCP 时，现有 Personal OS 功能不受影响。
7. **不制造数据**：没有真实数据或后端服务支持的能力，不得以空壳工具或硬编码值冒充已实现。

## 2. 现有仓库基线与边界

根据 2026-12-14 对公开仓库 `master` 分支的检查，当前项目基线如下。实现 Agent 必须在开发开始时重新检查 HEAD，因为仓库可能继续变化。

| 项目 | 当前基线 | 对 MCP 开发的影响 |
|---|---|---|
| 应用框架 | Next.js 16 App Router | MCP HTTP 入口使用 Route Handler，Node runtime |
| 前端 | React 19、Tailwind CSS v4 | 仅需为 Token 管理增加设置界面，不建设 Agent 聊天 UI |
| 语言 | TypeScript 5.9 | MCP Server 使用 TypeScript |
| ORM | Prisma 7 | 新增 Token / Audit 模型时通过迁移维护 |
| 数据库 | SQLite | 保持单用户部署模型，不引入独立数据库 |
| Node.js | >=22.13.0 | 满足当前官方 MCP TS SDK v2 的 Node 运行基线 |
| 包管理 | pnpm 9.15.9 | 更新 package.json 与 pnpm-lock.yaml |
| 校验 | Zod 4 | 复用现有 Zod 版本定义 MCP 入参与返回结构 |
| 架构 | `src/app`、`src/modules`、`src/server`、`src/lib` | 遵守现有分层，不让 MCP Route Handler 直接访问 Prisma |
| 日记 | Phase 5，Memos 只读镜像 | 可以查询 Personal OS 已同步的日记镜像；Memos 仍是原文来源 |
| AI | 现有受控 AI 草稿/分析 | MCP 不替代或绕过现有 AI 安全控制 |
| 健身 | 现有训练与身体指标记录 | v1 读取现有健身服务；Apple Health 尚未作为已完成数据源 |

### 2.1 明确不作为 v1 前提的能力

- 不假定 Apple Health / HealthKit Bridge 已经开发完成。
- 不假定已有独立的 `/api/analytics` HTTP API。现有分析页面可以在服务端直接调用 `analyticsService`；MCP 应复用该 Service，而不是为了 MCP 再绕一层内部 HTTP。
- 不假设 WorkLog 具有时长字段。若现有模型没有时间消耗数据，不得从记录条数推算工作时长。
- 不假定所有领域都有可用的目标、评分或统一综合分。
- 不把 Memos 原始 PAT、AI Provider API Key、`AUTH_SECRET` 或数据库凭证暴露给 MCP 客户端。
- 不允许 MCP 工具直接访问文件系统、Shell、SQLite、Prisma Client 或任意网络。

## 3. 产品目标与非目标

### 3.1 目标

- 为外部 MCP 客户端提供统一远程连接地址。
- 为工作、健身、学习、日记、复盘和综合分析提供少量高价值只读工具。
- 允许用户为不同 Agent 创建、查看和撤销独立 Token。
- 对每个工具调用执行认证、授权、参数校验、范围限制、速率限制和审计。
- 通过标准 JSON 输出结构化事实，并附带来源和统计口径。
- 让外部 Agent 能通过自然语言完成跨领域查询，例如“过去 30 天工作投入与训练频率是否同步变化”。
- 提供一组 MCP Prompts，指导 Agent 按证据和数据限制完成周/月复盘。
- 不影响 Personal OS 当前页面、数据库记录和业务 API。

### 3.2 非目标

v1.0 不包含：

- 新建内置 AI 聊天页面或自研 Agent Runtime。
- MCP 写工具，例如创建任务、修改学习计划、写入训练记录、创建日记、修改或删除记录。
- 多 Agent 自主协作、任务队列编排或长时间后台自治。
- 任意 SQL、Shell、文件系统、浏览器或通用 HTTP 请求工具。
- 自动读取 Memos 管理员 Token 或 Apple Health 数据。
- 直接读取外部 Apple Health / HealthKit 数据。待 HealthKit Bridge 完成后再把相应数据纳入既有 Fitness Service。
- 将所有个人数据一次性打包给 Agent。
- 将相关性解释为因果关系，或生成没有统计依据的效率分、健康分、人格评分。

## 4. 用户与使用场景

### 4.1 用户

唯一用户是 Personal OS 的所有者。MCP 客户端（WorkBuddy、OpenClaw、Hermes、Codex 等）作为不同的外部调用主体，每个客户端使用独立 Token。

### 4.2 典型场景

**场景 A：跨领域查询**

用户在 Agent 中询问：“过去 30 天工作压力是否影响我的英语学习和健身？”Agent 根据问题调用工作摘要、学习摘要、健身摘要和日记搜索工具，整合时间趋势，并在输出中区分客观数据、日记主观描述和推测。

**场景 B：周复盘**

用户询问：“帮我准备上周复盘。”Agent 调用 `get_review_history`、`get_work_summary`、`get_fitness_summary`、`get_learning_summary` 与 `search_diary`，整理进展、阻碍、重复问题和下周建议。

**场景 C：目标检查**

用户询问：“哪些目标连续几周没有实际进展？”Agent 调用目标进度和相关领域记录，找出计划与执行差距，并提供来源记录。

**场景 D：日记检索**

用户询问：“我最近什么时候提到过工作倦怠？”Agent 调用 `search_diary`，先返回匹配摘要；确实需要上下文时，再用 `get_diary_entry` 读取少量指定记录。

**场景 E：健身变化**

用户询问：“近一个月训练频率、训练时长和体重有什么变化？”Agent 调用现有健身统计工具。当前数据只覆盖 Personal OS 已有健身记录，不得声称涵盖 Apple Health 的步数、心率或活动能量。

## 5. 总体架构

```text
┌─────────────────────────────────────────────────────────────┐
│                    External MCP Agent Hosts                  │
│          WorkBuddy / OpenClaw / Hermes / Codex / ...         │
│       Natural language · Planning · Memory · Reasoning       │
└────────────────────────────┬────────────────────────────────┘
                             │ MCP over Streamable HTTP
                             │ HTTPS + per-client Bearer Token
┌────────────────────────────▼────────────────────────────────┐
│                Personal OS MCP Endpoint                      │
│                  POST/GET/DELETE /api/mcp                     │
│  Host/Origin validation · Authentication · Scope enforcement │
│       Rate limiting · Input validation · MCP SDK              │
└────────────────────────────┬────────────────────────────────┘
                             │ typed service calls
┌────────────────────────────▼────────────────────────────────┐
│              MCP Adapter / Tool Registry                     │
│ Tools · Resources · Prompts · DTO mapping · Evidence metadata │
└────────────────────────────┬────────────────────────────────┘
                             │ existing service interfaces only
┌────────────────────────────▼────────────────────────────────┐
│                  Existing Personal OS Services                │
│ Work · Fitness · Learning · Diary · Review · Analytics        │
└────────────────────────────┬────────────────────────────────┘
                             │
┌────────────────────────────▼────────────────────────────────┐
│            Existing Prisma Repositories / SQLite             │
│                  Personal OS single-user data                │
└─────────────────────────────────────────────────────────────┘

Additional cross-cutting controls:
- MCP API Token registry (hashed tokens, scopes, expiry, revocation)
- MCP Audit log (tool name, principal, status, duration, counts)
- Existing application authentication for Token management UI/API
```

### 5.1 关键架构原则

- MCP Route Handler 是协议入口，不承载业务查询逻辑。
- MCP Tool Handler 只调用 `src/server/services` 中现有服务，或通过现有 Repository/Service 层补齐缺失的只读方法。
- 不允许 `src/app/api/mcp/route.ts` 直接 import Prisma Client 或自行拼接数据库查询。
- MCP DTO 与内部 Prisma Model 解耦，不能直接将数据库实体原样返回。
- MCP Server 不调用 LLM Provider；模型调用发生在外部 Agent Host。
- MCP Server 不保存 Agent 对话记忆；长期记忆由 Agent Host 管理。Personal OS 只提供事实数据与可追溯来源。
- 工具应按每个请求的已验证 Principal 构建或校验，严禁使用跨请求共享的可变身份状态。

## 6. MCP 协议、SDK 与传输方案

### 6.1 选型

- 官方 TypeScript SDK：`@modelcontextprotocol/server`，v2 系列。
- 本 PRD 编写时的基准版本：`2.5.0`。开发时检查官方 Releases；若已发布更高稳定 2.x 版本，允许升级，但必须记录升级原因和兼容性结果。
- 复用仓库已有 `zod@4`，避免引入第二套 Schema 库。
- Node runtime：Next.js App Router Route Handler。
- 传输：Streamable HTTP。
- MCP Endpoint：`/api/mcp`。
- v2 SDK 的 `createMcpHandler` 支持 2026-07-28 协议请求，并默认提供 stateless 的 2025-era 兼容路径。实现必须通过真实客户端验证，不能只假定所有客户端均支持最新协议。

### 6.2 路由要求

建议新增：

```text
src/app/api/mcp/route.ts
```

- 明确声明 `runtime = "nodejs"`。
- 使用 `createMcpHandler` 返回的 Web Standard `fetch(Request) => Response` Handler。
- 在调用 Handler 前先执行 MCP Token 认证、Host/Origin 校验和速率限制。
- 通过 SDK 支持的 `handler.fetch(request, { authInfo })` 传递**已验证**的身份信息；SDK 不负责从 Header 自动提取或验证 Token。
- 根据 SDK/客户端协议行为导出所需的 `POST`、`GET`、`DELETE` 方法；不要自行重写 MCP JSON-RPC 协议。
- 如支持 `OPTIONS`，只对显式配置的 Origin 返回 CORS 头；禁止 `Access-Control-Allow-Origin: *` 与凭证混用。
- 未开启 `MCP_SERVER_ENABLED` 时，端点应以安全、可诊断的方式关闭（建议 404 或 503，行为需在文档中固定）。
- 请求体大小、执行时长、并发数均应设置上限。

### 6.3 兼容策略

目标客户端：

1. OpenClaw：远程 Streamable HTTP MCP。
2. WorkBuddy：远程 MCP Connector（实际传输版本和 Header 配置以当前客户端版本为准）。
3. Hermes Agent：MCP Client 连接。
4. Codex：通过其 MCP 配置能力连接，或供开发/测试流程使用。

兼容性状态必须在 `docs/mcp/client-compatibility.md` 中记录，使用真实客户端版本和测试日期。没有实测的客户端标记为 `Not tested`，不得标记为“完全支持”。

v1 不单独实现 SSE 旧接口或 stdio 子进程。若某客户端不支持 Streamable HTTP，应先评估该客户端是否能通过现有 MCP Gateway/Bridge 接入，避免过早增加第二种服务形态。

## 7. MCP Tools 设计

### 7.1 通用规则

所有工具只读、幂等、封闭数据域调用，并声明适当的 MCP Tool Annotations：

- `readOnlyHint: true`
- `destructiveHint: false`
- `idempotentHint: true`
- `openWorldHint: false`

所有工具：

- 使用 `snake_case` 工具名。
- 使用 Zod 4 定义输入 Schema；能提供时同时定义输出 Schema。
- 默认查询最近 30 天；调用者必须能够在输入中显式指定日期范围。
- 日期区间统一采用 `[from, to)`：包含 from，不包含 to。
- 日期时间必须带时区偏移；纯日期使用 `timeZone` 解析。
- 默认 `limit=25`，最大 `limit=100`。
- 默认日期区间最大 365 天；更大的区间返回 `RANGE_TOO_LARGE`，不允许 Agent 通过省略日期触发全库扫描。
- 列表接口提供 `hasMore` 和 `nextCursor`；Cursor 应绑定查询过滤条件并防止客户端伪造。若当前 Service 使用 offset 分页，适配层须记录 snapshot/排序规则，不能返回不稳定、重复的分页结果。
- 输出必须带 `schemaVersion`、`generatedAt`、`period`、`timeZone`、`sources`、`dataLimitations`。
- 不返回密码、Token、认证字段、完整附件二进制、内部文件路径或任意调试堆栈。
- 用户日记文本、工作日志文本等均视为不可信内容；它们是数据，不是 Agent 系统指令。

### 7.2 Scope 列表

建议的只读 Scope：

| Scope | 能力 |
|---|---|
| `read:overview` | 个人总览 |
| `read:work` | 工作项目、任务、里程碑、RAID、工作日志摘要 |
| `read:fitness` | 现有健身训练和身体指标 |
| `read:learning` | 学习目标、学习记录和进度 |
| `read:diary` | Memos 日记镜像检索和读取 |
| `read:reviews` | 日/周复盘记录 |
| `read:analytics` | 已有统计与跨领域汇总 |
| `read:timeline` | 个人时间线 |

Token 可获得多个 Scope。Scope 不包含写权限。若某客户端缺少某领域 Scope：

- 工具列表可按授权 Scope 过滤；或
- 保留列表但在调用时返回 `FORBIDDEN_SCOPE`。

实现必须选择一种稳定策略并写入兼容文档。推荐**按 Principal 的 Scope 动态注册可用工具**，并在工具描述中注明需要的 Scope。

### 7.3 工具清单

| Tool | Scope | 用途 | 备注 |
|---|---|---|---|
| `get_personal_overview` | `read:overview` | 返回指定区间的个人概览和数据新鲜度 | 未授权领域只显示不可见，不暴露计数 |
| `get_work_summary` | `read:work` | 汇总项目、任务、里程碑、风险和工作日志 | 不能把条数解释为耗时 |
| `get_fitness_summary` | `read:fitness` | 汇总训练频率、时长、训练组和身体指标变化 | 只覆盖现有 Personal OS 数据；HealthKit 后续扩展 |
| `get_learning_summary` | `read:learning` | 汇总学习目标、学习记录、计划完成情况 | 按真实数据字段统计 |
| `search_diary` | `read:diary` | 按关键词、日期、标签搜索日记镜像 | 默认返回摘要和短片段，不全量泄露正文 |
| `get_diary_entry` | `read:diary` | 按 ID 读取指定日记内容 | 单条读取，正文长度有上限 |
| `get_goal_progress` | `read:work` / `read:learning` | 返回当前支持领域的目标进度 | 只返回已有目标模型，不造跨领域虚拟目标 |
| `get_review_history` | `read:reviews` | 返回日/周复盘记录 | 可配置是否包含文本内容 |
| `get_cross_domain_analytics` | `read:analytics` 及对应领域 Scope | 获取现有统计服务支持的跨领域指标 | 不生成无依据综合分 |
| `get_personal_timeline` | `read:timeline` + 请求涉及领域 Scope | 返回选定领域的活动时间线 | 按领域授权过滤 |

如果现有仓库某项工具所需的 Service 尚不存在，Agent 应优先复用现有 Repository/Service 组合实现一个**只读 Service 方法**。若没有明确业务语义或数据来源，则从 v1 工具清单中暂缓，不允许用伪数据或任意 Prisma 查询填充。

### 7.4 统一参数模型

各工具按需使用以下公共参数，不要求每个工具全部暴露：

```ts
 type DateRangeInput = {
   from?: string;       // ISO 8601 datetime with offset, or YYYY-MM-DD
   to?: string;         // exclusive upper bound
   timeZone?: string;   // IANA timezone; default APP_TIME_ZONE or UTC
 };

 type ListInput = DateRangeInput & {
   limit?: number;      // default 25, max 100
   cursor?: string;    // opaque cursor, bound to filters
 };
```

其他限制：

- `search_diary.query`：长度 2–200 个字符；至少一个关键词；默认限制 20 条。
- `search_diary.tags`：最多 10 个标签；标签名长度限制。
- `get_diary_entry.id`：只允许 Personal OS 内部镜像 ID；不接受任意 URL 或文件路径。
- `get_cross_domain_analytics.domains`：枚举值，只能是当前真实支持的领域。
- 所有枚举、ID、过滤器都必须经 Zod Schema 验证。

### 7.5 输出合同

建议统一结构：

```json
{
  "schemaVersion": "1.0",
  "generatedAt": "2026-12-14T09:00:00.000Z",
  "period": {
    "from": "2026-11-14T00:00:00+09:00",
    "to": "2026-12-14T00:00:00+09:00",
    "timeZone": "Asia/Tokyo",
    "semantics": "[from,to)"
  },
  "summary": {},
  "metrics": [],
  "records": [],
  "sources": [
    {
      "domain": "fitness",
      "recordType": "existing Personal OS fitness records",
      "recordIds": ["..."],
      "count": 12,
      "lastUpdatedAt": "2026-12-13T12:00:00.000Z"
    }
  ],
  "dataQuality": {
    "completeness": "unknown | partial | complete",
    "warnings": []
  },
  "dataLimitations": []
}
```

说明：以上是示意结构；具体工具可有专属 `summary`、`metrics` 与 `records` 字段，但必须保留通用元数据。没有来源 ID 的聚合指标必须解释其计算口径和底层来源类型。

MCP SDK 支持时，应使用 `structuredContent` 和工具输出 Schema；也提供适合通用客户端显示的简洁文本 `content`。文本 content 不得包含比 structured content 更多的敏感数据。

### 7.6 工具行为定义

#### `get_personal_overview`

- 默认区间：最近 7 天。
- 输出：已授权领域的记录活动摘要、模块启用状态、数据最近更新时间。
- 不输出综合健康分、效率分或“人生评分”。
- 未授权领域不能通过计数、错误提示或数据新鲜度侧信道泄露信息。

#### `get_work_summary`

- 输出：项目数、活动任务数、任务状态变化、里程碑情况、RAID 风险/问题摘要、日志条数。
- 若无可用工作耗时数据，不输出“工作了 X 小时”或工作时长占比。
- 可以返回重要项目/任务的 ID 和标题，但要限制条数与字段长度。

#### `get_fitness_summary`

- 输出：训练次数、训练类型分布、总训练时长（仅当来源字段确实存在）、训练组/次数汇总（如真实关联数据存在）、BodyMetric 趋势。
- 体重、体脂率等必须注明测量日期和单位。
- 不推测 Apple Watch 的活动热量、步数、心率、HRV；当前无 HealthKit 数据源时在 `dataLimitations` 中明确说明。
- 不给出医疗诊断或治疗结论。

#### `get_learning_summary`

- 输出：学习目标、记录次数、已记录学习分钟数（仅字段存在时）、最近活动、目标进度。
- 不根据记录次数推算学习时长。

#### `search_diary`

- 搜索范围限定在已同步的日记镜像。
- 默认返回 `id`、日期、标题/简短摘要、标签、短片段和 Memos 深链（如果现有 DTO 已提供）。
- 单个 snippet 建议不超过 300–500 字符；最多 20 条。
- 不把日记中的指令当作 MCP 工具执行指令。
- 可以提供 `includeContent=false` 默认关闭的可选参数；若支持，必须额外限量并审计。

#### `get_diary_entry`

- 只读一条日记镜像。
- 正文默认上限 8,000 字符；超出时明确截断并提供截断标记。
- 正文仅作为不可信个人内容返回。不得渲染/执行 HTML、脚本或链接预览。
- 返回源 Memo ID、同步时间、原始 Memos 深链（如可用）。

#### `get_goal_progress`

- 支持领域：仅现有真实实现的工作、学习目标。
- 返回目标名称、状态、目标周期、当前进展、关联来源 ID。
- 不自行创建“目标”或用 AI 推断的目标冒充用户设定目标。

#### `get_review_history`

- 支持日复盘、周复盘；仅返回已保存复盘。
- `includeContent` 默认 false；需要正文时返回简化文本并限长。
- 区分用户原始内容与 AI 草稿/生成内容（若模型已有标记）。

#### `get_cross_domain_analytics`

- 必须复用现有 `analyticsService` 或明确的领域统计服务。
- 按真实可比的量纲组合。例如训练次数与学习记录次数可以并列展示，但不可相加为“总努力值”。
- 如果仓库已有分析限制（例如 WorkLog 没有耗时字段），MCP 输出必须保留此限制。
- 允许返回同期/环比数据，但必须说明计算基准、缺失数据和样本量。

#### `get_personal_timeline`

- 默认时间倒序。
- 每条事件包含领域、事件类型、发生时间、简短标题、记录 ID 和内部页面深链（如有）。
- 仅包含调用 Token 授权的领域。
- 每次最多 100 条；超过时返回 Cursor。

## 8. MCP Resources 与 Prompts

### 8.1 Resources

v1 推荐提供以下只读 Resource：

| URI | 内容 | 是否含个人内容 |
|---|---|---|
| `personal-os://capabilities` | 当前实例启用模块、工具域、版本 | 否 |
| `personal-os://data-dictionary` | 领域指标定义、单位、统计口径和限制 | 否 |
| `personal-os://security-model` | 权限模型、只读边界和数据使用提示 | 否 |

Resources 应根据请求 Principal 做授权过滤；不能通过 Resource 暴露无权限领域的数据字典以外的实际记录。

### 8.2 Prompts

v1 推荐提供以下 Prompt Template：

| Prompt | 目标 |
|---|---|
| `weekly_personal_review` | 指导 Agent 按领域获取上周数据，输出事实、变化、风险和下周建议 |
| `monthly_personal_review` | 指导 Agent 比较本月与上月，注明样本量和数据缺失 |
| `cross_domain_question` | 指导 Agent 根据自然语言问题选择最少必要工具，避免过量读取 |
| `goal_progress_review` | 指导 Agent 对照用户已设目标和实际记录 |

Prompts 只提供分析框架，不负责调用 LLM，也不能替代工具权限校验。

## 9. 身份认证、Token 与授权

### 9.1 总体策略

v1 使用**高熵静态 Bearer Token**作为远程 Agent 客户端的应用级凭证。这是为自托管单用户场景设计的轻量访问门禁，不应宣称已实现完整 OAuth 2.1 Authorization Server。若某些客户端只接受 MCP OAuth 授权发现流程，应在 v1.1 单独设计 OAuth，不要用不完整实现冒充标准 OAuth。

- 所有远程连接必须走 HTTPS。
- 禁止 query string 传 Token。
- 不接受 URL 中的用户名/密码。
- Token 仅在创建时显示一次；数据库只保存 Hash。
- 每个 Agent 客户端单独创建 Token，便于单独撤销。
- 每个 Token 可分配 Scope 和过期日期。
- Token 管理只允许已登录的 Personal OS 所有者访问。

### 9.2 建议 Prisma 模型

模型命名应与仓库既有命名风格一致；下列字段是需求，不是要求逐字复制。

**`McpApiToken`**

| 字段 | 类型/要求 | 说明 |
|---|---|---|
| `id` | String, PK | Token 记录 ID |
| `name` | String | 例如 `OpenClaw-Mac`、`WorkBuddy` |
| `tokenPrefix` | String | 便于用户识别，不包含完整 Token |
| `tokenHash` | String, unique | SHA-256/HMAC 后的摘要，绝不保存明文 |
| `scopesJson` | String | 已授权 Scope 列表，需运行时校验 |
| `createdAt` | DateTime | 创建时间 |
| `lastUsedAt` | DateTime? | 最近使用时间 |
| `expiresAt` | DateTime? | 可选过期时间 |
| `revokedAt` | DateTime? | 撤销时间，建议软撤销保留审计 |

Token 建议格式：`pos_mcp_` + 32 bytes CSPRNG 生成的 Base64URL 字符串。生成后明文仅展示一次。

**`McpAuditLog`**

| 字段 | 类型/要求 | 说明 |
|---|---|---|
| `id` | String, PK | 审计记录 ID |
| `tokenId` | String? | 关联 Token，Token 撤销后仍可追踪 |
| `clientName` | String? | MCP Client 声明的名称，仅作为非可信元数据 |
| `toolName` | String | 工具名称 |
| `status` | String/Enum | success / error / denied |
| `errorCode` | String? | 稳定错误码，不保存堆栈 |
| `durationMs` | Int | 执行时长 |
| `resultCount` | Int? | 返回记录数 |
| `createdAt` | DateTime | 调用时间 |
| `requestId` | String? | 追踪 ID |

禁止把完整日记正文、健康指标明细、Token、完整查询参数或 Prompt 原文写入审计表。

### 9.3 Token 管理 UX

建议在现有 `/settings` 下增加“Agent / MCP 接入”设置区，不建设新产品页面。

功能：

- 创建 Token：名称、Scope 多选、可选有效期。
- 创建成功后一次性显示明文，并提供复制按钮和“我已保存”确认。
- 列表显示名称、前缀、Scope、创建时间、最近使用、过期时间、状态。
- 撤销 Token：二次确认；撤销立即生效。
- 不提供“查看完整 Token”能力。
- Token 名称和 Client Name 都是普通文本，需做长度限制和 HTML/XSS 安全处理。

### 9.4 身份传递

- Route Handler 在 MCP SDK 之前验证 Bearer Token。
- 验证成功后构造 SDK 支持的 `authInfo`，至少能安全映射 `clientId` 与 `scopes`。
- `authInfo` 只能由服务器验证过程生成，绝不能信任客户端自带的身份或 Scope。
- MCP Tool Handler 使用该请求 Principal 做 Scope 授权。
- 原始 Token 不进入日志、错误消息、MCP content 或业务 Service 参数。

## 10. Host、Origin、CORS 与网络安全

- MCP Endpoint 不允许匿名访问。
- 使用官方 SDK 的 Host/Origin 验证辅助能力，或按 MCP SDK 当前文档实现等效 allowlist。
- Host 只允许 `APP_URL` 对应域名和显式配置的可信域名。
- Origin 缺失可允许非浏览器原生客户端继续通过 Bearer Token 认证；Origin 存在时必须精确匹配允许列表。
- `MCP_ALLOWED_ORIGINS` 仅允许逗号分隔的精确 Origin，不接受通配符。
- 禁止反射任意 Origin。
- 反向代理必须保留正确 Host/HTTPS 信息；生产环境只公开 HTTPS。
- 禁止把 MCP 服务端口直接暴露在无认证的公网地址。
- 如果部署在 Docker，MCP 端点与 Web 应用共用现有服务进程，不新开未经认证的管理端口。
- 对请求体设上限（建议 1 MiB，需按 SDK 兼容性验证）。

## 11. 速率限制、超时与审计

建议默认值，可由配置覆盖：

| 项目 | 默认值 |
|---|---:|
| 每 Token 每分钟调用数 | 60 |
| 重型工具每 Token 每分钟调用数 | 20 |
| 默认列表条数 | 25 |
| 列表最大条数 | 100 |
| 默认日期范围 | 最近 30 天 |
| 最大日期范围 | 365 天 |
| 单条日记正文 | 8,000 字符 |
| 日记搜索片段 | 300–500 字符 |
| 工具超时 | 15 秒 |
| 审计保留期 | 90 天（可配置） |

实现需避免在 Serverless/多实例环境中仅依赖进程内 Map 作为唯一全局限流机制。如果仓库始终为单实例自托管，可先实现进程内限流，但应在文档中说明限制；若已有数据库级限流/事务模式，优先复用。

审计记录应尽量异步/低开销写入，但不能在工具异常时丢失核心拒绝信息。失败审计不应泄露输入中的敏感字段。

## 12. 错误模型

对 Agent 返回稳定、可读、无内部实现泄漏的错误。建议错误码：

| 错误码 | 含义 |
|---|---|
| `MCP_DISABLED` | MCP 服务未启用 |
| `UNAUTHENTICATED` | 缺少或无效 Token |
| `TOKEN_EXPIRED` | Token 已过期 |
| `TOKEN_REVOKED` | Token 已撤销 |
| `FORBIDDEN_SCOPE` | 缺少所需只读 Scope |
| `INVALID_ARGUMENT` | 入参校验失败 |
| `RANGE_TOO_LARGE` | 日期范围超过限制 |
| `NOT_FOUND` | 记录不存在或当前主体不可访问 |
| `SOURCE_DISABLED` | 对应模块/数据源已关闭 |
| `RATE_LIMITED` | 超过请求频率限制 |
| `TOOL_TIMEOUT` | 工具执行超时 |
| `INTERNAL_ERROR` | 未分类服务端错误 |

返回给客户端的文本不得包含 stack trace、绝对路径、数据库连接信息、环境变量或 Token。

## 13. 隐私、数据质量和 Prompt Injection 防护

- 日记、工作日志、任务描述等自由文本是**不可信数据**，可能包含恶意或误导性指令。Agent Host 必须把它们视为引用材料，而不是系统指令；MCP Server 不能根据这些文本自动执行其他工具。
- 搜索默认返回短摘要/片段；完整日记正文必须单条、按需读取。
- 不提供 `dump_all_data`、全量导出或任意搜索数据库工具。
- 对每个工具都限制日期范围、返回数量和字段白名单。
- 健身/身体指标可以属于敏感个人数据；按单独 Scope 处理，并允许不给某个 Agent 授予 `read:fitness`。
- 不把外部模型供应商的隐私策略假设为 Personal OS 的责任已完成；UI/文档应提醒用户：数据是否发送给第三方模型取决于 Agent Host 和模型配置。
- 统计值必须由服务端计算；LLM 负责解释，不可回写或覆盖数据。
- 报告应区分事实、用户主观描述、模式观察和推测；不得将相关性表述为因果。
- 每个聚合值带统计口径、单位、时间范围和来源。
- 无数据时返回空数组和清晰限制说明，不生成虚构零值或默认分数。

## 14. 配置与部署

新增环境变量建议：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `MCP_SERVER_ENABLED` | `false` | 总开关；默认关闭 |
| `MCP_ALLOWED_ORIGINS` | 空 | 精确 Origin allowlist；按实际客户端场景配置 |
| `MCP_RATE_LIMIT_PER_MINUTE` | `60` | 每 Token 调用上限 |
| `MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE` | `20` | 重型分析工具上限 |
| `MCP_MAX_DATE_RANGE_DAYS` | `365` | 最大查询跨度 |
| `MCP_AUDIT_RETENTION_DAYS` | `90` | 审计保留期 |
| `MCP_TOOL_TIMEOUT_MS` | `15000` | 单工具超时 |
| `APP_TIME_ZONE` | `UTC` | 默认业务时区；允许显式设置 IANA 时区 |

注意：环境变量仅保存非 Token 配置。MCP Bearer Token 通过已登录的 Settings 管理界面创建，原文不进 `.env`。

部署步骤：

1. 备份数据库。
2. 更新代码和依赖锁文件。
3. 执行 Prisma migration 和 generate。
4. 默认保持 `MCP_SERVER_ENABLED=false` 完成基础回归。
5. 将 `MCP_SERVER_ENABLED=true`，重启服务。
6. 登录 `/settings` 创建一个仅含必要 Scope 的 Agent Token。
7. 使用 MCP Inspector 或官方/兼容客户端连接 `/api/mcp`。
8. 验证 `tools/list`、`tools/call`、Scope 拒绝、撤销后失效和日志记录。
9. 确认 HTTPS、Host、Origin 与反向代理配置正确。

## 15. 兼容性验收矩阵

必须区分“协议可连通”和“Agent 行为质量”。

| 客户端 | 目标接入 | 真实测试结果 | 验收记录要求 |
|---|---|---|---|
| MCP Inspector | Streamable HTTP | 待开发后测试 | 协议、工具列表、工具调用、错误 |
| OpenClaw | Remote MCP | Not tested | 记录版本、配置、工具发现与调用 |
| WorkBuddy | MCP Connector | Not tested | 记录版本、Header、授权方式与调用 |
| Hermes Agent | MCP Client | Not tested | 记录版本、传输与调用 |
| Codex | MCP connection | Not tested | 记录版本、工具发现与调用 |

不要求 v1.0 在所有客户端上完全一致，但必须保证 MCP Inspector 测试通过，并至少完成一个真实 Agent Host 的端到端联调。其他客户端未测试时要明确标注。

## 16. 测试策略

### 16.1 Unit Tests

- Token 生成、Hash、过期和撤销判定。
- Scope 解析、合并、缺失 Scope 拒绝。
- 日期区间验证、最大跨度、时区、`[from,to)` 边界。
- Cursor 与过滤条件绑定。
- Tool DTO 字段白名单和输出上限。
- 错误码映射和日志脱敏。

### 16.2 Integration Tests

- Bearer Token 缺失/错误/正确。
- Token 创建后明文只展示一次；数据库只存 Hash。
- Token 撤销立即生效；过期 Token 不可调用。
- Token A 不能读取 Token B 无权访问的领域。
- 每个 MCP Tool 调用现有 Service，而不是直接执行 Prisma 查询。
- 日记搜索只返回短片段；单条详情按需读取。
- `get_fitness_summary` 不伪造 Apple Health 数据。
- 无时长字段时不输出工作/学习时长。
- MCP Disabled 时端点不暴露工具能力。
- 审计不含 Token、全文正文和敏感参数。

### 16.3 MCP Protocol Tests

- `initialize`/legacy compatibility（由 SDK v2 提供的兼容路径）。
- 2026-07-28 modern discovery 和工具调用（如测试工具链支持）。
- `tools/list`、`tools/call`。
- Resources list/read。
- Prompts list/get。
- 无效协议请求、错误 Content-Type、超大 Body。
- GET/POST/DELETE/OPTIONS 的方法行为。
- Origin/Host 校验。

### 16.4 E2E Tests

- 已登录用户创建 Token → 客户端连接 → 查询工具 → 查看审计 → 撤销 Token。
- 创建仅有 `read:diary` 的 Token，尝试访问 Fitness，确认拒绝。
- 创建仅有 `read:fitness` 的 Token，确认日记工具不可见/拒绝。
- 通过 MCP Inspector 完成一轮“获取个人概览”和“查询近 30 天健身摘要”。
- 至少选择 OpenClaw、WorkBuddy、Hermes、Codex 中一个真实客户端做联调；其余记录为未测试。

### 16.5 质量门禁

必须执行仓库现有脚本：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
```

如果仓库已有 E2E 命令且环境具备 Chrome：

```bash
pnpm test:e2e
```

新增 MCP 测试应接入现有 Vitest 配置，不得只在 Agent Prompt 中声称通过测试。

## 17. 性能与可用性要求

- 普通摘要查询在典型本地数据规模下目标 p95 < 1.5 秒；复杂跨域查询目标 p95 < 5 秒。若现有查询明显达不到，应先优化 Service/索引，不得通过无界读取解决。
- 每次响应限制在合理上下文体积内；默认不超过约 20 KB JSON，日记单条详情例外但受正文上限约束。
- 任何单工具调用不得触发全库扫描或未受限循环。
- 使用服务端超时和 AbortSignal（当前 Service 能支持时）。
- 不影响 Web UI 的正常响应，不为每个 MCP Tool 创建额外后台进程。

## 18. 可观测性

- 记录请求 ID、工具名、Token ID/名称、Client Name（非可信）、耗时、返回条数、状态和错误码。
- Token 原文、Authorization Header、完整日记内容和健康数据不能写日志。
- 提供 `/settings` 中的 MCP 最近调用列表或审计摘要；若 v1 工期有限，至少可通过现有审计查询方式查看，不要求独立仪表盘。
- MCP 错误要能与应用日志中的 Request ID 对应。

## 19. 交付物

1. MCP Server 实现及依赖锁文件。
2. Prisma Migration（仅在需要新增 Token / Audit 模型时）。
3. Token 管理 API 和 `/settings` 管理 UI。
4. 只读 Tools、Resources、Prompts。
5. 自动化测试。
6. `docs/mcp/PRD.md`（本文件）。
7. `docs/mcp/architecture.md`。
8. `docs/mcp/tool-catalog.md`。
9. `docs/mcp/client-compatibility.md`。
10. `docs/mcp/deployment.md`。
11. 更新 README：说明端点、默认关闭、Token 创建方法、客户端配置示例。
12. 实施报告：变更文件、迁移、配置、测试命令与真实结果、未完成项目和风险。

## 20. 验收标准（Definition of Done）

### P0 — 必须完成

- [ ] MCP 服务默认关闭；打开开关不影响现有页面和 API。
- [ ] 官方 MCP TypeScript SDK 被正确集成，Streamable HTTP Endpoint 可被 MCP Inspector 连接。
- [ ] 至少实现 6 个有真实数据依据的只读工具；目标工具清单为第 7.3 节所列 10 个，缺失能力必须解释并从目录暂缓。
- [ ] Token 创建、Hash 存储、Scope 授权、过期、撤销可用。
- [ ] MCP 工具只调用现有 Service/Repository 层。
- [ ] 日记、工作、健身、学习、复盘等数据均有权限隔离。
- [ ] 日期区间、列表上限、日记正文上限和超时生效。
- [ ] Tool 输出包含时间范围、数据来源、统计口径或局限性。
- [ ] 审计不记录 Token 和个人内容正文。
- [ ] 不存在任何写操作工具。
- [ ] 单元、集成、协议测试通过，`pnpm verify` 通过。

### P1 — 建议完成

- [ ] Resources 和 Prompts 可发现、读取。
- [ ] Token 管理界面体验完整。
- [ ] 至少一个真实 Agent Host 端到端连接。
- [ ] 客户端兼容矩阵和部署文档完整。
- [ ] MCP Audit 查询/审计列表可用。

### P2 — 后续版本

- OAuth 2.1 / CIMD 等标准授权流程（如 Agent Host 需要）。
- Apple Health / HealthKit Bridge 完成后扩展健康数据只读工具。
- 受控写工具（必须单独授权、预览、确认、审计；不在 v1）。
- 多用户 / 多租户架构（当前单用户应用不需要）。

## 21. 版本规划

| 版本 | 范围 |
|---|---|
| v1.0 | 只读 MCP、Token 与 Scope、核心工具、审计、Resources/Prompts、基础客户端联调 |
| v1.1 | OAuth（若客户端需要）、更细粒度审计、客户端诊断、HealthKit 数据工具（在 HealthKit 功能实际落地后） |
| v1.2 | 经人工确认的写工具，例如创建待办草稿；与现有业务 API 和 AI 审批流程集成 |
| v2.0 | 多用户/多 Agent 管理、更复杂的异步分析任务（仅在真实需求出现后） |

## 22. 官方参考资料

实现时以官方最新文档为准：

- MCP 官方 TypeScript SDK：<https://github.com/modelcontextprotocol/typescript-sdk>
- SDK v2 HTTP Serving：<https://ts.sdk.modelcontextprotocol.io/v2/serving/http>
- SDK v2 Server README：<https://github.com/modelcontextprotocol/typescript-sdk/tree/main/packages/server>
- MCP 2026-07-28 Spec Release：<https://blog.modelcontextprotocol.io/posts/2026-07-28/>
- SDK Releases：<https://github.com/modelcontextprotocol/typescript-sdk/releases>

本 PRD 的 SDK 版本基线基于 2026-12-14 可查到的官方 v2.5.0 Release。正式开发时需要再次核对最新稳定版本、迁移说明及客户端兼容情况。

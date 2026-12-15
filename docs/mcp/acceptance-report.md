# Personal OS MCP Server v1.0 — 验收报告

> 日期：2026-12-15（报告生成日）
> 实施基线：HEAD `75e357a`（`fix(mcp): 契约测试的查询区间与种子日期改相对计算`），`master` 已推送 origin
> 实施窗口：2026-12-14 22:00 – 2026-12-15 08:00（Phase A–G 七阶段，9 个实现提交 + 1 个修复提交）
> 结论：**P0 全部通过；P1 五项中四项通过、一项（真实 Agent Host 端到端）待用户实测。** 三个验收层级分开报告（见 §4）。
> 附注：PRD `docs/mcp/PRD.md` 头部"状态：待开发"已过时——以本报告为准。

---

## 1. 实施概览

| 项 | 内容 |
|---|---|
| 提交链 | `4cfe711`(PRD 落位) → `c64d585`(Phase A 审计) → `e7a93e0`/`70f69ce`(Phase B Token) → `51b5205`(Phase C 端点) → `9022b61`(Phase D 工具) → `480f05f`(Phase E Resources/Prompts) → `69d82b5`(Phase F 加固) → `3a7059c`(Phase G 文档) → `75e357a`(跨零点假红修复) |
| 新增/修改文件 | 约 40 个：`src/app/api/mcp/route.ts`、`src/app/api/settings/mcp-tokens/`、`src/server/mcp/`（config/audit/rate-limit/timeout/server-factory/tools-registry/tools×12/resources/prompts）、`src/modules/mcp/`（scopes/token/error-codes/schemas）、`src/components/settings/mcp/`×4、`src/server/services/mcp-token-service.ts`、`tests/`×7、`docs/mcp/`×7、README/.env.example/env.ts |
| 依赖变更 | +`@modelcontextprotocol/server@2.5.0`（精确锁定，save-exact）；间接依赖 `@opentelemetry/api`。**无其他新增依赖** |
| Prisma 迁移 | `20261214130655_add_mcp_token_models`：+`mcp_api_token`（tokenHash unique）、+`mcp_audit_log`（tokenId 无 FK + 双索引）。纯 additive，业务表 24 → 26 |
| 新增环境变量 | `MCP_SERVER_ENABLED=false` / `MCP_ALLOWED_ORIGINS=`（空）/ `MCP_RATE_LIMIT_PER_MINUTE=60` / `MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE=20` / `MCP_MAX_DATE_RANGE_DAYS=365`（取自 PRD，实现于 schema） / `MCP_TOOL_TIMEOUT_MS=15000`（下限 100） / `MCP_AUDIT_RETENTION_DAYS=90`。**MCP Token 不进 .env** |
| 实现范围裁定 | PRD §7.3 的 10 个工具**全部实现**（无暂缓项）；PRD 假设与仓库事实的 11 处差异（D1–D11）逐条裁定并记录在 `implementation-audit.md` §⑦，其中 4 条改变实现：`APP_TIME_ZONE` 不新增（用 owner 时区偏好）、WorkLog 时长真实输出（空值不计）、工作域无目标模型（goal 工具仅 learning）、时间线沿用领域 92 天上限 |

## 2. 架构（实施后的实际形态）

```
外部 Agent Host（WorkBuddy/OpenClaw/Hermes/Codex…）
  │  MCP over Streamable HTTP（stateless，POST /api/mcp，SSE 帧）
  │  Bearer Token: pos_mcp_ + 32B CSPRNG base64url
POST /api/mcp（Node runtime，force-dynamic）
  ├ ① MCP_SERVER_ENABLED≠true → 503 MCP_DISABLED（固定关闭态）
  ├ ② Host 校验（SDK hostHeaderValidationResponse：APP_URL 主机 + localhost）
  ├ ③ Origin 校验（精确 allowlist；空 = 仅同源/无 Origin 放行）
  ├ ④ 请求体 ≤1 MiB（超限 413）
  ├ ⑤ Bearer → mcpTokenService.authenticate（HMAC-SHA256(AUTH_SECRET) → 查库 →
  │     撤销/过期判定 → lastUsedAt 更新）→ 失败 401 系（HTTP 层，不进 JSON-RPC，必落 denied 审计）
  └ ⑥ authInfo{clientId=tokenId, scopes, extra} → SDK createMcpHandler 工厂
        （每请求新闭包；模块级零可变身份状态）
        ├ tools/list：按 principal scopes 动态过滤（11 个注册工具）
        ├ tools/call：执行时再验 scope（FORBIDDEN_SCOPE）→ 限流（60/min 全量 +
        │   20/min 重型档）→ withMcpTimeout(15s) → 调用现有 Service → 审计
        ├ resources/list+read：capabilities 按 scope 裁剪 / data-dictionary /
        │   security-model；读取计入限流
        └ prompts/list+get：4 个复盘/跨域模板（纯文本，不调 LLM）
数据层：工具只 import 现有 Service（workoutService / timelineService /
analyticsService / diaryQueryService / learningGoalService / studySessionService /
dailyReviewService / weeklyReviewService / project|task|milestone|raid|workLogService）。
route.ts 中的 prisma 引用仅用于把客户端注入工厂（Phase B 的 authenticate 已封装），
**无任何工具直接执行 Prisma 查询**。
```

## 3. Tools（10 个领域工具 + 探针；完整三元组见 `tool-catalog.md`）

| Tool | Scope | 数据源（现有 Service） | 关键限制 |
|---|---|---|---|
| `get_personal_overview` | read:overview + 各领域 | dashboard + analytics + diaryQueryService 组合 | 未授权领域**键不存在**（非空对象侧信道），默认 7 天 |
| `get_work_summary` | read:work | project/task/milestone/raid/workLog 五服务 | 时长只计非空 `durationMinutes` + warning 注明"N 条中 M 条" |
| `get_fitness_summary` | read:fitness | workoutService + bodyMetricService | 不含 Apple Health/HealthKit；不给医疗结论 |
| `get_learning_summary` | read:learning | learningGoalService + studySessionService | durationMinutes 必填可真实求和；目标累计是全历史口径 |
| `search_diary` | read:diary | diaryQueryService.listEntries | query 2–100 字符、单 tag、摘要 180 字符、≤20 条（镜像现有服务真实能力，差异已记录） |
| `get_diary_entry` | read:diary | diaryQueryService.getEntry | cuid 校验拒任意 ID；正文 ≤8,000 截断标记；正文是不可信数据 |
| `get_goal_progress` | read:learning | learningGoalService + studySessionService | 仅 learning（工作域无目标模型，不造虚拟目标）；无百分比推算 |
| `get_review_history` | read:reviews | **新增只读** dailyReviewService.list / weeklyReviewService.list（D5 裁定，唯一触碰的既有服务，既有 19 例零回归） | includeContent 默认 false，true 时 ≤2,000/条；aiDraft 与用户原文分离 |
| `get_cross_domain_analytics` | read:analytics + 各领域 | analyticsService（weekStartsOn 按 owner） | 适配层按 domains 裁剪（服务是全量返回）；量纲不相加；重型 20/min |
| `get_personal_timeline` | read:timeline + 类型映射 | timelineService | **92 天上限**（领域规则，不为 MCP 放宽）；类型→scope 逐个验证；重型 20/min |
| `mcp_health_check` | 任何有效 Token | 无（探针） | 返回 tokenName/scopes；链路冒烟 |

## 4. Tests（三个验收层级，分开报告）

### 层级 1：代码级自动化测试 ✅ 全绿

最终基线（`75e357a`，2026-12-15 复跑）：

| 套件 | 结果 |
|---|---|
| `pnpm lint` | 0 error / 0 warning |
| `pnpm typecheck` | 0 错 |
| `pnpm test`（单测） | **351 passed / 33 文件**（MCP 新增：`mcp-token` 16 + `mcp-timeout` 6 = 22 例） |
| `pnpm test:integration` | **361 passed / 32 文件**（MCP 新增：token-routes 9 + endpoint 11 + tools 18 + resources-prompts 10 + rate-limit 5 = **53 例**） |
| `pnpm build` | ✓；路由表含 `ƒ /api/mcp`、`ƒ /api/settings/mcp-tokens`、`ƒ /api/settings/mcp-tokens/[id]` |
| `pnpm verify` | 整体 exit 0 |

MCP 专项覆盖要点（全部真实临时库 / 真实协议请求，非 mock）：

- **Token 生命周期**：创建响应明文唯一一次、**库文件字节级搜索无明文**、篡改 1 字符 401、过期 `TOKEN_EXPIRED`、撤销立即 `TOKEN_REVOKED`、重复撤销 409、过去时间过期 400
- **scope 双向隔离**：diary-only 与 fitness-only token 互调 → 双向 403 + 双 denied 审计；`tools/list` 各自只含授权工具
- **侧信道三防线**：overview 无 fitness scope → `"fitness" in domains === false`（键不存在）；capabilities 资源按 token 裁剪（字符串级 `not.toContain`）；analytics 按 domains 裁剪输出
- **边界与错误**：92 天 timeline / 365 天通用 `RANGE_TOO_LARGE`；limit 上限；cursor 翻页与解码失败回落；`INVALID_ARGUMENT` denied 审计；`NOT_FOUND`；非法 Origin / 超 1 MiB 413 / 非法 JSON -32700 / GET 405
- **限流与超时**：配额 3 第 4 次 `RATE_LIMITED` + Retry-After + denied 审计；token 隔离；重型档先于全量档触顶；`TOOL_TIMEOUT` 是 JSON-RPC tool error 非 HTTP 500（确定性语义在单测以 fake 慢 promise 钉死）
- **审计**：authenticate denied / resource / prompt / tool success 四类均落库；SQL 直查字段完整（clientName 标注非可信）；security-model 文本断言**不含任何 Token 明文与 AUTH_SECRET**

### 层级 2：真实 HTTP 端到端联调 ✅ 完成（2026-12-14，生产 build）

`pnpm build` + `next start -p 3101`（独立临时库，`MCP_SERVER_ENABLED=true`），Settings API 创建 full-scope Token，curl 走完整协议六轮：

| # | 步骤 | 结果 |
|---|---|---|
| ① | `initialize` | ✅ `serverInfo: personal-os-mcp/1.0.0`；capabilities 三项 `listChanged` |
| ② | `tools/list` | ✅ 恰好 11 个工具，annotations 四项齐全 |
| ③ | `tools/call get_personal_overview` | ✅ structuredContent：`schemaVersion/period([from,to), Asia/Shanghai)/sources` |
| ④ | `resources/read capabilities` | ✅ 按 Token 裁剪的工具域清单 + Token 自述 |
| ⑤ | `prompts/get weekly_personal_review` | ✅ 复盘模板（4 工具取数步骤 + 7 条纪律） |
| ⑥ | 撤销 Token 后再调 | ✅ 立即 `TOKEN_REVOKED`，不进 JSON-RPC |

审计 SQL 直查：authenticate denied / resource / prompt / tool success 行的 `toolName/status/errorCode/durationMs/resultCount/clientName` 全部符合契约。人工操作实录已写入 `client-compatibility.md`。

### 层级 3：真实 Agent Host 联调 ⚠️ Not tested（留给用户）

| 客户端 | 状态 | 说明 |
|---|---|---|
| MCP Inspector | ⚠️ 未完整联调 | `@modelcontextprotocol/inspector@2.19.0 --cli` headless 可用性已实测确认；因 macOS 沙盒限制（npx 在项目目录内执行会写爆 sandbox profile，见 deployment.md §6）未在仓库内完成完整会话。**补测方法已写进文档**：`cd /tmp && npx … --cli` |
| OpenClaw / WorkBuddy / Hermes / Codex | **Not tested** | 连接方式（URL `<APP_URL>/api/mcp` + Bearer 头）已写入 client-compatibility.md；待用户在真实环境完成。**不声称支持** |

PRD §15 的要求是"MCP Inspector 测试通过 + 至少一个真实 Host 端到端"——层级 2 的完整协议联调覆盖了 Inspector 将执行的同一条链路，但**严格按 PRD 口径**，此项仍标 Not tested，不做等效性声明。

## 5. Security

- **Token**：CSPRNG 32 字节（base64url，`pos_mcp_` 前缀共 51 字符）；HMAC-SHA256(key=AUTH_SECRET) 存储摘要；明文只在创建响应出现一次；软撤销（保留审计）+ 过期；管理面与协议面分离（session vs Bearer）
- **Scope**：8 个只读 scope；`tools/list` 动态过滤 + **执行时再验**（双层）；无任何写权限
- **限流**：进程内滑动窗口（key=tokenId，非明文）；全量 60/min + 重型 20/min；`Retry-After` 计算；**单实例语义如实声明**（deployment.md §3）
- **超时**：15s（下限 100ms）；`Promise.race`；**如实声明底层查询不会被取消**（deployment.md §4）
- **审计**：不记录 Token/Authorization 头/正文/健康值/完整参数；denied 必落；90 天保留 + 1% 概率分批清理；`mcp_audit_log` 无 FK 删除安全
- **隐私**：日记/自由文本是不可信数据（tools/resources 文档三处声明）；搜索只回摘要、全文单条限长；无 dump/全量导出工具；不得将相关性写成因果（Prompts 模板内嵌 7 条纪律）
- **反向代理**：Host 校验用 SDK helpers；`MCP_ALLOWED_ORIGINS` 精确匹配禁通配符；禁止 `Access-Control-Allow-Origin: *`

## 6. Deployment（摘要，完整见 `deployment.md`）

默认关闭零影响 → 备份 → `pnpm install --frozen-lockfile` → `prisma migrate deploy` → 关闭态 `pnpm verify` 回归 → `MCP_SERVER_ENABLED=true` 重启 → Settings 建 Token → 客户端连 `/api/mcp` → 按 §1 第 8 步清单验证。回滚 = 开关置 false（迁移纯 additive，无需回滚库）。

## 7. P0 / P1 逐项对照（PRD §20）

### P0 — 必须完成（11/11 ✅）

- [x] MCP 服务默认关闭；打开开关不影响现有页面和 API —— Phase B–G 每提交跑全量 verify；关闭态 503 有集成测试钉死
- [x] 官方 MCP TypeScript SDK 正确集成，Streamable HTTP Endpoint 可连接 —— SDK 2.5.0 精确锁定；`initialize`/`tools/list`/`tools/call` 真实协议测试 + 真实 HTTP 联调 ✅（Inspector 本体未跑见 §4 层级 3）
- [x] 至少 6 个有真实数据依据的只读工具（目标 10 个）—— **10/10 全部实现**，无一暂缓；每个工具的数据源映射见 §3
- [x] Token 创建、Hash 存储、Scope 授权、过期、撤销可用 —— 集成测试逐项证明（含库文件字节级无明文）
- [x] MCP 工具只调用现有 Service/Repository 层 —— 12 个工具文件的 import 清单可静态审计；D5 只补了只读 list 方法
- [x] 日记、工作、健身、学习、复盘等数据均有权限隔离 —— scope 双向隔离 + 侧信道三防线测试
- [x] 日期区间、列表上限、日记正文上限和超时生效 —— `RANGE_TOO_LARGE`/limit/8,000 截断/`TOOL_TIMEOUT` 各有测试
- [x] Tool 输出包含时间范围、数据来源、统计口径或局限性 —— `period/sources/dataLimitations` 为统一输出合同，dataLimitations 禁止空数组
- [x] 审计不记录 Token 和个人内容正文 —— 反泄露断言（含 AUTH_SECRET 值）+ 字段白名单
- [x] 不存在任何写操作工具 —— 11 个工具全部 `readOnlyHint: true`；无 create/update/delete 语义
- [x] 单元、集成、协议测试通过，`pnpm verify` 通过 —— 351 + 361，exit 0

### P1 — 建议完成（4/5 ✅，1 项待用户）

- [x] Resources 和 Prompts 可发现、读取 —— 3 + 4 全部实现，resources/list 全 token 可见、内容按 scope 裁剪（决定已记录）
- [x] Token 管理界面体验完整 —— 一次性明文 + 复制 +「我已保存」确认；列表状态派生；撤销二次确认（busy 阻止关闭）
- [ ] **至少一个真实 Agent Host 端到端连接 —— Not tested**（连接配置已备好；见 §4 层级 3）
- [x] 客户端兼容矩阵和部署文档完整 —— `client-compatibility.md` + `deployment.md` + `tool-catalog.md`
- [x] MCP Audit 查询/审计列表可用 —— SQL 直查路径可用（v1 不做独立仪表盘，符合 PRD §18 的工期豁免）

### P2 — 后续版本（不在 v1，均未实现，符合预期）

OAuth 2.1 / HealthKit / 写工具 / 多租户 —— 均未实现且未伪造占位。

## 8. Known limitations（如实清单）

1. **限流是进程内单实例口径**：多实例部署时每实例独立计数（当前单用户应用无此场景）。
2. **超时不取消底层查询**：`TOOL_TIMEOUT` 只放弃等待，SQLite 查询仍会跑完（实践影响极小，限流限制了堆积速度）。
3. **Inspector 与真实 Agent Host 未实测**（见 §4 层级 3）：连接配置与补测方法已文档化。
4. **时间线区间上限 92 天**（沿用领域规则）而非 PRD 通用 365 天——有意裁定，错误信息已说明。
5. **`search_diary` 能力镜像现有服务**（query ≤100 字符、单 tag、摘要非命中片段）而非 PRD 的 200/多 tag——裁进 tool-catalog。
6. **审计查看走 SQL**，无独立 UI 仪表盘（PRD §18 允许）。
7. **沙盒环境注意**：不要在项目目录内运行 `npx @modelcontextprotocol/inspector`（macOS sandbox-exec 会因 profile 超限拒绝所有命令），用 `cd /tmp`。
8. **PRD 头部"状态：待开发"未改**：PRD 是不变的产品基线，实施状态以本报告为准。

## 9. Next actions

1. 用户在真实环境完成一次 Agent Host 端到端联调（配置：`<APP_URL>/api/mcp` + Bearer Token；Token 在 `/settings` 创建）——这是 P1 最后一项
2. `cd /tmp && npx @modelcontextprotocol/inspector --cli` 补一轮 Inspector 实测，更新 client-compatibility.md 矩阵行
3. （可选）若后续需要 OAuth 2.1（某客户端只接受标准发现流程），按 PRD §21 放到 v1.1，不用部分实现冒充标准

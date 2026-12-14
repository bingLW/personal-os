# Personal OS MCP Server — 部署指南

> 对应 `docs/mcp/PRD.md` §14。MCP 服务**默认关闭**；启用前请先通读本文的限流与超时语义两节。

## 0. 前置事实

- MCP 端点：`POST /api/mcp`（Streamable HTTP，stateless；与 Web 应用同一服务进程，不新开端口）
- 协议端点的认证**不走** Web 的 session cookie——外部 Agent 用 Bearer Token（`pos_mcp_` 前缀，数据库只存 HMAC 摘要）
- Token 管理 UI 在 `/settings` 的「Agent / MCP 接入」卡片（session 登录后可用），管理 API 在 `/api/settings/mcp-tokens`
- 新增依赖：`@modelcontextprotocol/server@2.5.0`（精确锁定，含间接依赖 `@opentelemetry/api`）
- Prisma 迁移：`20261214130655_add_mcp_token_models`（新增 `mcp_api_token` / `mcp_audit_log`，纯 additive，24→26 张业务表）

## 1. 部署步骤（按序执行）

```bash
# 1. 备份数据库（MCP 迁移虽是 additive，仍按惯例先备份）
#    本机脚本见 README §7；Docker 按 §7.3 停机 tar。

# 2. 更新代码与依赖锁文件
git pull && pnpm install --frozen-lockfile

# 3. 执行迁移
pnpm exec prisma migrate deploy

# 4. 默认关闭状态下完成基础回归（MCP 不应影响任何既有功能）
pnpm verify

# 5. 配置并开启（见 §2 配置项），重启服务
#    生产环境走反向代理 + HTTPS（README §6），不要把 3001 裸露公网。

# 6. 登录 /settings → 「Agent / MCP 接入」→ 为每个 Agent 客户端建一个 Token
#    （名称如 OpenClaw-Mac / WorkBuddy；scope 只给该客户端真正需要的）。
#    明文只在创建时显示一次，离开页面后无法找回。

# 7. 用 MCP Inspector 或真实客户端连 <APP_URL>/api/mcp（Bearer Token 放 header）

# 8. 验证清单：
#    - tools/list 返回 11 个工具（10 个领域工具 + mcp_health_check）
#    - tools/call 一个领域工具，返回 structuredContent（含 period/sources）
#    - 撤销 Token 后下一次调用立即 401 TOKEN_REVOKED
#    - sqlite3 查 mcp_audit_log 有对应调用记录
```

## 2. 配置项（全部有默认值，可按需覆盖）

| 变量 | 默认 | 说明 |
|---|---|---|
| `MCP_SERVER_ENABLED` | `false` | 总开关。**关闭态固定行为**：`POST /api/mcp` 返回 `503 {"code":"MCP_DISABLED"}` |
| `MCP_ALLOWED_ORIGINS` | 空 | 精确 Origin allowlist（逗号分隔，**不支持通配符**）。空 = 拒绝所有跨源浏览器请求；无 Origin 头的非浏览器客户端不受影响（仍需有效 Token） |
| `MCP_RATE_LIMIT_PER_MINUTE` | `60` | 每 Token 每分钟调用上限（工具调用 + resources/prompts 读取都计入） |
| `MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE` | `20` | 重型工具（`get_cross_domain_analytics` / `get_personal_timeline`）每分钟上限；重型调用同时计入全量档 |
| `MCP_MAX_DATE_RANGE_DAYS` | `365` | 日期区间最大跨度。**注意**：时间线工具沿用领域自身上限 92 天，不为 MCP 放宽 |
| `MCP_TOOL_TIMEOUT_MS` | `15000` | 单工具执行超时（下限 100ms）；超时返回 JSON-RPC tool error `TOOL_TIMEOUT` |
| `MCP_AUDIT_RETENTION_DAYS` | `90` | `mcp_audit_log` 保留天数；超期行在写入时以约 1% 概率触发分批删除 |

**不要**把任何 MCP Token 写进 `.env` 或环境变量——Token 只通过已登录的 Settings 界面创建，原文仅创建时展示一次。

## 3. 限流语义与已知局限

- 实现是**进程内滑动窗口**（key = tokenId）。**单实例自托管场景下这是正确的**；若未来多实例部署，此限流是**每实例独立口径，不是全局限流**——多实例时请改用集中式存储实现（当前单用户应用无此需求）。
- 超限返回 `RATE_LIMITED`（JSON-RPC tool error 层），错误文案含 `Retry-After` 秒数；同时落一条 `denied` 审计。
- resources / prompts 的读取也计入全量档（它们也会查库）。

## 4. 超时语义（如实说明）

- `withMcpTimeout` 用 `Promise.race` 实现：超时后**放弃等待**、返回 `TOOL_TIMEOUT`，但**底层查询不会被取消**——SQLite 查询通常毫秒级完成，该限制在实践中几乎不构成问题，但文档必须如实：超时≠查询终止。
- 后果：极端情况下连续触发超时的调用可能在后台堆积查询。限流（60/min）天然限制了堆积速度。

## 5. 审计

- 每次工具调用 / resource 读取 / prompt 获取都写 `mcp_audit_log`：`toolName`（工具名或 `resource:<uri>` / `prompt:<name>`）、`status`（success / error / denied）、`errorCode`、`durationMs`、`resultCount`、`clientName`、`requestId`。
- `clientName` 来自 `MCP-Client-Info` 头或 User-Agent，**非可信元数据**，仅用于人工排查。
- **审计不记录**：Token 明文、Authorization 头、日记正文、健康指标值、完整查询参数。
- 认证失败与限流拒绝（`denied`）**必须落库**；写入失败只记应用日志，不阻断响应。
- 查看方式：`sqlite3 <db> "SELECT toolName,status,errorCode,durationMs,resultCount,createdAt FROM mcp_audit_log ORDER BY createdAt DESC LIMIT 50"`（v1 不做独立审计仪表盘）。

## 6. Host / Origin / 反向代理

- Host 校验：只允许 `APP_URL` 对应主机与 localhost / 127.0.0.1（SDK `hostHeaderValidationResponse`）。
- Origin 校验：`MCP_ALLOWED_ORIGINS` 非空时精确匹配；为空时只放行"无 Origin 或与 Host 同源"。
- 反向代理（README §6）必须正确传递 `Host`；不要把客户端可控的 `X-Forwarded-Host` 当未验证事实。生产只走 HTTPS。
- 不要在**项目目录内**运行 `npx @modelcontextprotocol/inspector`（macOS 沙盒会把 npx cache 路径写进 profile，超 65535 字节上限后 shell 全挂）。要联调请 `cd /tmp` 再运行，或全局安装。

## 7. 回滚

MCP 迁移是纯 additive（只加两张表），回滚只需：`MCP_SERVER_ENABLED=false` 重启（端点 503，所有既有功能不受影响）。若要彻底移除，再执行迁移的 down（或恢复备份）。

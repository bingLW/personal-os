# Personal OS MCP Server — 客户端兼容矩阵

> 协议层「可连通」与 Agent 行为质量是两个验收层级，分开记录。未实测的客户端一律标 `Not tested`，**不标注为"完全支持"**。
> 最后更新：2026-12-14（MCP Server v1.0，SDK `@modelcontextprotocol/server@2.5.0`）

## 矩阵

| 客户端 | 目标接入方式 | 传输 | 状态 | 记录 |
|---|---|---|---|---|
| **curl 直打**（协议探针） | `POST /api/mcp` | Streamable HTTP（SSE 响应） | ✅ **实测通过** | 2026-12-14，生产 build + `next start`（3101 端口）。六轮全过，见下"实测记录" |
| MCP Inspector | `--cli` headless | Streamable HTTP | ⚠️ **Not tested**（工具可用性已验证） | `@modelcontextprotocol/inspector@2.19.0` 支持 `--cli` 模式已确认（`npx --help` 实测）；因 macOS 沙盒限制未在仓库内完成完整联调，恢复后用 `cd /tmp && npx … --cli` 补测 |
| OpenClaw | Remote MCP | Streamable HTTP | Not tested | — |
| WorkBuddy | MCP Connector | 以客户端版本为准 | Not tested | 连接配置：URL `<APP_URL>/api/mcp`，Header `Authorization: Bearer pos_mcp_…` |
| Hermes Agent | MCP Client | Streamable HTTP | Not tested | — |
| Codex | MCP connection | Streamable HTTP | Not tested | — |

## 实测记录（curl 直打协议探针，2026-12-14 人工操作实录）

环境：`pnpm build` 后 `next start -p 3101`，独立临时库，`MCP_SERVER_ENABLED=true`，full-scope Token（Settings API 创建）。

| # | 步骤 | 结果 |
|---|---|---|
| ① | `initialize`（protocolVersion 2025-06-18） | ✅ 返回 `serverInfo: personal-os-mcp/1.0.0`；capabilities 声明 tools/resources/prompts 三项 `listChanged` |
| ② | `tools/list` | ✅ 恰好 11 个工具（10 领域 + `mcp_health_check`），annotations 四项齐全 |
| ③ | `tools/call get_personal_overview` | ✅ structuredContent 含 `schemaVersion/generatedAt/period([from,to), Asia/Shanghai)/sources`；SSE `event: message` 帧格式正确 |
| ④ | `resources/read personal-os://capabilities` | ✅ 返回按当前 Token 裁剪的工具域清单 + Token 自述（8 scopes） |
| ⑤ | `prompts/get weekly_personal_review` | ✅ 返回复盘模板文本（4 工具取数步骤 + 纪律条款） |
| ⑥ | 撤销 Token 后再调 `tools/list` | ✅ 立即 `{"code":"TOKEN_REVOKED"}`，不进 JSON-RPC 层 |

审计 SQL 直查（同环境）：认证 denied / resource / prompt / tool success 各一行，`clientName`（User-Agent 非可信）、`resultCount`、`durationMs` 字段完整。

## 错误路径实测（集成测试覆盖，`tests/integration/mcp-endpoint.test.ts` + `mcp-rate-limit.test.ts` 共 14 例）

- 关闭态 503 `MCP_DISABLED`；无/错 Token 401 `UNAUTHENTICATED`；撤销 401 `TOKEN_REVOKED`
- 非法跨源 Origin 拒绝 / 同源与无 Origin 放行
- body > 1 MiB → 413；非法 JSON → JSON-RPC -32700（非 500）；GET → 405
- 限流第 4 次 → `RATE_LIMITED` + denied 审计；重型档独立触顶；token 间隔离
- 超时 → `TOOL_TIMEOUT` tool error（非 HTTP 500）
- scope 双向隔离：diary-only 与 fitness-only token 互调 403 + `tools/list` 各自裁剪

## 已知限制（联调环境相关）

1. **沙盒约束**：`npx @modelcontextprotocol/inspector` 在项目目录内执行会写爆 macOS 沙盒 profile（data object > 65535 字节），导致 shell 全部失效。联调请在 `/tmp` 目录运行（Inspector CLI 本身可用性已验证）。
2. **Origin 对齐**：setup 等 Web 端点的 Origin 校验对齐 `.env` 的 `APP_URL`，与本机非标准端口联调时 origin 头需发 `APP_URL` 的值（见 `deployment.md` §6）。
3. **真实 Agent Host**：PRD 要求至少一个真实 Host 端到端联调；OpenClaw / WorkBuddy / Hermes / Codex 均 `Not tested`，待用户在真实环境完成。

## 兼容策略约定

- v1 只提供 Streamable HTTP（无 SSE 旧接口、无 stdio）。不支持该传输的客户端请评估经 MCP Gateway/Bridge 接入。
- scope 过滤策略：`tools/list` 与 `resources/read capabilities` 按 principal scope **动态过滤**；工具**执行时**再次校验（列表过滤是 UX 不是安全边界）。resource URI 列表不按 scope 过滤（3 个 URI 对所有 token 可见），内容层裁剪。
- 分页：opaque cursor（base64url 编码 `{page, filters}`），解码失败或不匹配时回落第一页并在 `dataQuality.warnings` 记录。

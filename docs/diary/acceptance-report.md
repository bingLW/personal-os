# 日记系统 v1.0 · 验收报告

- 验收日期：2026-12-12
- 环境：macOS arm64 / Node v24.22.1 / pnpm 9.15.9 / 系统 Chrome（Playwright `channel: "chrome"`）
- 基线提交：`f1e5c33`
- 数据库：测试全部使用临时 SQLite；未连接、未重置真实库

## 1. 门禁结果（实际执行）

| 命令 | 结果 | 证据 |
|---|---|---|
| `pnpm lint` | 通过 | 退出码 0，无输出 |
| `pnpm typecheck` | 通过 | `tsc --noEmit` 退出码 0 |
| `pnpm test` | 通过 | 31 个文件 / **329** 项全过 |
| `pnpm test:integration` | 通过 | 27 个文件 / **313** 项全过 |
| `pnpm build` | 通过 | 路由包含 `/diary`、`/diary/[id]`、`/diary/analysis`、`/diary/analysis/[id]` |
| `pnpm test:e2e` | 通过 | **62** 项全过（串行，端口 3400，临时库） |
| `pnpm audit --prod` | 通过 | `No known vulnerabilities found` |

> `pnpm verify` 由上述 lint / typecheck / test / test:integration / build 组成，本报告按分项实际执行结果记录，未把未执行的组合命令记作通过。

## 2. 日记专项覆盖

| 层级 | 文件 | 数量 | 覆盖点 |
|---|---|---|---|
| 单元 | `tests/unit/diary-rules.test.ts` | 20 | 标签清洗与领域映射、内容 hash、Memos DTO 映射、区间校验、ZIP/CRC32、游标 |
| 单元 | `tests/unit/diary-webhook.test.ts` | 8 | 验签、篡改、时间窗、多 v1、缺头、secret 解码、负载解析、事件分类 |
| 集成 | `tests/integration/diary-sync-service.test.ts` | 8 | 分页、幂等、更新、墓碑、部分失败不对账、乱序保护、Webhook 写入/删除/去重、清空镜像审计 |
| 集成 | `tests/integration/diary-query-export.test.ts` | 6 | 日期/标签/关键词筛选、游标分页、详情与深链、统计桶/标签/领域、JSONL、ZIP |
| 集成 | `tests/integration/diary-analysis-service.test.ts` | 6 | 预览不调模型、双开关、预算超限、hash 409、伪造证据过滤与统计覆盖、非法 JSON |
| E2E | `tests/e2e/diary.spec.ts` | 3 | 入口与关闭态/空态、接口如实返回、移动端无横向溢出、既有快速记录不受影响 |

**合计：日记专项 51 项自动化测试全部通过。** 全仓回归同时为绿（329 + 313 + 62）。

## 3. 缺陷与修复记录

| # | 发现 | 根因 | 修复 | 回归 |
|---|---|---|---|---|
| 1 | 单元测试 `memo.undeleted` 被判为删除 | `includes("deleted")` | 改 `memo.` 前缀 + 后缀精确匹配 | 8 项验签/分类测试通过 |
| 2 | 集成测试审计断言失败、且真实库缺表 | `createServiceContext` 注入临时库后 `recordAudit` 仍用全局 Prisma | `auditService.record(event, client?)`，上下文绑定同一 client | 全量集成 313 通过 |
| 3 | 分析测试期望 409 得到 `CONFLICT` | 使用通用冲突码 | 新增 `AppError.contextChanged()` → `CONTEXT_CHANGED` | 6 项分析测试通过 |

另修正 3 处测试期望错误（92 天边界、secret 字节数、标签排序），并修正定时任务 `finishedAt` 取入口时间的偏差。没有通过删除断言或跳过测试获得绿色结果。

## 4. 安全验收

| 项 | 结论 | 依据 |
|---|---|---|
| 日记不写入 QuickCapture / 复盘 | 通过 | 同步/分析仅访问 4 张 diary 表；集成测试校验 `workLog` 数量不变 |
| AI 无工具与写权限 | 通过 | 分析链路只做白名单查询 + Provider 调用；无 Shell/FS/任意网络/Memos 写入 |
| 密钥不入 Git/日志/客户端 | 通过 | 状态接口只返回 host/布尔；预览与报告不含密钥；`.env.example` 只有占位 |
| Webhook 防伪 | 通过 | HMAC + 300 秒窗口 + `webhook-id` 去重；单元与集成均有负例 |
| 定时任务鉴权 | 通过 | 仅 Bearer + `timingSafeEqual`；无 Cookie 路径 |
| XSS | 通过 | 日记正文与报告用纯文本 `whitespace-pre-wrap`，不渲染模型返回的 HTML/Markdown |
| 迁移安全 | 通过 | 仅 4 条 `CREATE TABLE`，无 DROP/ALTER/DELETE |
| 测试隔离 | 通过 | 临时 SQLite；修复后审计也写入临时库 |

## 5. 未执行项（MANUAL NOT RUN）

以下需要真实外部依赖或真机，自动化无法替代，**未执行**：

1. 真实 Memos 实例的连接测试、全量/增量同步、Webhook 实投。
2. 真实模型 Provider 下的日记分析预览与生成质量。
3. 真实手机上的 `/diary` 浏览与交互（自动化仅覆盖 390px 无溢出，不等于真机验收）。
4. 生产反向代理下 Webhook 原始 body 透传与签名一致性。
5. 生产 cron / systemd 定时触发的实际运行。

## 6. 验收结论

- 代码级验收：**通过**。功能、回归、构建、依赖审计均为实测通过。
- 部署级验收：**待人工执行 §5 的外部依赖项**，完成后方可视为真实生产验收完成。
- 使用与排障见 `docs/diary/deployment.md`；架构与接口见 `docs/diary/architecture.md`、`docs/diary/api-contract.md`。

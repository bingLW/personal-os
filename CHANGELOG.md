# CHANGELOG

本项目的所有重要变更都记录在此文件。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [Unreleased]

### Added

- **T01 工程脚手架**：Next.js 16.4.6 + React 19.3.1 + TypeScript 5.9.3 + Tailwind CSS 4.3.5；
  ESLint flat config、Prettier、Vitest（单元 / 集成双配置）；`pnpm verify` 聚合门禁。
- **T02 Prisma + SQLite 基座**：`prisma/schema.prisma`（19 张表）、`prisma.config.ts`、
  首个 migration、Prisma 单例（driver adapter）、`src/lib/env.ts` fail-fast、`scripts/db-check.ts`。
- **T03 错误与响应模型**：`ErrorCode` → HTTP 状态映射、`{data,meta}` / `{code,message,details}`
  统一响应体、`redact()` 脱敏、结构化 JSON 行日志、`createRouteHandler` 包装器。
- **T04 认证内核**：Argon2id 密码哈希、43 字符高熵会话 token（DB 只存 HMAC-SHA256 摘要）、
  滑动 7 天 / 绝对 30 天会话、owner 与 session 仓储、`authService` 用例编排、审计骨架。
- **T05 认证路由层**：`/api/auth/{setup,login,logout,session,change-password}`；
  登录限速（`auth_throttle`，10 分钟 5 次 → 锁 15 分钟）、Origin 同源校验、`withOwner` 鉴权包装。
- 受保护路由组最小占位：`(app)/layout.tsx`（`requireOwner()`）与 `/dashboard` 占位页。

### Notes

- 依赖全部锁定精确版本，不使用 `^` / `latest`（原因见 `docs/architecture/phase0-design.md` §1.1/§1.3）。
- 数据库文件建议放在同步目录之外（Obsidian / iCloud / Dropbox 同步会导致 SQLite 损坏），
  详见 README §2.3。

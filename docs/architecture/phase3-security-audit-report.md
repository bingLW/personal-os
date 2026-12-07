# Phase 3 依赖安全审计报告

> 审计日期：2026-12-07
> 范围：生产依赖图（`pnpm audit --prod`，285 个依赖）
> 结论：**Critical 0 / High 0 / Moderate 0 / Low 0 / Info 0**（修复后）。
> 修复方式：一条定向 `pnpm.overrides`，无直接依赖新增、无大范围 lockfile 重写。

## 1. 执行命令

| 命令 | 退出码 | 结果 |
|---|---|---|
| `pnpm audit --prod`（修复前） | 1 | 1 个 High（`effect` 3.20.0） |
| `pnpm audit --prod`（修复后） | 0 | `No known vulnerabilities found` |
| `pnpm outdated --prod` | 1 | 仅 `next 16.4.6 → 16.5.0` 一个可用 minor 升级 |
| `pnpm exec prisma validate` / `prisma generate`（升级后） | 0 | schema 合法、Client 生成成功 |
| `pnpm db:deploy`（临时库，升级后） | 0 | 19 张表建立成功 |

审计 JSON 元数据（修复前）：`dependencies=285`，`critical=0 / high=1 / moderate=0 / low=0 / info=0`。

## 2. 漏洞与受影响依赖（修复前）

| 项 | 内容 |
|---|---|
| 级别 | High |
| 包 | `effect` 3.20.0 |
| 修复版本 | `>=3.22.1` |
| 公告 | GHSA-7589-6fvf-x4pw：`Effect: ReDoS in Schema.TemplateLiteral compiled regex` |
| 依赖路径 | `@prisma/client@7.10.1 → prisma@7.10.1（peer） → @prisma/config@7.10.1 → effect@3.20.0` |
| 实际可达面 | **构建 / 迁移期的 Prisma 配置解析**。运行中的 Next 服务只使用 `@prisma/client`，不加载 `@prisma/config`；本仓库的 schema 与 `prisma.config.ts` 由开发者编写，不接受外部输入。风险为“开发与部署工具链中的 ReDoS”，不是运行时远程可利用漏洞。 |

`@prisma/config@7.10.1` 把 `effect` 精确锁定为 `3.20.0`，没有可用的 Prisma 补丁版本；不处理则 High 会一直存在。

## 3. 修复

`package.json` 新增一条定向覆盖：

```json
"pnpm": {
  "overrides": {
    "effect@<=3.22.0": "3.22.1"
  }
}
```

- 只替换 `effect` 一个包（3.20.0 → 3.22.1），其余锁文件条目不变；`pnpm install` 输出 `downloaded 1, added 1`。
- 未升级任何直接依赖，未改动 `next` / `react` / `@prisma/client` / `zod` / `better-sqlite3`，因此不影响 Next.js 路由、SQLite 驱动与 PWA 行为。
- 验证：`prisma validate` 通过、`prisma generate` 通过、临时库 `migrate deploy` 19 表成功；lint / typecheck / 单测 266 / 集成 283 / build / E2E 58 全部通过（见发布收尾报告）。
- 修复后 `pnpm audit --prod` 退出码 0。

## 4. 过期与维护状态检查

| 依赖 | 当前 | 最新 | 处理 |
|---|---|---|---|
| `next` | 16.4.6 | 16.5.0 | **不升级**：无安全公告，minor 升级会触及路由 / PWA / React 行为，超出本次收尾范围；记录为后续升级候选 |
| 其余直接依赖 | 与 `pnpm-lock.yaml` 一致 | 无可用新版本 | — |

直接依赖全部为锁定精确版本，均为活跃维护项目（Next / React / Prisma / Zod / Tailwind / ESLint / Playwright / Vitest）。`server-only@0.0.1` 版本号看似陈旧，但它是 React 官方的小型标记包，长期稳定，不升级。

`pnpm install` 会打印 `eslint-plugin-import` / `eslint-config-next` 对 ESLint 10 的 peer 警告，这是既有状态（ESLint 10 与插件声明范围不匹配），lint 实际运行通过，与本次安全修复无关。

## 5. 未修复项与风险说明

1. **无未处置的 Critical / High**。
2. `next` 存在 16.5.0 minor 升级可用，无安全理由，本次未升级；升级需单独回归 PWA 注册、路由与 E2E。
3. `effect` 3.22.1 是对 `@prisma/config` 精确锁定的**超出声明范围的覆盖**。已验证生成、迁移、构建全链路；若未来升级 Prisma，应先确认其自带 `effect` 版本是否已 ≥3.22.1，再删除该 override。
4. 本次审计为 `--prod`（部署相关），未审计仅开发期使用的间接包（如 Playwright 传递依赖）；它们不进入生产镜像的 `app` 阶段。

## 6. 结论

生产依赖图无已知漏洞，High 已通过最小定向覆盖修复并通过全部门禁；可以据此关闭验收清单 H11。

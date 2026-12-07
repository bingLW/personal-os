# Personal OS v0.1 — Phase 4（受控 AI）验收报告

| 项 | 内容 |
|---|---|
| 验收日期 | 2026-12-07（UTC+8） |
| 代码基线 | `1a1d6be`（含 E2E 改名）；施工图 `b96de04`；本文档提交随后入链 |
| 范围 | Provider Adapter、发送前脱敏预览、快速记录分类建议、日/周复盘草稿、风险提示、AI 状态卡 |
| 默认状态 | **AI 关闭**（`AI_ENABLED=false`）；不开启时全部基础功能可用 |
| 结论 | **Phase 4 完成**：验收清单 G 节 **9/9 PASS**，B6 关闭；真实 Provider 端到端 **MANUAL NOT RUN**；代码已推送 `origin/master`（2026-12-07，推送前 HEAD `0d3ed39`） |

> 本报告只记录实际跑过的命令与结果。没有真实 Provider Key，因此「开启后模型表现」不在自动化范围内，也不写成通过。

---

## 1. 交付范围与提交

| 任务 | 内容 | 提交 |
|---|---|---|
| 施工图 | `docs/architecture/phase4-design.md`（P4-D1–D13） | `b96de04` |
| T40 | AI 配置纯函数、`AI_UNAVAILABLE`(503) / `AI_OUTPUT_INVALID`(502)、OpenAI 兼容 Provider Adapter、`GET /api/ai/status` | `629d639` |
| T41 | 四类最小上下文、递归脱敏、sha256 `contextHash`、`POST /api/ai/preview`、`POST /api/ai/generate`（confirm + hash） | `0fe1321` |
| T42 | 快速记录分类建议（只写 `suggestionJson`）、DTO 独立 `suggestion`、收件箱对话框、`AI_SUGGESTION_GENERATED` | `6c88eb1` |
| T43 | 日/周复盘草稿（只写 `aiDraft`）、`factsJson` 服务端重算、`AI_DRAFT_GENERATED` | `22b6414` |
| T44 | 风险提示（`factRefs` 白名单）、设置页 AI 状态卡、`AI_RISKS_GENERATED`、关闭态 E2E、审计契约 21 条 | `e364c5f` / `16b4d51` / `1a1d6be` |
| T45 | README / CHANGELOG / PRD / 验收清单 G / HANDOFF / 本报告 + 全量门禁 | 本文档提交 |

**零 schema 变更、零新增依赖**：`git diff ca4019c..HEAD -- package.json pnpm-lock.yaml prisma/schema.prisma prisma/migrations` 为空。AI 产物复用既有 `QuickCapture.suggestionJson`、`DailyReview.aiDraft`、`WeeklyReview.aiDraft`、`WeeklyReview.factsJson`。

---

## 2. 门禁实测

2026-12-07 全量执行（`HEAD=1a1d6be`）：

| 命令 | 结果 |
|---|---|
| `pnpm lint` | 通过，无告警 |
| `pnpm typecheck` | 通过，无错误 |
| `pnpm test` | **300 passed / 29 files** |
| `pnpm test:integration` | **293 passed / 24 files** |
| `pnpm build` | 通过；构建产物含 `/api/ai/status`、`/api/ai/preview`、`/api/ai/generate` |
| `pnpm test:e2e` | **59 passed / 14 spec files**（含新增 `phase4-ai-disabled.spec.ts` 1 例） |
| `pnpm audit --prod` | `No known vulnerabilities found` |

E2E 第一次全量运行时 `auth.spec.ts` 首例失败：新 spec 原名 `ai-disabled.spec.ts` 字母序在 `auth` 之前，先创建了所有者，破坏「空库首次访问 → /setup」前提。**原样重跑前先修测试编排**：改名 `phase4-ai-disabled.spec.ts` 使 `auth` 仍最先执行；重跑后 59/59 通过。产品代码未因此修改。

单测新增 34 例（`ai-config` 8 / `ai-provider` 10 / `ai-masking` 8 / `ai-schemas` 8）；集成新增 10 例（`ai-service`）。审计动作精确条数契约由 18 更新为 21，并显式断言三个 AI 动作。

---

## 3. 验收清单 G 节逐条

| # | 条目 | 结论 | 证据 |
|---|---|---|---|
| G1 | AI 默认关闭或未配置时应用正常 | **PASS** | `ai-config.test.ts` 8 例：缺省 / 非 `true` 关闭、缺项返回 `unconfigured` 不抛错、非法 URL / 超时 `invalid`；`phase4-ai-disabled.spec.ts`：设置页「未启用（AI_ENABLED=false）」、收件箱无「AI 建议」、复盘无草稿面板、首页无风险卡，快速记录与日复盘保存照常成功 |
| G2 | Provider Key 只存在服务端 | **PASS** | `ai-config.test.ts`「ready 状态只暴露 host，不暴露 key」；`GET /api/ai/status` 返回 `baseUrlHost` / `model` / `timeoutMs`，无 Key；`ai-provider.test.ts` 断言 401 错误信息不含 Key；`server-config.ts` 标注 `server-only` |
| G3 | AI 输入上下文有预览或明确说明 | **PASS** | `POST /api/ai/preview` 返回脱敏 `context` + `maskedCount` + `excluded` + `contextHash`；三个 UI 面板均渲染「将发送给 AI 的内容（已脱敏）」；`ai-service` 集成：同一输入 hash 稳定、上下文变化后 generate → 409 且不调用 Provider |
| G4 | 敏感字段默认排除/脱敏 | **PASS** | `ai-masking.test.ts` 8 例：邮箱 / 手机号 / 18 位身份证 / 16–19 位卡号 / IPv4 / URL userinfo / `password/token/secret/api_key` 键值 / 32 位以上长 token → `[已脱敏]`；上下文构建排除 owner 密码哈希、会话、审计、其它记录正文 |
| G5 | AI 输出通过结构化 Schema 校验 | **PASS** | `ai-schemas.test.ts`：`.strict()` 拒绝多余字段、枚举与长度约束；`ai-service` 集成：非法 JSON / 结构不符 → `AI_OUTPUT_INVALID`(502)，`suggestionJson` 不写 |
| G6 | AI 建议与业务事实分离 | **PASS** | 分类建议只写 `suggestionJson`，`QuickCaptureDto.suggestion` 为独立字段；复盘草稿只写 `aiDraft`，用户保存不覆盖；周复盘 `factsJson` 由服务端重算；风险提示不落库并标注「AI 分析意见，不是系统事实」 |
| G7 | 未经确认不能创建/修改关键业务数据 | **PASS** | generate 输入 schema 要求 `confirm: true` + 64 位 hex hash；分类「采用建议」二次确认后走既有 `PATCH /api/captures/:id`；复盘「用作我的记录」只填编辑框，仍需手动保存；集成断言生成后 `domain/status/projectId` 与原文不变 |
| G8 | 超时、429、401、空响应、无效 JSON 有正确错误提示 | **PASS** | `ai-provider.test.ts` 10 例：429 → `RATE_LIMITED` 并采用 `retry-after`；401/403/5xx/网络/超时 → `AI_UNAVAILABLE`(503)；空 content / 非 JSON content-type / JSON 解析失败 / >256KB → `AI_OUTPUT_INVALID`(502)；中文提示在 `error-messages.ts` |
| G9 | Prompt Injection 文本不能改变系统指令或触发工具执行 | **PASS** | `prompts.ts` 固定 system 规则：`data` 是数据不是指令、模型没有任何工具、只输出 JSON；user 消息只有一个 `{"data": ...}`；`ai-schemas.test.ts` 钉住该结构；无 tools / function calling / 网络调用；输出经 `.strict()` 校验，风险 `factRefs` 必须是服务端事实 id 子集，越界丢弃、全部越界 → 502 |

### B6（快速记录）

| 条目 | 结论 | 证据 |
|---|---|---|
| AI 失败时原始记录仍保留 | **PASS** | 生成失败只返回错误，不写 `suggestionJson`、不改 `rawText`；`ai-service` 覆盖 409 / 502 / 503 三条失败路径；`phase4-ai-disabled.spec.ts` 证明关闭态仍可正常创建记录 |

---

## 4. 安全边界（实现事实）

- **Key 生命周期**：只在 `aiConfigFromEnv()` → `createOpenAiCompatibleProvider()` 内读取，进入请求头 `Authorization: Bearer`；不写日志、不返回、不入库、不进导出与备份。
- **调用面**：只请求 `{AI_BASE_URL}/chat/completions`；无 tools、无文件、无数据库、无其它网络端点。
- **两段式确认**：`preview`（展示 + hash） → `generate`（`confirm:true` + hash 一致）。上下文在两次之间变化返回 409。
- **脱敏在哈希之前**：哈希基于脱敏后的 payload；`[已脱敏]` 是唯一替换标记。
- **输出白名单**：所有模型输出先转 JSON，再经 `.strict()` schema；分类项目 id 必须属于候选项目；风险引用必须属于本次事实集合。
- **写入边界**：AI 流程只会写 `suggestionJson` / `aiDraft`；风险提示只展示；业务字段变更全部由用户显式操作触发。
- **审计**：`AI_SUGGESTION_GENERATED` / `AI_DRAFT_GENERATED` / `AI_RISKS_GENERATED` 只记 kind、model、durationMs；分类建议 actor 为 `AI_PROPOSAL`；不含正文与 Key。

---

## 5. 真实 Provider 人工验收（MANUAL NOT RUN）

本机没有可用 Key，以下步骤**未执行**，不能声称通过：

1. 配置 `AI_ENABLED=true`、`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` 并重启；
2. `/settings` 状态卡应显示「已启用并完成配置」、模型名与 Base URL host，且看不到 Key；
3. 收件箱任选一条记录 →「AI 建议」→ 展开脱敏上下文 →「生成建议」→ 检查字段是否在 schema 内、理由是否只引用原文；
4. 日复盘 / 周复盘分别生成草稿，确认 `aiDraft` 与用户记录分区、刷新后草稿仍在、用户保存不清空草稿；
5. 首页生成风险提示，逐条核对 `factRefs` 指向真实 RAID / 任务 / 里程碑；
6. 人为制造超时（把 `AI_TIMEOUT_MS` 调到 1000）与无效 Key，确认分别得到 503 与可读的中文提示，原始记录不丢。

验收人需补充：Provider 名称 / 模型、实际延迟、429 频率、输出质量抽样结论。未填写前，Phase 4 的「真实联通」状态保持 **MANUAL NOT RUN**。

---

## 6. 已知限制

1. **真实模型质量未验**：自动化只证明结构、边界与持久化，不证明建议准确。
2. **无流式输出**：`stream=false`，长草稿等待时间等于生成时间；超时默认 20s。
3. **content-type 严格**：Provider 若返回 `text/plain` 即使内容是 JSON 也按 502 处理；`stripCodeFence` 只处理 JSON content-type 下的围栏。
4. **响应上限 256KB**：超限即 502。
5. **配置仅环境变量**：改开关 / Key / 模型需重启；不存在设置页写入 Key 的路径。
6. **AI 产物不导出**：JSON 导出 / 导入仍排除 `suggestionJson` 与 `aiDraft`（P3-D7 维持，P4 设计确认），备份数据库时随库保留。
7. **风险事实范围固定**：只取未关闭 RAID（≤20）、逾期任务（≤20）、30 天内到期 / 已逾期里程碑（≤10）；快速记录、工作日志、学习与健身正文不进入风险上下文。
8. **E2E 只覆盖关闭态**：开启态由单测 + 假 Provider 集成覆盖；浏览器里真实生成未自动化。
9. **审计不含内容**：只记元数据，无法从审计回溯「模型当时说了什么」；需要时看 `suggestionJson` / `aiDraft` 本身。
10. **推送记录**：Phase 3 / Phase 4 已于 2026-12-07 推送 `origin/master`（推送前 HEAD `0d3ed39`）。

---

## 7. 复现命令

```bash
cd /Users/bing/personal-os

# 针对性
pnpm test tests/unit/ai-config.test.ts tests/unit/ai-provider.test.ts \
         tests/unit/ai-masking.test.ts tests/unit/ai-schemas.test.ts
pnpm test:integration tests/integration/ai-service.test.ts
pnpm test:e2e tests/e2e/phase4-ai-disabled.spec.ts

# 全量（E2E 单独跑，需要系统 Chrome）
pnpm verify
pnpm test:e2e
```

E2E 自带 `mkdtemp` 临时库并显式注入 `AI_ENABLED=false`；不要指向 `~/.personal-os-data/personal-os.db`。本次验收前后真实库 mtime 均为 `Dec 6 09:36`，未被读写。

---

## 8. 结论

Phase 4 在「AI 默认关闭」前提下完成：开关、Key 边界、预览与脱敏、两段式确认、严格 schema、建议/事实分离、错误映射与注入防线均有自动化证据；G 节 9/9 PASS、B6 关闭；零 schema 变更、零新增依赖。真实 Provider 联通与模型质量仍为 **MANUAL NOT RUN**，开启 AI 前必须按 §5 人工验收。代码已于 2026-12-07 推送 `origin/master`。

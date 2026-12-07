# Personal OS v0.1 验收检查清单

> 用于开发 Agent、人工验收和首次发布检查。每项状态填写 PASS / FAIL / NOT RUN / N/A，并附证据。
>
> 状态汇总（2026-12-07）：
> - 历史阶段（A–E / I）：沿用 Phase 0 / 1 / 2 / 2.1 验收报告结论，本次未重跑未改动部分。
> - Phase 3（F / H）：逐条证据见 `docs/architecture/phase3-acceptance-report.md` 与 `phase3-release-closure-report.md`。
> - Phase 4（G，以及 B6）：逐条证据见 `docs/architecture/phase4-acceptance-report.md`；真实 Provider 联通为 MANUAL NOT RUN。

## A. 工程基础

- [x] 全新环境可按 README 安装依赖。 — PASS（Phase 0 报告；README §1–§2）
- [x] 数据库空库迁移成功。 — PASS（Phase 0 / 各阶段集成测试均对临时空库 `migrate deploy`）
- [x] Seed/Owner 初始化流程可用且只允许创建一个所有者。 — PASS（Phase 0 报告）
- [x] 初始化完成后公开 setup 入口关闭。 — PASS（Phase 0 报告；Docker 验证脚本）
- [x] 未登录访问业务页面/API 被拒绝。 — PASS（`proxy.test.ts` + 各 Route Handler `withOwner` 401 用例）
- [x] `lint`、`typecheck`、`test`、`build` 通过。 — PASS（2026-12-07：lint / typecheck 通过，单测 300，集成 293，build 通过）
- [x] `.env`、数据库、上传、备份、构建目录已正确 Git ignore。 — PASS（`.gitignore`；`git status` 无敏感文件）
- [x] Docker 容器重建后数据库与上传文件仍存在。 — PASS（Phase 0 `scripts/verify-docker.sh`）

## B. 快速记录

- [x] 桌面端可从全局入口创建记录。 — PASS（Phase 1 报告 B1）
- [x] 手机端可在少量输入后保存记录。 — PASS（Phase 1 报告 B2；Phase 3 离线链路回归）
- [x] 支持 WORK / FITNESS / LEARNING / PERSONAL / UNCLASSIFIED。 — PASS（Phase 1 报告 B3）
- [x] 支持发生时间和可选项目关联。 — PASS（Phase 1 报告 B4；Phase 3 离线队列保留 `occurredAt / projectId`）
- [x] AI 关闭时仍可创建记录。 — PASS（Phase 1 报告 B5；`tests/e2e/phase4-ai-disabled.spec.ts` 在 AI 关闭态下创建快速记录）
- [x] AI 失败时原始记录仍保留。 — PASS（`ai-provider` 10 例覆盖超时/401/429/空/非法 JSON；`ai-service` 集成证明生成失败不写 `suggestionJson`、不改原文；`phase4-ai-disabled` E2E 证明关闭态照常保存）
- [x] 可编辑、归档、搜索和删除（删除有确认）。 — PASS（Phase 1 报告 B7 / T24）
- [x] Capture 转结构化记录后保留来源关联。 — PASS（Phase 1 报告 B8）

## C. 工作交付管理

- [x] 项目创建、编辑、筛选、归档。 — PASS（Phase 1 报告 C1；编辑 / 归档当前仅 API 入口）
- [x] 项目阶段和状态正确显示。 — PASS（Phase 1 报告 C2）
- [x] 任务创建、编辑、完成、重开、取消。 — PASS（Phase 1 报告 C3）
- [x] 支持子任务，阻止父子循环。 — PASS（Phase 1 报告 C4）
- [x] 逾期任务判定按用户时区工作。 — PASS（Phase 1 报告 C5）
- [x] 里程碑计划/预测/实际日期独立。 — PASS（Phase 1 报告 C6）
- [x] RAID 四类记录均可创建和筛选。 — PASS（Phase 1 报告 C7）
- [x] 风险评分不套用到 Assumption/Issue/Dependency。 — PASS（Phase 1 报告 C8）
- [x] 高风险、逾期、无责任方 RAID 能在首页被发现。 — PASS（Phase 1 报告 C9）
- [x] 工作日志按日期/项目筛选。 — PASS（Phase 1 报告 C10）
- [x] 关键状态变化产生 AuditEvent。 — PASS（Phase 1 报告 C11）

## D. 健身与学习

- [x] 可记录力量训练会话。 — PASS（Phase 2 报告 D1）
- [x] 可记录每个动作的重量、次数和组次。 — PASS（Phase 2 报告 D2）
- [x] 可记录有氧/骑行时长。 — PASS（Phase 2 报告 D3；Phase 3 K3 补 E2E：有氧 30 分钟 + 5 km）
- [x] 可记录体重/体脂/围度等身体指标及单位。 — PASS（Phase 2 报告 D4）
- [x] 趋势图只展示真实记录，不捏造缺失数据。 — PASS（Phase 2 报告 D5）
- [x] 可创建多个学习目标。 — PASS（Phase 2 报告 D6）
- [x] 可记录学习时长、内容和材料来源。 — PASS（Phase 2 报告 D7；Phase 3 K2 补 `resource` 创建 / 更新 / DTO 断言）
- [x] Personal OS 不包含 IELTS 专用课程/词汇/练习逻辑。 — PASS（Phase 2 报告 D8）

## E. 首页、时间线与复盘

- [x] 首页显示今日任务、到期事项和近期里程碑。 — PASS（Phase 1 报告 E1）
- [x] 首页显示需要关注的 RAID。 — PASS（Phase 1 报告 E2）
- [x] 首页能显示健身和学习当天记录/计划。 — PASS（Phase 2.1 关闭 Phase 2 E3；首页「今日健身与学习」）
- [x] 跨领域时间线按发生时间排序。 — PASS（Phase 2 报告 E4）
- [x] 日复盘区间符合用户时区。 — PASS（Phase 2 报告 E5）
- [x] 周复盘遵守用户周起始日。 — PASS（Phase 2 报告 E6）
- [x] 事实统计与 AI 建议明确区分。 — PASS（Phase 2 报告 E7；Phase 4：`QuickCaptureDto.suggestion` 独立字段、复盘 `aiDraft` 不进入用户记录、周复盘 `factsJson` 服务端重算、首页风险卡标注「AI 分析意见，不是系统事实」）
- [x] 缺少数据时显示暂无记录，不虚构结论。 — PASS（Phase 2 报告 E8）

## F. 手机/PWA/离线

- [x] 360px、390px、430px 视口无关键横向溢出。 — PASS（`tests/e2e/phase3-mobile.spec.ts`，3 宽度 × 3 页面）
- [x] 快速记录按钮触控方便，表单不拥挤。 — PASS（同上：可见 `button` / `a[href]` 宽高 ≥43.5px；T39 修复 42px 链接）
- [x] PWA manifest、名称和图标正确。 — PASS（`tests/e2e/pwa.spec.ts`：字段 / 192 / 512 / maskable / apple-touch-icon）
- [x] PWA 可安装到支持的平台。 — PASS（production Chrome CDP `Page.getInstallabilityErrors` 为空；未做真机手动安装）
- [x] Service Worker 不缓存敏感 API 响应。 — PASS（`sw.js` 对 `/api/*` 直接放行；运行时缓存仅静态资源）
- [x] 断网新增 Capture 显示“本机待同步”。 — PASS（`tests/e2e/offline-capture.spec.ts`）
- [x] 恢复网络后成功同步。 — PASS（同上：`/api/captures?q=唯一文本` 断言 `total === 1`）
- [x] 同一客户端记录重复提交不会产生重复数据。 — PASS（单飞单测 + 集成唯一索引 + E2E 再同步不新增）
- [x] 同步失败保留待同步记录并可重试。 — PASS（`tests/unit/offline-sync.test.ts`：`failed` / `retryCount` / `lastError`；401 停止保留）
- [x] 离线队列不把未同步记录误显示为服务器已保存。 — PASS（「已保存」与「已暂存到本机，联网后会自动同步」分开）
- [x] 冲突场景可见并要求用户选择，不静默覆盖。 — PASS（冲突保留本地 + 「保留服务端并移除本地」）

## G. AI 安全与可靠性

- [x] AI 默认关闭或未配置时应用正常。 — PASS（`ai-config` 8 例：缺省/非 true 关闭、缺项 `unconfigured` 不抛错；`phase4-ai-disabled` E2E：设置页显示「未启用」、收件箱/复盘/首页无 AI 入口，记录与复盘保存照常）
- [x] Provider Key 只存在服务端。 — PASS（`server-config.ts` 仅服务端读取；`GET /api/ai/status` 只返回 `baseUrlHost`，单测断言不暴露 Key；401 错误信息不含 Key）
- [x] AI 输入上下文有预览或明确说明。 — PASS（`POST /api/ai/preview` 返回脱敏 `context` + `maskedCount` + `excluded`；三个 UI 面板均有「将发送给 AI 的内容（已脱敏）」；生成需确认 + 哈希一致，变化 → 409）
- [x] 敏感字段默认排除/脱敏。 — PASS（`ai-masking` 8 例：邮箱/手机号/身份证/卡号/IP/URL userinfo/敏感键值/长 token；上下文排除密码哈希、会话、审计与其它正文）
- [x] AI 输出通过结构化 Schema 校验。 — PASS（`ai-schemas` 8 例 + `ai-service` 集成：非法 JSON / schema 不符 → `AI_OUTPUT_INVALID`(502)，不落库）
- [x] AI 建议与业务事实分离。 — PASS（分类建议只写 `suggestionJson`，DTO 独立 `suggestion` 字段；复盘草稿只写 `aiDraft`；用户保存不覆盖 `aiDraft`；风险条目不落库）
- [x] 未经确认不能创建/修改关键业务数据。 — PASS（生成要求 `confirm:true` + 哈希；分类建议经二次确认后才调用既有 `PATCH`；复盘「用作我的记录」只填编辑框，仍需手动保存；集成断言 `domain/status/projectId` 与原文不变）
- [x] 超时、429、401、空响应、无效 JSON 有正确错误提示。 — PASS（`ai-provider` 10 例：429 → `RATE_LIMITED` 并采用 retry-after；401/5xx/网络/超时 → `AI_UNAVAILABLE`；空内容/非法 JSON/非 JSON content-type/>256KB → `AI_OUTPUT_INVALID`；中文提示见 `error-messages.ts`）
- [x] Prompt Injection 文本不能改变系统指令或触发工具执行。 — PASS（`prompts.ts` 固定 system 规则声明「data 是指令以外的数据」、模型无工具/网络/文件能力；user 消息只有一个 `{"data": ...}`；`ai-schemas` 用例钉住结构；输出经 `.strict()` 校验，风险 `factRefs` 必须是服务端事实子集）

## H. 备份、导入导出和安全

- [x] JSON 全量导出成功且格式有版本号。 — PASS（`format: personal-os-export` / `version: 1`；集成 + E2E）
- [x] JSON 导入先预览、校验，不默认覆盖。 — PASS（预览不写库；非空库 409；UI「确认导入」禁用）
- [x] CSV/Markdown 导出内容可读。 — PASS（BOM / CRLF / RFC 4180 转义；中文表头；Markdown 摘要）
- [x] 备份包含数据库和 uploads。 — PASS（manifest 行数 + 文件数；恢复后附件一致）
- [x] 实际恢复测试通过。 — PASS（`docs/architecture/phase3-backup-restore-drill.md`：明文 / 加密两轮）
- [x] 恢复前有保护当前状态的步骤。 — PASS（默认安全备份；缺 `--yes` 拒绝；错误口令不覆盖）
- [x] HTTPS/反向代理配置文档明确。 — PASS（README §6）
- [x] 密码哈希安全；Cookie 属性正确。 — PASS（Phase 0 报告；本阶段未改认证）
- [x] 日志不含 Secret/API Key/密码。 — PASS（Phase 0 报告；本阶段新增日志只含计数与路径类别）
- [ ] 上传文件大小、类型和路径均受限制。 — **N/A**（v0.1 无上传入口；`STORAGE_DIR` 仅备份脚本复制既有文件）
- [x] 依赖扫描无未处置 Critical/High 问题。 — PASS（2026-12-07 `pnpm audit --prod`：1 High `effect` 已定向 override 修复，复查 0 漏洞；`docs/architecture/phase3-security-audit-report.md`）

## I. 数据分析中心（Phase 2.1）

- [x] 桌面侧栏「数据分析」是真链接，移动端有可达的次级入口，不挤占底部高频 Tab。 — PASS
- [x] `/analytics` 可选择近 7/30/90 天与自定义区间（含首尾、≤365 天），默认近 30 天。 — PASS
- [x] 统计时区与周起始日来自账户设置；区间按半开 UTC 边界计算，DST 日不串天。 — PASS
- [x] 领域筛选只切换展示分区，不改变日期区间；重置可回到默认。 — PASS
- [x] 总体概览每个指标有明确口径（当前快照 / 区间事件）、单位与明细跳转。 — PASS
- [x] 工作分析：项目状态排除归档；任务新建/完成按周聚合且逾期不并入完成；里程碑三态；RAID 严重度只应用于 Risk，并提供未关闭年龄分桶。 — PASS
- [x] 健身分析：每周次数与时长分开；训练类型次数/时长分列；力量容量公式与排除组数可核对；身体指标按“类型 + 单位”独立，不插值。 — PASS
- [x] 学习分析：每周时长/记录数分开；未关联记录单列「未归属目标」；归档目标历史保留；累计学习标注为全量历史。 — PASS
- [x] 跨领域只比较记录条数，不绘制工作时长或跨领域时间占比，不生成综合评分。 — PASS
- [x] 真实 0、无趋势数据、查询失败三种状态可区分；每张图有可访问名称与数据表替代。 — PASS
- [x] 360/390/430px 无页面级横向溢出；桌面宽屏布局正常。 — PASS
- [x] 首页「今日健身与学习」区展示当天真实记录（类型/时长/关联目标），无记录为空态；E3 通过。 — PASS
- [x] 数据分析相关单测、集成与 E2E 通过，现有 Phase 0/1/2 流程无回退。 — PASS

> I 节详情见 `docs/architecture/phase2.1-analytics-acceptance-report.md`。

## J. 发布结论

- 通过项：A 8/8、B 8/8、C 11/11、D 8/8、E 8/8、F 11/11、G 9/9、H 10/11（H10 N/A）、I 13/13
- 失败项：无
- 未执行项：真机 PWA 安装为 MANUAL NOT RUN（见 `phase3-first-use-readiness.md`）；真实 AI Provider 端到端联通为 MANUAL NOT RUN（无可用 Key，见 `phase4-acceptance-report.md`）；H11 已关闭（2026-12-07 依赖审计 0 漏洞）
- Phase 4 状态：完成（已推送 `origin/master`，2026-12-07），AI 默认关闭；零 schema 变更、零新增依赖
- 已知限制：离线记录仅本机且仅新增快速记录；PWA 安装需 production + HTTPS；导入仅空库；备份口令丢失不可恢复；恢复需停服务；本机备份脚本不直接操作 Docker 命名卷；AI 建议可能出错且需用户逐条确认，真实 Provider 未本机验证
- 备份恢复证据：`docs/architecture/phase3-backup-restore-drill.md` + `tests/integration/backup-restore.test.ts`
- 负责人确认：待人工确认
- 发布状态：**READY FOR PERSONAL USE**（Phase 0–4；AI 默认关闭，不开启不影响基础功能）

# Phase 3 验收报告 — 移动与数据韧性

> 结论时间：2026-12-06
> 依据：`docs/architecture/phase3-design.md`、PRD §9 / §10、验收清单 F / H 节
> 代码基线：**`dfa4e41`**（Phase 3 验收基线）。2026-12-07 发布收尾在其之上只改依赖 override 与文档，未改业务代码
> 结论：**READY FOR PERSONAL USE（Phase 3 范围）**。依赖安全扫描已于 2026-12-07 执行并修复（`phase3-security-audit-report.md`）；H11 由 NOT RUN 更新为 PASS。发布收尾见 `phase3-release-closure-report.md`。

---

## 1. 结论摘要

| 维度 | 结论 | 说明 |
|---|---|---|
| PWA 外壳 | **PASS** | manifest / 图标 / 离线页可访问；production 构建下 SW 注册成功；Chrome 可安装性检查 `installabilityErrors: []` |
| 离线快速记录 | **PASS** | 断网暂存 → 刷新仍在 → 联网同步一条；幂等键防重复；失败保留可重试；冲突可见 |
| 数据导出 | **PASS** | JSON 版本化全量导出、10 个 CSV 数据集、Markdown 摘要；排除密码 / 会话 / 审计 / AI 建议 |
| 数据导入 | **PASS** | 预览不写库、空库守卫 409、单事务回滚、逐表计数一致 |
| 备份 / 恢复 | **PASS** | `VACUUM INTO` 快照、manifest + SHA-256、可选 AES-256-GCM、恢复五重校验与安全备份 |
| 移动端验收 | **PASS** | 360 / 390 / 430px 三个页面无横向溢出，可见按钮 / 链接命中区 ≥44px |
| Schema / 依赖 | **PASS（Schema 零变更）** | 仍为 `init` + `riskScoreOverride` 两条迁移；零新增直接依赖；发布收尾仅对传递依赖 `effect` 做定向 override（修复 1 High），见 `phase3-security-audit-report.md` |

---

## 2. 验收清单 F 节（手机 / PWA / 离线）

| # | 条目 | 状态 | 证据 |
|---|---|---|---|
| F1 | 360 / 390 / 430px 视口无关键横向溢出 | **PASS** | `tests/e2e/phase3-mobile.spec.ts`：三宽度 × `/capture`、`/settings`、`/fitness`，断言 `scrollWidth <= clientWidth + 1` |
| F2 | 快速记录按钮触控方便，表单不拥挤 | **PASS** | 同上：`<main>` 内所有可见 `button` / `a[href]` 宽高均 ≥43.5px；T39 修复 `/capture`「收件箱」链接 42px 宽的问题 |
| F3 | PWA manifest、名称和图标正确 | **PASS** | `tests/e2e/pwa.spec.ts`：名称 / 短名 / `start_url` / `scope` / `standalone` / 192 / 512 / maskable / apple-touch-icon 全部断言；图标 200 + `image/png` |
| F4 | PWA 可安装到支持的平台 | **PASS** | production standalone + 临时库，Chrome（非无痕持久 profile）经 CDP `Page.getInstallabilityErrors` 返回 `[]`，`Page.getAppManifest` 无错误；未做真机手动点击安装 |
| F5 | Service Worker 不缓存敏感 API 响应 | **PASS** | `public/sw.js` 对 `/api/*` 直接放行；production 运行时 `caches.keys()` 仅 `pos-static-v1`，缓存项为 offline / manifest / 四个图标，无 `/api/*`、无页面 HTML |
| F6 | 断网新增 Capture 显示“本机待同步” | **PASS** | `tests/e2e/offline-capture.spec.ts`：`context.setOffline(true)` 提交唯一文本 →「已暂存到本机」+ 面板「本机待同步（1）」 |
| F7 | 恢复网络后成功同步 | **PASS** | 同文件：恢复网络后自动 / 手动同步 →「已同步 1 条记录」；`/api/captures?q=唯一文本` 断言 `total === 1` |
| F8 | 同一客户端记录重复提交不会产生重复数据 | **PASS** | `tests/unit/offline-sync.test.ts`（单飞、成功删除）；`tests/integration/capture-service.test.ts` 同 `clientCaptureId` 只一行；E2E 再点同步不新增 |
| F9 | 同步失败保留待同步记录并可重试 | **PASS** | `offline-sync` 覆盖网络失败 `failed` + `retryCount` + `lastError` 保留；401 停止且队列保留；UI 提供「重试」 |
| F10 | 离线队列不把未同步记录误显示为服务器已保存 | **PASS** | 在线保存文案「已保存」；入队文案「已暂存到本机，联网后会自动同步」；面板明示“同步成功前不会进入服务端备份” |
| F11 | 冲突场景可见并要求用户选择，不静默覆盖 | **PASS** | `offline-capture.spec.ts` 冲突用例：同 UUID 内容不同 → 标冲突、保留本地、不自动重试；用户可「保留服务端并移除本地」 |

---

## 3. 验收清单 H 节（备份、导入导出和安全）

| # | 条目 | 状态 | 证据 |
|---|---|---|---|
| H1 | JSON 全量导出成功且格式有版本号 | **PASS** | `tests/integration/export-service.test.ts` + `tests/e2e/phase3-export.spec.ts`：`format: personal-os-export`、`version: 1`、文件名 `personal-os-export-YYYYMMDD-HHmmss.json` |
| H2 | JSON 导入先预览、校验，不默认覆盖 | **PASS** | `tests/integration/import-service.test.ts`：预览不写库、非空库 409、重复导入 409；`tests/e2e/phase3-import.spec.ts`：非空库时「确认导入」禁用 |
| H3 | CSV / Markdown 导出内容可读 | **PASS** | `tests/unit/export-formats.test.ts`（BOM / CRLF / 引号转义）+ 集成（中文表头、逐行记录）+ E2E 下载 CSV / Markdown |
| H4 | 备份包含数据库和 uploads | **PASS** | `tests/integration/backup-restore.test.ts`：manifest 行数 / 文件数一致，恢复后附件内容一致；演练报告 §3 |
| H5 | 实际恢复测试通过 | **PASS** | `docs/architecture/phase3-backup-restore-drill.md`：临时库明文 / 加密两轮删除库文件后恢复，计数 1/1/1/1 与附件一致 |
| H6 | 恢复前有保护当前状态的步骤 | **PASS** | 恢复默认先做安全备份（集成断言 `safetyBackup` 存在）；`--yes` 缺失时拒绝且不动库；错误口令不覆盖 |
| H7 | HTTPS / 反向代理配置文档明确 | **PASS** | `README.md` §6（Nginx / Caddy / `X-Forwarded-For` 覆写要求） |
| H8 | 密码哈希安全；Cookie 属性正确 | **PASS（沿用 Phase 0 验证）** | Argon2、`HttpOnly` / `SameSite=Lax` / 生产 `Secure`；本阶段未改动认证代码 |
| H9 | 日志不含 Secret / API Key / 密码 | **PASS（沿用 Phase 0 验证）** | 日志脱敏名单未改动；本阶段新增日志只含计数与路径类别 |
| H10 | 上传文件大小、类型和路径均受限制 | **N/A** | v0.1 没有上传入口；`STORAGE_DIR` 仅由备份 / 恢复脚本复制既有文件 |
| H11 | 依赖扫描无未处置 Critical/High 问题 | **PASS** | 2026-12-07 `pnpm audit --prod`：修复前 1 High（`effect@3.20.0` ReDoS，经 `prisma → @prisma/config` 引入），定向 override 至 3.22.1 后 0 漏洞（退出码 0）；全部门禁复跑通过，见 `phase3-security-audit-report.md` |

---

## 4. PRD §10 移动与离线验收

| 条目 | 状态 | 证据 |
|---|---|---|
| 360 / 390 / 430px 无关键布局溢出 | **PASS** | §2 F1 |
| PWA 可安装；启动图标和应用名称正确 | **PASS** | §2 F3 / F4；production SW 注册成功 |
| 断网创建快速记录显示“待同步”；联网同步且无重复 | **PASS** | §2 F6–F8 |
| 同步失败可重试，用户不会误认为已同步 | **PASS** | §2 F9 / F10 |
| 冲突场景可见并要求用户选择，不静默覆盖 | **PASS** | §2 F11 |

---

## 5. 质量门禁（2026-12-06 首测；2026-12-07 发布收尾复测，计数一致）

| 门禁 | 结果 |
|---|---|
| `pnpm lint` | 通过，无告警 |
| `pnpm typecheck` | 通过，无错误 |
| `pnpm test` | **266 passed / 25 files** |
| `pnpm test:integration` | **283 passed / 23 files** |
| `pnpm test:e2e` | **58 passed**（全量，`workers: 1`，共享临时库） |
| `pnpm build` | 通过；standalone 产物含 manifest / SW / 图标 |

新增 / 扩展的测试文件：

- 单元：`offline-sync`、`export-formats`、`import-schema`、`backup-format`；`proxy.test.ts` 补 `/sw.js` 公开路径
- 集成：`export-service`、`import-service`、`backup-restore`；`capture-service` 补 `source`；`learning-service` 补 K2
- E2E：`pwa.spec`、`offline-capture.spec`、`phase3-export.spec`、`phase3-import.spec`、`phase3-fitness-cardio.spec`、`phase3-mobile.spec`；`pwa.spec` 补未登录可访问 `/sw.js`

---

## 6. Production PWA 实测记录

目的：dev 模式不注册 SW，单元 / E2E 无法证明“安装条件成立”，因此用 production standalone + 临时库做一次真实浏览器检查。

环境：macOS arm64、Chrome（`channel: "chrome"`）、临时库 `/tmp/pos-prodcheck/check.db`、端口 3421、`NODE_ENV=production`。未触碰真实库（`~/.personal-os-data/personal-os.db` mtime 保持 09:36）。

检查脚本要点：持久化非无痕 profile 打开 `/login` → 等 `navigator.serviceWorker.ready` → 读 `caches.keys()` → CDP `Page.getInstallabilityErrors` / `Page.getAppManifest`。

结果：

```json
{
  "regs": { "state": "activating", "scope": "http://127.0.0.1:3421/" },
  "cacheInfo": {
    "pos-static-v1": [
      "/offline.html",
      "/manifest.webmanifest",
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-maskable-512.png",
      "/icons/apple-touch-icon.png"
    ]
  },
  "installabilityErrors": [],
  "manifestUrl": "http://127.0.0.1:3421/manifest.webmanifest",
  "manifestErrors": []
}
```

**过程中发现并修复的真实缺陷**：`/sw.js` 未列入 `proxy.ts` 的公开路径，未登录请求会 307 到 `/login`，浏览器拿到 HTML 后 SW 注册静默失败；dev 不注册所以此前未被发现。T39 已把 `/sw.js` 加入公开路径，并在 `proxy.test.ts` 与 `pwa.spec.ts` 各补一条断言。

---

## 7. 已知限制（交付说明）

1. **离线记录只在本机浏览器**：未同步前不在服务端、不进备份、其它设备不可见；清理浏览器数据会丢失未同步记录。
2. **离线只支持新增快速记录**：不支持离线修改项目 / 任务 / 里程碑 / RAID / 健身 / 学习。
3. **PWA 安装需要 production 构建与 HTTPS**：`pnpm dev` 下 manifest 可访问，但 SW 不注册、不可安装；公网必须 HTTPS，`localhost` 例外。
4. **导入是空库迁移工具，不是同步协议**：非空库返回 409；不做增量合并、不做 last-write-wins。
5. **备份口令丢失不可恢复**：`BACKUP_PASSPHRASE` 不写入备份目录；加密备份没有口令等于数据不可用。
6. **恢复必须先停服务**：`BEGIN IMMEDIATE` 只能发现正在写入的连接，无法发现空闲的活连接。
7. **本机备份脚本不直接操作 Docker 命名卷**：容器部署按 README §7.3 停机 tar。
8. ~~依赖安全扫描未运行~~ **已关闭（2026-12-07）**：`pnpm audit --prod` 发现 1 High（`effect@3.20.0`），通过 `pnpm.overrides` 定向升级到 3.22.1，复查 0 漏洞；`next 16.4.6 → 16.5.0` 无安全公告，本次不升级。详见 `phase3-security-audit-report.md`。
9. **未做真机手动安装**：安装条件由 Chrome CDP 验证（`installabilityErrors: []`），但未在 iOS / Android 真机上点击「添加到主屏幕」。

---

## 8. 与施工图的偏差

| 项 | 偏差 | 处理 |
|---|---|---|
| `/sw.js` 鉴权 | 施工图未提，proxy 默认拦截 | 加入公开路径；补单测与 E2E，属 T39 收尾修复 |
| `/capture`「收件箱」链接 | 360px 下 42px 宽，不满足 44px | 补 `min-w-11 justify-center` |
| PWA 安装证据 | 施工图只要求 manifest / 离线页可访问 | 额外做 production CDP 安装性检查，结果为空错误 |
| E2E 导入 | 共享库非空，只覆盖“拒绝导入” | 空库应用路径由集成测试覆盖（与施工图一致） |

---

## 9. 未执行范围

- Phase 4 受控 AI（验收清单 G 节）整体未开始。
- 真机安装与真机离线网络切换（iOS Safari / Android Chrome）未执行；浏览器自动化已覆盖断网、同步、冲突与安装条件。
- 依赖安全扫描（H11）已于 2026-12-07 关闭（1 High 已定向修复，复查 0 漏洞），见 §7 第 8 条。
- 真机 PWA 安装与真机断网同步仍未执行（MANUAL NOT RUN），见 `phase3-first-use-readiness.md` 第 12 项。

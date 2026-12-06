# Personal OS v0.1 资料包

本资料包用于启动 Personal OS v0.1 的产品设计和 AI Agent 开发。

## 产品定位

Personal OS 是个人单用户工作与生活管理工作台，支持桌面端项目交付管理、手机端快速记录，并覆盖健身和学习记录。它与 IELTS Learning OS 完全独立，当前版本不共享数据库、不做双向同步。

## 文件目录

| 文件 | 用途 |
|---|---|
| `01_Personal_OS_v0.1_PRD.md` | 完整产品需求、用户流程、功能范围、验收标准 |
| `02_Personal_OS_v0.1_Technical_Architecture.md` | 技术架构、目录结构、数据模型、API、PWA、AI、安全与部署 |
| `03_Personal_OS_v0.1_AI_Agent_Development_Prompt.md` | 可直接交给编程 Agent 的分阶段开发提示词 |
| `04_Personal_OS_v0.1_Acceptance_Checklist.md` | 功能、工程、安全、PWA 和发布验收清单 |

## 推荐阅读顺序

1. 先阅读 PRD，确认产品边界和 v0.1 范围。
2. 阅读技术架构，确认实现方式。
3. 将全部 Markdown 文件放入代码仓库的 `docs/product/` 目录或 Agent 可读取的上下文目录。
4. 将 AI Agent 提示词交给编程 Agent，要求先执行 Phase 0 仓库审计。
5. 每个阶段完成后使用验收清单检查，不要一次性跳到 AI 自动化。

## 推荐仓库名

`personal-os`

## 建议首期开发顺序

- Phase 0：工程底座、认证、数据库、部署。
- Phase 1：项目、任务、里程碑、RAID、工作日志、快速记录。
- Phase 2：健身、学习、日/周复盘。
- Phase 2.1：数据分析中心与首页今日健身/学习摘要（已交付）。
- Phase 3：移动 PWA、离线记录、备份和导出。
- Phase 4：可选 AI 辅助。

AI 不应成为基础版本发布的前置条件。

## 关键原则

- 原始记录优先保存，AI 失败不丢数据。
- 多设备数据以服务端为权威源。
- 离线只暂存快速记录，使用幂等键同步。
- AI 只生成建议；重要写操作由用户确认。
- 不与 IELTS Learning OS 共享数据层。
- 工作敏感信息默认不发送给云端 AI。
- 备份、恢复和数据导出是产品功能，不是后补工作。

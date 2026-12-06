# 备份 / 恢复演练报告（T38）

> 依据：`phase3-design.md` §5。演练只在**临时库 + 临时 uploads**上执行，
> 未触碰任何真实数据库或真实附件目录。命令中路径以 `<tmp>` 代替。

## 1. 环境

| 项 | 值 |
|---|---|
| 日期 | 2026-12-06 |
| 平台 | macOS (darwin, arm64) |
| Node | v22（`pnpm` 驱动的 tsx 脚本） |
| 数据库 | SQLite（`prisma migrate deploy` 新建的临时库） |
| 备份工具 | `scripts/backup.ts`（`VACUUM INTO` + manifest + 可选 AES-256-GCM） |
| 恢复工具 | `scripts/restore.ts`（`--yes` 守卫 + 哈希/完整性/计数三重校验） |

## 2. 演练数据

临时库写入：owner 1、project 1、task 1、quickCapture 1；`STORAGE_DIR` 放 1 个附件文件。

## 3. 明文备份 → 灾难恢复

```bash
pnpm backup
# backup ok: <tmp>/backups/personal-os-20261206-225141
# encrypted=false tables=15 rows=4 uploads=1
# sha256=08061083…246308de

rm -f <tmp>/drill.db <tmp>/drill.db-wal <tmp>/drill.db-shm   # 模拟库文件丢失

pnpm restore --from <tmp>/backups/personal-os-20261206-225141 --yes
# restore ok
# rows=4 uploadsRestored=true
# safetyBackup=(skipped)                 # 目标库已不存在，无需安全备份
# uploadsBeforeRestore=<tmp>/backups/uploads-before-restore-20261206-225142
```

恢复后计数：`owner/project/task/capture = 1/1/1/1`，附件文件内容一致。

## 4. 加密备份 → 错误口令 → 正确口令

```bash
BACKUP_PASSPHRASE="drill-passphrase" pnpm backup
# backup ok: <tmp>/backups/personal-os-20261206-225142
# encrypted=true tables=15 rows=4 uploads=1
# sha256=6aae5eed…f0fbc38a

rm -f <tmp>/drill.db*                    # 再次模拟库文件丢失

BACKUP_PASSPHRASE="wrong-passphrase" pnpm restore --from <enc-dir> --yes
# restore 失败: 解密失败：口令错误或备份文件已损坏
# exit=1（目标库未被创建/覆盖）

BACKUP_PASSPHRASE="drill-passphrase" pnpm restore --from <enc-dir> --yes
# restore ok；rows=4 uploadsRestored=true
```

加密备份 manifest 摘要：

```json
{
  "version": 1,
  "encrypted": true,
  "file": "personal-os.db.enc",
  "sha256": "6aae5eed95c9…",
  "counts": { "owner": 1, "projects": 1, "quickCaptures": 1, "tasks": 1, "…": 0 },
  "uploads": { "dir": "uploads", "fileCount": 1 }
}
```

## 5. 自动化覆盖

| 层级 | 文件 | 覆盖 |
|---|---|---|
| 单元 | `tests/unit/backup-format.test.ts` | 路径解析（拒绝 `:memory:` / 非 `file:`）、SHA-256、加解密往返、错误口令/篡改、manifest 校验、时间戳 |
| 集成 | `tests/integration/backup-restore.test.ts` | 明文备份→清空→恢复（计数/字段/uploads/安全备份）、缺 `--yes` 拒绝且不动库、加密备份错误口令不覆盖、CLI 退出码 |
| 实际操作 | 本报告 §3–§4 | `pnpm backup` / `pnpm restore` 在临时库上的完整往返 |

## 6. 结论与已知限制

- 备份与恢复主路径通过；加密备份的错误口令**不会**创建或覆盖目标数据库。
- 恢复要求先停止服务；脚本用 `BEGIN IMMEDIATE` 探测**正在写入**的连接，
  无法发现空闲的活连接（文档层面要求停服）。
- 加密口令丢失不可恢复；manifest 明示 `encrypted: true`，口令不得写入备份目录。
- 恢复后若计数校验失败，错误信息会给出安全备份目录，供人工回滚。

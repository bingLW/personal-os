import { rmSync } from "node:fs";

/**
 * E2E 结束后清理本次运行创建的临时数据库目录。
 *
 * 路径由 `playwright.config.ts` 通过 `PERSONAL_OS_E2E_DB_DIR` 传出。
 * 只删这个明确前缀下的目录，避免任何误删可能。
 */
export default function globalTeardown(): void {
  const dir = process.env.PERSONAL_OS_E2E_DB_DIR;
  if (dir === undefined || dir === "") {
    return;
  }
  if (!dir.includes("personal-os-e2e-")) {
    return;
  }
  rmSync(dir, { recursive: true, force: true });
}

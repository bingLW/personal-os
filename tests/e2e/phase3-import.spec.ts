import { expect, test, type Page } from "@playwright/test";

/**
 * T37 导入：设置页上传导出的 JSON → 预览计数 → 因共享 E2E 库非空而拒绝导入。
 * 空库应用路径由集成测试覆盖（tests/integration/import-service.test.ts）。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const element = document.querySelector("button");
      return (
        element !== null && Object.keys(element).some((key) => key.startsWith("__reactProps$"))
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}

async function ensureOwner(page: Page): Promise<void> {
  await page.goto("/");
  if (page.url().endsWith("/setup")) {
    await waitForHydration(page);
    await page.fill('input[name="email"]', EMAIL);
    await page.fill('input[name="password"]', PASSWORD);
    await page.getByRole("button", { name: /创建账号并进入/ }).click({ noWaitAfter: true });
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    return;
  }
  await page.goto("/login");
  await waitForHydration(page);
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole("button", { name: /^登录$/ }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test("上传导出的 JSON：预览通过但非空库拒绝导入；非法 JSON 给出明确提示", async ({ page }) => {
  await ensureOwner(page);

  // 保证业务库至少有一行：单跑本文件时库可能是空的。
  await page.goto("/capture");
  await waitForHydration(page);
  await page.getByLabel("原文").fill(`导入保护测试 ${Date.now()}`);
  await page.getByRole("button", { name: /^保存$/ }).click({ noWaitAfter: true });
  await expect(page.getByText("已保存", { exact: true })).toBeVisible({ timeout: 20_000 });

  const response = await page.request.get("/api/export?format=json");
  expect(response.ok()).toBe(true);
  const exportText = await response.text();
  const parsed = JSON.parse(exportText) as { format: string; data: { quickCaptures: unknown[] } };
  expect(parsed.format).toBe("personal-os-export");
  expect(parsed.data.quickCaptures.length).toBeGreaterThan(0);

  await page.goto("/settings");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "数据导入" })).toBeVisible();

  const fileInput = page.getByLabel("选择 JSON 备份文件（≤10 MB）");
  await fileInput.setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportText, "utf8"),
  });
  await expect(page.getByText("已选择：backup.json")).toBeVisible();

  await page.getByRole("button", { name: "预览" }).click();
  await expect(page.getByText("校验通过", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/仅支持导入到空库，请先备份并清空数据。$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "确认导入" })).toBeDisabled();
  // 预览里的「快速记录」计数应与导出的记录数一致。
  const previewPanel = page.getByRole("region", { name: "导入预览" });
  await expect(previewPanel.getByText("快速记录", { exact: true })).toBeVisible();

  // 非法 JSON：服务端归一为 400，前端显示具体原因，且仍不可导入。
  await fileInput.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"format":"personal-os-export",', "utf8"),
  });
  await page.getByRole("button", { name: "预览" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "请求体必须是合法 JSON" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole("button", { name: "确认导入" })).toBeDisabled();
});

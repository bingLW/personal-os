import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * T36 导出：设置页三个下载入口都能拿到正确文件名与内容。
 * 共享 E2E 库已有数据；空库结构由集成测试覆盖。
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

test("设置页下载 JSON 全量备份、CSV 数据集与 Markdown 摘要", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/settings");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "数据导出" })).toBeVisible();

  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-json").click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(
    /^personal-os-export-\d{8}-\d{6}\.json$/,
  );
  const jsonPath = await jsonDownload.path();
  expect(jsonPath).not.toBeNull();
  const json = JSON.parse(readFileSync(jsonPath!, "utf8")) as {
    format: string;
    version: number;
    data: { owner: { email: string }; projects: unknown[] };
  };
  expect(json.format).toBe("personal-os-export");
  expect(json.version).toBe(1);
  expect(json.data.owner.email).toBe(EMAIL);
  expect(Array.isArray(json.data.projects)).toBe(true);

  await page.getByLabel("CSV 数据集").selectOption("tasks");
  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-csv").click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(
    /^personal-os-tasks-\d{8}-\d{6}\.csv$/,
  );
  const csvPath = await csvDownload.path();
  const csv = readFileSync(csvPath!, "utf8");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("标题,项目,父任务,状态,优先级");

  const [markdownDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-markdown").click(),
  ]);
  expect(markdownDownload.suggestedFilename()).toMatch(
    /^personal-os-summary-\d{8}-\d{6}\.md$/,
  );
  const markdownPath = await markdownDownload.path();
  const markdown = readFileSync(markdownPath!, "utf8");
  expect(markdown).toContain("# Personal OS 数据摘要");
  expect(markdown).toContain("### 各域计数");
});

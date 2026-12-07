import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 4 / G9：AI 默认关闭时，基础系统完全不受影响。
 *
 * 这组用例跑在 `AI_ENABLED=false` 的固定环境（见 playwright.config.ts），
 * 只验「关闭态」：状态接口如实报告 disabled，设置页显示未启用，
 * 收件箱 / 复盘 / 首页不出现任何 AI 入口，同时既有的快速记录与复盘保存照常可用。
 * 真实模型联通性无法在自动化里验收，标记为人工步骤。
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

test("AI 关闭：状态接口 disabled、设置页未启用、各页面无 AI 入口", async ({ page }) => {
  await ensureOwner(page);

  // 1. 状态接口：如实报告关闭，且不泄露任何密钥字段
  const statusResponse = await page.request.get("/api/ai/status");
  expect(statusResponse.ok()).toBeTruthy();
  const statusBody = await statusResponse.json();
  expect(statusBody.data.enabled).toBe(false);
  expect(statusBody.data.ready).toBe(false);
  expect(statusBody.data.reason).toBe("disabled");
  expect(statusBody.data.model).toBeNull();
  expect(JSON.stringify(statusBody)).not.toContain("apiKey");

  // 2. 设置页：AI 卡片存在，但明确显示未启用
  await page.goto("/settings");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "AI（受控）" })).toBeVisible();
  await expect(page.getByText("未启用（AI_ENABLED=false）")).toBeVisible();

  // 3. 先建一条快速记录，保证收件箱有可操作行（否则「无 AI 按钮」可能是空列表导致的假阴性）
  const marker = `E2E AI 关闭 ${Date.now()}`;
  await page.goto("/capture");
  await waitForHydration(page);
  await page.getByLabel("原文").fill(marker);
  await page.getByRole("button", { name: /^保存$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible({
    timeout: 20_000,
  });

  // 4. 收件箱：记录在列表中，但没有「AI 建议」按钮
  await page.goto("/inbox");
  await waitForHydration(page);
  await expect(page.getByText(marker).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "AI 建议" })).toHaveCount(0);

  // 5. 日复盘：没有 AI 草稿面板；原有保存链路照常可用
  await page.goto("/review/daily");
  await waitForHydration(page);
  await expect(page.getByText("AI 草稿（未确认）")).toHaveCount(0);
  await page.getByLabel("今日亮点").fill("关闭 AI 时的正常记录");
  await page.getByRole("button", { name: /^保存$/, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible({
    timeout: 20_000,
  });

  // 6. 首页：没有 AI 风险提示卡片
  await page.goto("/dashboard");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "AI 风险提示（实验）" })).toHaveCount(0);
});

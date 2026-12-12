import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 5 / 日记洞察（/diary）。
 *
 * 固定跑在 Memos 未启用、AI 关闭的 E2E 环境（见 playwright.config.ts）：
 * 验导航入口、关闭态文案、空状态、接口如实返回、移动端无横向溢出，
 * 并确认既有快速记录链路不受影响。真实 Memos / 模型联通性标记 MANUAL NOT RUN。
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

function todayInShanghai(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

test("日记入口可见，关闭态与空状态如实展示", async ({ page, baseURL }) => {
  await ensureOwner(page);
  await expect(page.getByRole("link", { name: "日记洞察" })).toBeVisible();

  await page.goto("/diary");
  await waitForHydration(page);
  await expect(page.getByRole("main").getByRole("heading", { name: "日记洞察" })).toBeVisible();
  await expect(page.getByText("同步未启用：设置 MEMOS_SYNC_ENABLED=true 后可开始同步。")).toBeVisible();
  await expect(page.getByText("还没有本地日记")).toBeVisible();
  await expect(page.getByText(/日记 AI 分析未启用/)).toBeVisible();

  const generateButton = page.getByRole("button", { name: "生成预览" });
  await expect(generateButton).toBeDisabled();
  await expect(page.getByRole("button", { name: "增量同步" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "全量同步" })).toBeDisabled();

  // 接口：状态如实报告关闭，条目为空，分析预检 503
  const status = await page.request.get("/api/diary/status");
  expect(status.ok()).toBeTruthy();
  const statusBody = await status.json();
  expect(statusBody.data.syncEnabled).toBe(false);
  expect(statusBody.data.aiEnabled).toBe(false);
  expect(statusBody.data.memoCount).toBe(0);
  expect(JSON.stringify(statusBody)).not.toContain("pat");

  const entries = await page.request.get("/api/diary/entries?limit=10");
  expect(entries.ok()).toBeTruthy();
  const entriesBody = await entries.json();
  expect(entriesBody.data).toEqual([]);

  const today = todayInShanghai();
  const preview = await page.request.post("/api/diary/analysis/preview", {
    headers: { origin: baseURL ?? "http://localhost:3400" },
    data: {
      analysisType: "DAILY",
      periodStart: today,
      periodEnd: today,
      includePersonalOSContext: true,
      includeBodyMetrics: false,
      includeReviewText: false,
      question: null,
    },
  });
  expect(preview.status()).toBe(503);
  expect((await preview.json()).code).toBe("DIARY_AI_DISABLED");

  // 分析历史页可打开，且为空
  await page.goto("/diary/analysis");
  await waitForHydration(page);
  await expect(page.getByRole("main").getByRole("heading", { name: "分析历史" })).toBeVisible();
  await expect(page.getByText("还没有分析报告")).toBeVisible();
});

test("移动端 /diary 无横向溢出", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ensureOwner(page);
  await page.goto("/diary");
  await waitForHydration(page);

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `日记页横向溢出：${overflow.scrollWidth} > ${overflow.clientWidth}`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
  await expect(page.getByRole("main")).toBeVisible();
});

test("日记关闭不影响既有快速记录链路", async ({ page }) => {
  await ensureOwner(page);
  const marker = `E2E 日记关闭 ${Date.now()}`;
  await page.goto("/capture");
  await waitForHydration(page);
  await page.getByLabel("原文").fill(marker);
  await page.getByRole("button", { name: /^保存$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible({
    timeout: 20_000,
  });

  await page.goto("/inbox");
  await waitForHydration(page);
  await expect(page.getByText(marker).first()).toBeVisible();
});

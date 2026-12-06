import { expect, test, type Page } from "@playwright/test";

/**
 * T35 离线快速记录：断网暂存 → 刷新仍在 → 联网同步一条。
 *
 * 用拦截 `/api/captures` POST 模拟断网（比 `context.setOffline` 更精确：
 * 页面其它资源照常加载，只有提交失败），确保走的是 `status === 0` 入队分支。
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

test("断网暂存到本机 → 刷新后仍在 → 联网同步为一条 PWA_OFFLINE 记录", async ({ page }) => {
  await ensureOwner(page);

  const marker = `E2E 离线暂存 ${Date.now()}`;
  let blocked = true;
  await page.route("**/api/captures", async (route) => {
    if (blocked && route.request().method() === "POST") {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.goto("/capture");
  await waitForHydration(page);

  await page.getByLabel("原文").fill(marker);
  await page.getByRole("button", { name: /^保存$/ }).click();

  await expect(page.getByText("已暂存到本机，联网后会自动同步")).toBeVisible();
  await expect(page.getByRole("heading", { name: /本机待同步（1）/ })).toBeVisible();
  // 表单已清空，页面上只剩本机队列里这一份原文。
  await expect(page.getByText(marker)).toBeVisible();

  // 刷新后队列仍在（IndexedDB 持久化），且自动同步因网络被拦截而失败。
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: /本机待同步（1）/ })).toBeVisible();
  await expect(page.getByText(marker)).toBeVisible();
  await expect(page.getByText(/同步失败/)).toBeVisible({ timeout: 20_000 });

  // 恢复网络，手动同步。
  blocked = false;
  await page.getByRole("button", { name: "立即同步" }).click();
  await expect(page.getByText("已同步 1 条记录。")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /本机待同步（0）/ })).toBeVisible();

  // 服务端只有一条，来源被标记为 PWA_OFFLINE，原文逐字一致。
  const response = await page.request.get(`/api/captures?q=${encodeURIComponent(marker)}`);
  expect(response.ok()).toBe(true);
  const payload = (await response.json()) as {
    data: { rawText: string; source: string; clientCaptureId: string }[];
  };
  expect(payload.data).toHaveLength(1);
  expect(payload.data[0]?.rawText).toBe(marker);
  expect(payload.data[0]?.source).toBe("PWA_OFFLINE");
});

test("同幂等键但服务端内容不同 → 显示冲突，保留本地直到用户选择", async ({ page }) => {
  await ensureOwner(page);

  const marker = `E2E 冲突暂存 ${Date.now()}`;
  let mode: "abort" | "conflict" = "abort";
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    if (mode === "abort") {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          capture: { rawText: "服务端已存在的另一份内容", domain: "WORK" },
          created: false,
        },
      }),
    });
  });

  await page.goto("/capture");
  await waitForHydration(page);
  await page.getByLabel("原文").fill(marker);
  await page.getByRole("button", { name: /^保存$/ }).click();
  await expect(page.getByText("已暂存到本机，联网后会自动同步")).toBeVisible();

  mode = "conflict";
  await page.getByRole("button", { name: "立即同步" }).click();

  await expect(page.getByText(/· 冲突/)).toBeVisible();
  await expect(page.getByText("服务端已存在的另一份内容")).toBeVisible();
  await expect(page.getByText(/服务端已存在相同记录但内容不同/)).toBeVisible();
  await expect(page.getByRole("button", { name: "保留服务端并移除本地" })).toBeVisible();

  await page.getByRole("button", { name: "保留服务端并移除本地" }).click();
  await expect(page.getByRole("heading", { name: "从本机队列移除？" })).toBeVisible();
  await page.getByRole("button", { name: "确认移除" }).click();

  await expect(page.getByText("已从本机队列移除；服务端数据不受影响。")).toBeVisible();
  await expect(page.getByRole("heading", { name: /本机待同步（0）/ })).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";

/**
 * 顶栏「关闭系统」E2E。
 *
 * **绝不点“确认关闭”**：共享的 E2E 服务一旦退出，同一次运行里后续 spec 全挂。
 * 这里只验证入口、文案、取消 / Esc 零请求，以及未登录直接调用被 401 拒绝。
 * 真实关闭在临时库 + 独立端口上手工验证（见 HANDOFF / CHANGELOG）。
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

function trackShutdownRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/system/shutdown")) {
      urls.push(request.url());
    }
  });
  return urls;
}

test("未登录 POST /api/system/shutdown 返回 401，服务继续存活", async ({ page, baseURL }) => {
  const response = await page.request.post("/api/system/shutdown", {
    data: { confirmation: "shutdown" },
    headers: { origin: baseURL ?? "http://localhost:3400" },
  });
  expect(response.status()).toBe(401);

  const health = await page.request.get("/api/health");
  expect(health.ok()).toBe(true);
});

test("顶栏打开确认框：说清后果与重启方式，取消不发请求", async ({ page }) => {
  await ensureOwner(page);
  const shutdownRequests = trackShutdownRequests(page);

  await page.getByRole("button", { name: "关闭系统（停止本地服务）" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "关闭 Personal OS？" })).toBeVisible();
  await expect(dialog.getByText(/本地服务会退出/)).toBeVisible();
  await expect(dialog.getByText("pnpm dev", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/docker compose stop/)).toBeVisible();

  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();
  expect(shutdownRequests).toHaveLength(0);

  await page.reload();
  await expect(page.getByRole("button", { name: "关闭系统（停止本地服务）" })).toBeVisible();
});

test("Esc 关闭确认框，同样零请求，服务不受影响", async ({ page }) => {
  await ensureOwner(page);
  const shutdownRequests = trackShutdownRequests(page);

  await page.getByRole("button", { name: "关闭系统（停止本地服务）" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(shutdownRequests).toHaveLength(0);

  const health = await page.request.get("/api/health");
  expect(health.ok()).toBe(true);
});

import { expect, test, type Page } from "@playwright/test";

/**
 * T34 PWA 外壳：manifest、离线页、图标与「dev 不注册 SW」。
 * 真实的 Service Worker 运行时缓存只在 production 注册，不在 E2E dev server 范围。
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

test("manifest 未登录可访问，名称/图标/启动地址正确", async ({ page }) => {
  const response = await page.request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("json");

  const manifest = (await response.json()) as {
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
    display: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(manifest.name).toBe("Personal OS");
  expect(manifest.short_name).toBe("Personal OS");
  expect(manifest.start_url).toBe("/");
  expect(manifest.scope).toBe("/");
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.some((icon) => icon.sizes === "192x192")).toBe(true);
  expect(manifest.icons.some((icon) => icon.sizes === "512x512")).toBe(true);
  expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);

  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(icon.src);
    expect(iconResponse.ok(), `${icon.src} 不可访问`).toBe(true);
    expect(iconResponse.headers()["content-type"]).toContain("image/png");
  }

  // 未登录也必须能取到 SW 脚本：proxy 若把它重定向到 /login，浏览器注册会静默失败。
  const swResponse = await page.request.get("/sw.js");
  expect(swResponse.ok()).toBe(true);
  expect(swResponse.headers()["content-type"]).toContain("javascript");
  expect(await swResponse.text()).toContain("offline.html");
});

test("离线兜底页未登录可访问，文案说明暂存与同步", async ({ page }) => {
  const response = await page.request.get("/offline.html");
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toContain("当前处于离线状态");
  expect(html).toContain("先暂存在本机");
  expect(html).toContain("立即同步");
});

test("登录后页面声明 manifest，dev 环境不注册 Service Worker", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/dashboard");

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

  const registrations = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) {
      return -1;
    }
    const list = await navigator.serviceWorker.getRegistrations();
    return list.length;
  });
  expect(registrations).toBe(0);
});

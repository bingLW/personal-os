import { expect, test, type Page } from "@playwright/test";

/**
 * T39 移动验收：360 / 390 / 430px 下 /capture、/settings、/fitness
 * 不得横向溢出；主内容区按钮与链接命中区 ≥44px。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const WIDTHS = [360, 390, 430] as const;
const PAGES = [
  { path: "/capture", label: "快速记录" },
  { path: "/settings", label: "设置" },
  { path: "/fitness", label: "健身" },
] as const;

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

for (const width of WIDTHS) {
  test(`${width}px：三个页面无横向溢出，主内容控件命中区 ≥44px`, async ({ page }) => {
    await ensureOwner(page);

    for (const target of PAGES) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(target.path);
      await waitForHydration(page);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${target.label}（${width}px）横向溢出：${overflow.scrollWidth} > ${overflow.clientWidth}`,
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);

      const main = page.getByRole("main");
      await expect(main).toBeVisible();

      const controls = main.locator('button:visible, a[href]:visible');
      const count = await controls.count();
      expect(count, `${target.label} 主内容区应有可交互控件`).toBeGreaterThan(0);
      for (let index = 0; index < count; index += 1) {
        const box = await controls.nth(index).boundingBox();
        if (box === null) continue;
        const name = (await controls.nth(index).textContent())?.trim() || `#${index}`;
        expect(box.height, `${target.label}（${width}px）「${name}」高度 ${box.height}px < 44px`).toBeGreaterThanOrEqual(
          43.5,
        );
        expect(box.width, `${target.label}（${width}px）「${name}」宽度 ${box.width}px < 44px`).toBeGreaterThanOrEqual(
          43.5,
        );
      }
    }
  });
}

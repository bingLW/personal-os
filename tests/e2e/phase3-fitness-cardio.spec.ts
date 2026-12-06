import { expect, test, type Page } from "@playwright/test";

/**
 * T39-K3：在 /fitness 记录一次有氧训练（时长 + 距离），保存后列表可见。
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

test("有氧训练：填时长与距离，保存后列表出现「有氧 / 30 分钟 / 1 组」", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/fitness");
  await waitForHydration(page);

  await page.getByLabel("训练类型").selectOption("CARDIO");
  await page.getByLabel("时长（分钟）").fill("30");
  await page.getByLabel("动作名称").fill("跑步机");

  await page.getByText("更多（有氧 / 骑行：时长、距离）").click();
  await page.getByLabel("时长(秒)", { exact: true }).fill("1800");
  await page.getByLabel("距离", { exact: true }).fill("5");
  await page.getByLabel(/距离单位/).selectOption("km");

  await page.getByRole("button", { name: "创建训练" }).click({ noWaitAfter: true });
  await expect(page.getByRole("status").filter({ hasText: "训练已创建" })).toBeVisible({
    timeout: 20_000,
  });

  // 共享 E2E 库已有其它训练；按类型筛到「有氧」后首行即本次记录。
  const filterForm = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "筛选" }) });
  await filterForm.getByLabel("类型").selectOption("CARDIO");
  await filterForm.getByRole("button", { name: "筛选" }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/workoutType=CARDIO/);

  const firstRow = page.locator("table").getByRole("row").nth(1);
  await expect(firstRow).toContainText("有氧");
  await expect(firstRow).toContainText("30 分钟");
  await expect(firstRow).toContainText("1 组");
});

import { expect, test, type Page } from "@playwright/test";

/**
 * 复盘 UI 独立验证（T32，保留为长期回归）。
 *
 * 只验最容易被做错的地方：三态是否只提交改过的框、事实与记录是否分区、
 * role=status、周切换口径、360/390/430 无溢出。
 */

test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const el = document.querySelector("button");
      return el !== null && Object.keys(el).some((key) => key.startsWith("__reactProps$"));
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

async function openDaily(page: Page): Promise<void> {
  await page.goto("/review/daily");
  await waitForHydration(page);
}

async function save(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^保存$/, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible({
    timeout: 20_000,
  });
}

test("T32-1 事实统计与我的记录是两个独立分区，事实区没有输入框", async ({ page }) => {
  await ensureOwner(page);
  await openDaily(page);

  const facts = page.getByRole("region", { name: "事实统计" });
  const record = page.getByRole("region", { name: "我的记录" });

  await expect(facts).toBeVisible();
  await expect(record).toBeVisible();
  await expect(facts.locator("textarea")).toHaveCount(0);
  await expect(record.locator("textarea")).toHaveCount(4);
});

test("T32-2 日复盘：只改一个框不清空其它；清空真的清空；刷新仍在", async ({ page }) => {
  await ensureOwner(page);
  await openDaily(page);

  await page.getByLabel("今日亮点").fill("亮点A");
  await page.getByLabel("未完成的事").fill("未完成A");
  await page.getByLabel("原因").fill("原因A");
  await page.getByLabel("个人随记").fill("随记A");
  await save(page);

  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("今日亮点")).toHaveValue("亮点A");
  await expect(page.getByLabel("未完成的事")).toHaveValue("未完成A");
  await expect(page.getByLabel("原因")).toHaveValue("原因A");
  await expect(page.getByLabel("个人随记")).toHaveValue("随记A");

  // 核心风险：只改亮点，另外三个必须原样保留
  await page.getByLabel("今日亮点").fill("亮点B");
  await save(page);

  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("今日亮点")).toHaveValue("亮点B");
  await expect(page.getByLabel("未完成的事")).toHaveValue("未完成A");
  await expect(page.getByLabel("原因")).toHaveValue("原因A");
  await expect(page.getByLabel("个人随记")).toHaveValue("随记A");

  // 清空一个框：该框变空，其它不动
  await page.getByLabel("未完成的事").fill("");
  await save(page);

  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("未完成的事")).toHaveValue("");
  await expect(page.getByLabel("今日亮点")).toHaveValue("亮点B");
  await expect(page.getByLabel("原因")).toHaveValue("原因A");
  await expect(page.getByLabel("个人随记")).toHaveValue("随记A");

  // 未修改时保存按钮禁用（不会写出一行全空复盘）
  await expect(page.getByRole("button", { name: /^保存$/, exact: true })).toBeDisabled();
});

test("T32-3 日复盘：日期导航进 URL，非法日期回落到今天并提示", async ({ page }) => {
  await ensureOwner(page);
  await openDaily(page);

  await page.getByRole("link", { name: "上一天" }).click();
  await expect(page).toHaveURL(/\/review\/daily\?localDate=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("link", { name: "回到今天" })).toBeVisible();

  await page.goto("/review/daily?localDate=2026-13-99");
  await expect(page.getByRole("status").filter({ hasText: "日期参数不合法" })).toBeVisible();
  await expect(page.getByRole("region", { name: "事实统计" })).toBeVisible();
});

test("T32-4 周复盘：周键按周一起算、上一周/回到本周、保存刷新仍在", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/review/weekly");
  await waitForHydration(page);

  const facts = page.getByRole("region", { name: "事实统计" });
  const record = page.getByRole("region", { name: "我的记录" });
  await expect(facts).toBeVisible();
  await expect(record).toBeVisible();
  await expect(facts.locator("textarea")).toHaveCount(0);

  const rangeLocator = page.locator('nav[aria-label="切换复盘周"] p').first();
  const rangeText = await rangeLocator.innerText();
  const match = rangeText.match(/(\d{4}-\d{2}-\d{2}) 至 (\d{4}-\d{2}-\d{2})/);
  expect(match, `周区间文案未匹配：${rangeText}`).not.toBeNull();
  const start = match?.[1] ?? "";
  const end = match?.[2] ?? "";
  expect(new Date(`${start}T00:00:00.000Z`).getUTCDay()).toBe(1);
  expect(new Date(`${end}T00:00:00.000Z`).getUTCDay()).toBe(0);
  await expect(page.getByText("（每周从周一开始）")).toBeVisible();

  await page.getByLabel("下周重点").fill("周记录-1");
  await save(page);
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("下周重点")).toHaveValue("周记录-1");

  await page.getByRole("link", { name: "上一周" }).click();
  await expect(page.getByRole("link", { name: "回到本周" })).toBeVisible();
  const prevText = await rangeLocator.innerText();
  const prevMatch = prevText.match(/(\d{4}-\d{2}-\d{2}) 至/);
  const prevStart = prevMatch?.[1] ?? "";
  const expectedPrev = new Date(new Date(`${start}T00:00:00.000Z`).getTime() - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  expect(prevStart).toBe(expectedPrev);

  await page.getByRole("link", { name: "回到本周" }).click();
  await expect(page).toHaveURL(/\/review\/weekly$/);
});

test("T32-5 周复盘：URL 传周三会归到周一那周，且仍可保存（服务端不 400）", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/review/weekly");
  await waitForHydration(page);

  const rangeText = await page.locator('nav[aria-label="切换复盘周"] p').first().innerText();
  const start = rangeText.match(/(\d{4}-\d{2}-\d{2}) 至/)?.[1] ?? "";
  const wednesday = new Date(new Date(`${start}T00:00:00.000Z`).getTime() + 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  await page.goto(`/review/weekly?weekStartLocalDate=${wednesday}`);
  await waitForHydration(page);

  await expect(page.getByRole("status").filter({ hasText: "不是周起始日" })).toBeVisible();
  await expect(page.locator('nav[aria-label="切换复盘周"] p').first()).toContainText(`${start} 至`);

  await page.getByLabel("下周重点").fill("周三参数也能保存");
  await save(page);
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("下周重点")).toHaveValue("周三参数也能保存");
});

test("T32-6 360/390/430px 下复盘两页无横向溢出、可点元素 ≥44px", async ({ page }) => {
  await ensureOwner(page);

  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/review/daily", "/review/weekly"]) {
      await page.goto(path);
      const metrics = await page.evaluate(() => {
        const root = document.documentElement;
        const tooSmall: string[] = [];
        for (const element of Array.from(
          document.querySelectorAll("a[href], button, summary"),
        )) {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) {
            continue;
          }
          if (rect.height < 43.5) {
            tooSmall.push(
              `${element.tagName.toLowerCase()}(${element.textContent?.trim().slice(0, 20) ?? ""})=${rect.height.toFixed(1)}`,
            );
          }
        }
        return {
          scrollWidth: root.scrollWidth,
          clientWidth: root.clientWidth,
          tooSmall: tooSmall.slice(0, 5),
        };
      });

      expect(metrics.scrollWidth, `${path} @${width}px 横向溢出`).toBeLessThanOrEqual(
        metrics.clientWidth,
      );
      expect(metrics.tooSmall, `${path} @${width}px 可点元素过小`).toEqual([]);
    }
  }
});

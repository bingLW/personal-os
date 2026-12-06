import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 2.1 数据分析中心 E2E（A10）。
 *
 * 跑在 Phase 2 之后（`workers: 1`，共享同一个临时库），因此：
 * - 训练 / 学习 / 工作都有前序 spec 留下的真实记录可以断言"有数据"；
 * - 不新增任何会改变其它 spec 精确计数的业务数据；
 * - 空态用"过去的时间区间"验证，而不是假设整库为空。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const TZ = "Asia/Shanghai";

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function shiftDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) + days * 86_400_000);
  const y = String(shifted.getUTCFullYear()).padStart(4, "0");
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const TODAY = shanghaiToday();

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

test("未登录访问 /analytics 被拦截（无 owner 去 /setup，有 owner 去 /login）", async ({
  page,
}) => {
  await page.goto("/analytics");
  // 全量跑时前面的 spec 已建 owner → /login；单独跑本文件时库是空的 → /setup。
  await expect(page).toHaveURL(/\/(login|setup)$/);
});

test("导航：侧栏「数据分析」是真链接并打开 /analytics", async ({ page }) => {
  await ensureOwner(page);

  const sidebar = page.getByRole("navigation", { name: "主导航" });
  await sidebar.getByRole("link", { name: "数据分析", exact: true }).click();

  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole("main").getByRole("heading", { name: "数据分析", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "总体概览" })).toBeVisible();
});

test("默认近 30 天：区间摘要与日期对得上，时区来自账户", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics");

  await expect(page.locator('select[name="range"]')).toHaveValue("30");
  await expect(
    page.getByText(`统计区间：${shiftDays(TODAY, -29)} 至 ${TODAY}（含首尾，共 30 天）`),
  ).toBeVisible();
  await expect(page.getByText(`时区：${TZ}`)).toBeVisible();
  await expect(page.getByText(/周起始：周[日一]/)).toBeVisible();
  await expect(page.getByText("领域：全部")).toBeVisible();
});

test("切换 7 / 90 / 自定义区间后，摘要与图表同步更新", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics");
  await waitForHydration(page);

  const range = page.locator('select[name="range"]');
  const from = page.getByLabel("开始日期（自定义区间）");
  const to = page.getByLabel("结束日期（自定义区间）");

  await range.selectOption("7");
  await page.getByRole("button", { name: "应用筛选" }).click();
  await expect(page).toHaveURL(/range=7/);
  await expect(
    page.getByText(`统计区间：${shiftDays(TODAY, -6)} 至 ${TODAY}（含首尾，共 7 天）`),
  ).toBeVisible();

  await range.selectOption("90");
  await page.getByRole("button", { name: "应用筛选" }).click();
  await expect(page).toHaveURL(/range=90/);
  await expect(page.getByText(`共 90 天`)).toBeVisible();

  await range.selectOption("custom");
  await from.fill("2026-01-01");
  await to.fill("2026-01-31");
  await page.getByRole("button", { name: "应用筛选" }).click();
  await expect(page).toHaveURL(/range=custom/);
  await expect(
    page.getByText("统计区间：2026-01-01 至 2026-01-31（含首尾，共 31 天）"),
  ).toBeVisible();
});

test("三个领域都有前序 spec 留下的真实数据显示", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics");

  // 工作：Phase 1 的工作闭环写入过项目/任务/日志。
  await expect(page.getByRole("heading", { name: "工作交付分析" })).toBeVisible();
  await expect(page.getByRole("img", { name: /新建与完成任务/ })).toBeVisible();

  // 健身：Phase 2 的 T33-2/T33-3 写入过训练。
  await expect(page.getByRole("heading", { name: "健身分析" })).toBeVisible();
  await expect(page.getByRole("img", { name: /训练次数，单位次/ })).toBeVisible();

  // 学习：Phase 2 的目标与学习记录。
  await expect(page.getByRole("heading", { name: "学习分析" })).toBeVisible();
  await expect(page.getByRole("img", { name: /学习时长，单位分钟/ }).first()).toBeVisible();

  // 跨领域：记录条数与两个时长图分开。
  await expect(page.getByRole("heading", { name: "跨领域活动" })).toBeVisible();
  await expect(page.getByRole("img", { name: /活动记录数，单位条/ })).toBeVisible();
  await expect(page.getByText(/比较的是活动记录条数，不是时间投入/)).toBeVisible();
});

test("领域筛选只切换展示分区，不改变日期区间", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics");
  await waitForHydration(page);

  await page.locator('select[name="domain"]').selectOption("fitness");
  await page.getByRole("button", { name: "应用筛选" }).click();

  await expect(page).toHaveURL(/domain=fitness/);
  await expect(page.getByRole("heading", { name: "健身分析" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "工作交付分析" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "学习分析" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "跨领域活动" })).toHaveCount(0);
  await expect(page.getByText("领域：健身")).toBeVisible();

  await page.getByRole("link", { name: "重置筛选" }).click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole("heading", { name: "工作交付分析" })).toBeVisible();
});

test("无记录区间显示空态，而不是 0 高的假图", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics?range=custom&fromLocalDate=2020-01-01&toLocalDate=2020-01-07");

  await expect(page.getByText("统计区间：2020-01-01 至 2020-01-07（含首尾，共 7 天）")).toBeVisible();
  await expect(page.getByText("所选区间内没有新建或完成任务。")).toBeVisible();
  await expect(page.getByText("所选区间内没有训练记录。").first()).toBeVisible();
  await expect(page.getByText("所选区间内没有学习记录。").first()).toBeVisible();
  // 当前快照与区间无关：活跃项目数仍按当前数据库统计（此时为 0，显示真实 0）。
  await expect(page.getByRole("link", { name: /活跃项目数/ })).toBeVisible();
});

test("非法自定义区间：给出警告并回到默认 30 天", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/analytics?range=custom&fromLocalDate=2026-12-31&toLocalDate=2026-12-01");

  await expect(page.getByRole("status")).toContainText("结束日期不能早于开始日期");
  await expect(page.getByText(`统计区间：${shiftDays(TODAY, -29)} 至 ${TODAY}（含首尾，共 30 天）`)).toBeVisible();
});

test("手机 360 / 390 / 430 无横向溢出，桌面宽屏正常", async ({ page }) => {
  await ensureOwner(page);

  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "总体概览" })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${width}px 视口出现横向溢出`).toBeLessThanOrEqual(0);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "工作交付分析" })).toBeVisible();
});

test("首页 E3：今日健身与学习分区展示真实今日记录", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/dashboard");

  const section = page.getByRole("region", { name: "今日健身与学习" });
  await expect(section).toBeVisible();

  // T33-2 在"今天"创建了 1 次 45 分钟训练；T33-3 的复制目标是昨天。
  await expect(section.getByText("共 1 次 · 45 分钟")).toBeVisible();
  await expect(section.getByText("STRENGTH", { exact: true })).toHaveCount(0);
  await expect(section.getByText("力量", { exact: true })).toBeVisible();

  // 学习：前序学习 spec 可能写入多条，这里只断言有真实记录与分钟数。
  await expect(section.getByText(/条 · \d+ 分钟/)).toBeVisible();
  await expect(section.getByRole("link", { name: "数据分析" })).toHaveAttribute(
    "href",
    "/analytics",
  );
});

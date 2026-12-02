import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 0 认证闭环 E2E（T11）。
 *
 * 链路：首次访问 → /setup → 创建所有者 → /dashboard → 退出 → /login →
 *       错误密码（不跳转）→ 正确密码 → /dashboard
 *
 * 两点说明：
 * 1. 必须串行（`mode: "serial"`）：数据库在本次运行内从"空库"变为"已初始化"，
 *    用例顺序被打乱就失去意义。
 * 2. 每个用例用**独立的 browser context**（Playwright 默认行为），cookie 不会
 *    跨用例保留。所以需要登录态的用例自己调 `loginAsOwner()`，
 *    而不是指望上一个用例留下的会话——那样写出来的"通过"是假的。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

/**
 * React 把事件处理器挂到 DOM 节点上即表示 hydration 完成。
 * 未 hydration 时点击 submit 会退化成原生 GET（表单参数进了 URL，永远不会跳 /dashboard），
 * 这在 dev 首次编译较慢时尤其容易命中；等内部 props key 出现比固定 sleep 可靠。
 */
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

async function loginAsOwner(page: Page): Promise<void> {
  await page.goto("/login");
  await waitForHydration(page);
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole("button", { name: /^登录$/ }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test("空库首次访问被引导到 /setup", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByText("初始化 Personal OS")).toBeVisible();
  await expect(page.getByText("这是唯一一次创建所有者账号的机会")).toBeVisible();
});

test("创建所有者账号后进入 /dashboard", async ({ page }) => {
  await page.goto("/setup");
  await waitForHydration(page);

  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole("button", { name: /创建账号并进入/ }).click({ noWaitAfter: true });

  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
});

test("dashboard 显示按用户时区计算的今日日期与真实空状态", async ({ page }) => {
  await loginAsOwner(page);

  // 日期必须是人类可读的"某年某月某日 · 星期X"，不是 UTC 的 ISO 串
  await expect(page.getByText(/\d{4}年\d{1,2}月\d{1,2}日/)).toBeVisible();
  await expect(page.getByText(/星期[一二三四五六日]/)).toBeVisible();

  // 空状态必须存在（T23 起首页是五个分区，每个分区各自显示「暂无记录」），且不出现任何伪统计
  await expect(page.getByText("暂无记录").first()).toBeVisible();
  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(/\d+\s*分/);
  expect(body).not.toContain("完成率");
  expect(body).not.toContain("健康分");
});

test("导航诚实性：未实现模块不是链接", async ({ page }) => {
  await loginAsOwner(page);

  const sidebar = page.getByRole("navigation", { name: "主导航" });
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "今日" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "设置" })).toBeVisible();

  // 「工作」自 T13 起是真实链接 /work/projects，「快速记录」自 T21 起是真实链接 /capture。
  await expect(sidebar.getByRole("link", { name: "工作", exact: true })).toHaveAttribute(
    "href",
    "/work/projects",
  );
  await expect(sidebar.getByRole("link", { name: "快速记录", exact: true })).toHaveAttribute(
    "href",
    "/capture",
  );

  // 未实现的 3 项只能是 aria-disabled 的 span，绝不能是 <a>/<Link>
  for (const label of ["健身", "学习", "复盘"]) {
    await expect(sidebar.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    await expect(sidebar.locator('[aria-disabled="true"]', { hasText: label })).toBeVisible();
  }
});

test("退出登录后回到 /login", async ({ page }) => {
  await loginAsOwner(page);

  await page.getByRole("button", { name: /退出登录/ }).click({ noWaitAfter: true });

  await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 });
  await expect(page.getByText("Personal OS 为单用户系统")).toBeVisible();
});

test("错误密码显示提示且不跳转", async ({ page }) => {
  await page.goto("/login");

  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', "definitely-the-wrong-password");
  await page.getByRole("button", { name: /^登录$/ }).click({ noWaitAfter: true });

  // 注意：Next 会注入 <div role="alert" id="__next-route-announcer__">，
  // 直接 getByRole("alert") 会命中两个元素（strict mode violation），
  // 所以用 hasText 过滤出真正的错误提示。
  const alert = page.getByRole("alert").filter({ hasText: /邮箱或密码不正确/ });
  await expect(alert).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("正确密码重新登录回到 /dashboard", async ({ page }) => {
  await loginAsOwner(page);

  await expect(page.getByText("暂无记录").first()).toBeVisible();
});

test("初始化后 /setup 永久关闭（404）", async ({ page }) => {
  await page.goto("/setup");

  await expect(page.getByText("页面不存在")).toBeVisible();
});

import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Phase 2 学习链路 E2E（T28）：建目标 → 开始 → 记一条学习 → 完成 → 归档。
 *
 * 一条链路只钉一件事——**归档不是删除**：
 * 归档后目标仍在默认列表里、已经写入的学习记录仍然可见且仍挂在目标上、
 * 累计时长与记录数一条不少。这条链路专门拦"归档顺手删了子记录 / 归档后列表
 * 默认过滤掉终态"这类看起来无害的改动。
 *
 * 选择器约定（与 `phase1-work.spec.ts` 一脉相承）：
 * - 目标列表是独立的 `<ul>`（**没有**用 `DataTable`），所以先按
 *   `section[aria-labelledby="learning-goals-heading"]` 收窄到目标区，再
 *   `locator("li").filter({ hasText })`。**不用 `.first()` / `nth(0)`**：
 *   `.first()` 在页面上多出别的目标时会静默断言错行，改成按唯一标题过滤后
 *   拿不到目标就直接失败，不会假绿。
 * - 学习记录用的是 `DataTable`，桌面 `<table>` 与移动 `<ul>` **同时存在于 DOM**
 *   （`hidden md:block` / `md:hidden`），所以记录断言一律先收窄到 `table`，
 *   否则同一个文本会命中两个节点、触发 strict mode violation 或断言到隐藏节点。
 * - 中文一律尽量带上精确匹配：`学` / `学习` / `学习记录` / `学习内容` / `学习目标`
 *   互为子串，非精确匹配会命中别的节点。**但精确匹配要用在对的 API 上**：
 *   `getByText` / `getByRole(name)` 比的是可访问名，`{ exact: true }` 安全；
 *   `getByLabel(..., { exact: true })` 比的是 `<label>` 的**文本内容**，而 `Field` 给必填
 *   字段渲染的 `<span aria-hidden>*</span>` 也算进去 → "学习日期*" ≠ "学习日期" → 匹配 0 个。
 *   必填字段要精确匹配，走 `getByRole("textbox", { name, exact: true })`。
 * - `<dl>` 里的数值先按 `dt` 文本找到术语，再取下一个兄弟 `dd`，不靠 `dd` 的序号——
 *   以后往 `<dl>` 里插字段也不会错位。
 *
 * 数据隔离：本次运行用 `playwright.config.ts` 里的临时库（`mkdtemp` + `migrate deploy`），
 * 标题再带一个运行期后缀，与 `auth.spec.ts` / `phase1-work.spec.ts` 共享同一个库时
 * 也不会撞名（`workers: 1`，文件依次串行跑）。
 *
 * ---
 *
 * **为什么第 3 步要拨浏览器时钟**（这条断言原本是**不可证伪**的）：
 *
 * `playwright.config.ts` 的 `use.timezoneId` 与 `webServer.env.DEFAULT_TIMEZONE` 都是
 * `Asia/Shanghai`，owner 时区也是上海。于是"浏览器 `new Date()` 算出的今天"与
 * "服务端 owner 今日"**恒等**——实现无论是取服务端日期还是取浏览器日期，
 * `toHaveValue(今天)` 都会通过，等于没测。
 *
 * 破法：把**浏览器**时钟拨到"真实时间的明天"，期望值由**测试进程**按 owner 时区独立算出。
 * 于是"服务端下发日期"仍等于今天 → 过；"客户端自己算日期"变成明天 → 红。
 *
 * 三条前提，别让后人当成普适写法：
 * 1. `page.clock.setFixedTime` 只改页面里的 `Date.now()` / `new Date()`，**不动定时器**
 *    （不要换成 `clock.install()`，它会接管 `setTimeout` / `requestAnimationFrame`，
 *    与 Next 的 RSC 水合打架），也不影响 Node 侧渲染。
 * 2. 加的是**整整 24 小时**，而 `Asia/Shanghai` 固定 `+08:00`、1991 年起无夏令时，
 *    所以本地日期必定恰好 +1 天，与运行时刻无关——这正是它比"换浏览器时区"可靠的地方
 *    （换时区只在一天中某个 UTC 窗口内让两边差一天，会变成"早上过、下午挂"的 flake）。
 *    **若 owner 时区将来改成有 DST 的（如 `America/New_York`），"+24h ⇒ 日期 +1 天"
 *    在切换日附近不成立（那天只有 23 或 25 小时），必须换写法。**
 * 3. `setFixedTime` 必须在 `goto` **之前**：学习日期是服务端渲染进 RSC payload 的，
 *    首次 HTML 就带着那个 `value`；`goto` 之后再拨时钟，之后没有任何客户端重算，
 *    断言无论如何都会过，绿得毫无意义。
 *
 * 光证明"显示值"还不够——真正伤用户的是**落库的日期**。所以保存后回到列表，还要断言
 * 这条记录的日期仍等于期望值：此时客户端时钟仍是"明天"，若提交路径上任何一处用客户端
 * 时间重算或兜底，落库就会是明天，这条必红。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const TZ = "Asia/Shanghai";

/** 运行期唯一后缀：同一临时库里多次运行也不会把两批数据混在一起。 */
const RUN_ID = Date.now().toString(36);
const GOAL_TITLE = `E2E 学习目标 ${RUN_ID}`;
const GOAL_SUBJECT = "数据库";
const SESSION_CONTENT = `复习 B+ 树与聚簇索引 ${RUN_ID}`;
const SESSION_MINUTES = 45;

/**
 * owner 时区下的"今天"，**由测试进程（Node）用真实时间算出**，与页面里的假时钟无关。
 *
 * 刻意做成函数而不是模块顶层常量：期望值要尽量贴近服务端渲染那一刻，跨零点运行时
 * 顶层常量会拿到上一次求值的日期（虽然概率极低，但成本同样极低）。
 */
function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** `YYYY-MM-DD` 加减天数（纯日期算术，不涉及时区）。 */
function shiftDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) + days * 86_400_000);
  const y = String(shifted.getUTCFullYear()).padStart(4, "0");
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * React 把事件处理器挂到 DOM 节点上即表示 hydration 完成。
 * 未 hydration 时点击 submit 会退化成原生 GET，dev 首次编译慢时尤其容易命中。
 */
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

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await waitForHydration(page);
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole("button", { name: /^登录$/ }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

/** 兼容"已初始化"与"未初始化"两种起点（不依赖别的 spec 先跑过）。 */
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
  await login(page);
}

/** 打开学习页并等 hydration（表单是客户端组件，未 hydrate 时点击不会发请求）。 */
async function gotoLearning(page: Page): Promise<void> {
  await page.goto("/learning");
  await waitForHydration(page);
}

/** 目标区（`<section aria-labelledby="learning-goals-heading">`）。 */
function goalsSection(page: Page): Locator {
  return page.locator('section[aria-labelledby="learning-goals-heading"]');
}

/**
 * 目标区里每个目标行的 id —— 从「记一条学习」链接的 `newSessionGoalId` 参数里取。
 *
 * 为什么不用标题（`li` 里第一个 `<p>`）：那绑的是 DOM 顺序与结构。谁把标题换成
 * `<h3>`、或在标题前插一个容器，就会静默退化成"全空串"，而两个空集合 `toEqual`
 * 仍然通过——又是一条假绿通道。
 *
 * 为什么这个键更稳：`learning/page.tsx` 的 `recordHref` 把 `newSessionGoalId=goal.id`
 * 编进链接，而 `GoalRow` 里这个 `<Link>` 在动作按钮的**条件分支之外**——归档行照样
 * 渲染。所以它既与状态无关，又顺带证明了「归档后快捷入口仍然可用」这件事本身。
 */
async function goalIds(page: Page): Promise<string[]> {
  const ids = await goalsSection(page)
    .locator("a[href*='newSessionGoalId=']")
    .evaluateAll((links) =>
      links.map((link) => {
        const href = link.getAttribute("href") ?? "";
        return /[?&]newSessionGoalId=([^&#]+)/.exec(href)?.[1] ?? "";
      }),
    );
  // 护栏：提取失效时会是空串。没有这一条，"两边一样空"也相等，护栏就是断言本身。
  expect(ids).not.toContain("");
  // 顺序不参与比较：详情排序由服务端决定，与本用例要证的"一行都没少"无关。
  return [...ids].sort();
}

/**
 * 按唯一标题定位一条目标行。
 * 目标区里只有目标 `<ul>`，所以任何 `li` 都是目标行；过滤词带运行期后缀，唯一。
 */
function goalRow(page: Page, title: string): Locator {
  return goalsSection(page).locator("li").filter({ hasText: title });
}

/**
 * 目标行 `<dl>` 里某个字段的值。
 *
 * 不用 `dd` 的序号：`<dl>` 里以后插一个字段，序号就错位、断言会指到隔壁。
 * 先按 `dt` 文本找到「术语」，再取它的下一个兄弟 `dd`。
 */
function statOf(row: Locator, term: string): Locator {
  return row.locator("dt", { hasText: term }).locator("xpath=following-sibling::dd[1]");
}

/** 学习记录的桌面表格（排除 DOM 里同样存在但被 `md:hidden` 隐藏的移动卡片 `ul`）。 */
function sessionTable(page: Page): Locator {
  return page.locator('section[aria-labelledby="learning-sessions-heading"] table');
}

/**
 * 按学习内容定位一条学习记录行（`tr`，`table` 内部）。
 *
 * 断言时**先 `toHaveCount(1)` 再 `toBeVisible()`**：`toContainText()` 对隐藏元素
 * 同样通过，只用它验"记录还在"会漏掉"记录在 DOM 里但用户看不见"；而
 * `toBeVisible()` 依赖 `table` 外层那个 `hidden md:block` —— 本文件的视口由
 * `playwright.config.ts` 钉在 1280×900，走的是可见的桌面分支。两条一起用：
 * 条数管"存在且唯一"（与视口无关），可见性管"用户真能看见"。
 */
function sessionRow(page: Page, content: string): Locator {
  return sessionTable(page).getByRole("row").filter({ hasText: content });
}

test("链路 10：建学习目标 → 开始 → 记一条学习 → 完成 → 归档后记录仍在、累计不变", async ({
  page,
}) => {
  await ensureOwner(page);

  // 1) 先把**浏览器**时钟拨到"真实时间的明天"（只影响页面里的 Date，不影响 RSC / Node）
  await page.clock.setFixedTime(new Date(Date.now() + 24 * 60 * 60 * 1000));
  // 2) 期望值由测试进程按 owner 时区独立算出：不是从页面里读的，也不用 toLocaleDateString
  const expectedToday = shanghaiToday();
  const expectedTomorrow = shiftDays(expectedToday, 1);

  await gotoLearning(page);

  // 3) 自检：直接钉"判别条件"本身——**客户端算出的 owner 今日必须等于明天**。
  //
  //    为什么不断言"钟偏了 24 小时"：那是代理指标。偏移改成 +36h 时 skew 仍然 >23h，
  //    自检照过，但日期会变成 +2 天、且随运行时刻漂移，正是要防的 flake；
  //    偏移 +23h30m 时又会"碰巧"常常对。下面两行同时排除"没拨开"与"拨过头"，
  //    而且用的是与正式断言同一个日期口径（owner 时区），不是在比毫秒。
  const clientOwnerToday = await page.evaluate(
    (timeZone) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    TZ,
  );
  // 这一行是"这条用例存在理由"的可执行文档：谁把偏移改回 +0，红的就是它，
  // 报错信息直接说明"时钟没被拨开，下面的日期断言不可证伪"。
  expect(clientOwnerToday).not.toBe(expectedToday);
  expect(clientOwnerToday).toBe(expectedTomorrow);

  // ---------------------------------------------------------------- 建目标
  await test.step("新建目标：标题与学科必填，初始状态为「未开始」", async () => {
    await page.getByLabel("目标标题").fill(GOAL_TITLE);
    await page.getByLabel("学科 / 主题").fill(GOAL_SUBJECT);
    await page.getByRole("button", { name: "创建目标", exact: true }).click();

    // 成功提示是 `role="status"`，用文案过滤，避免与筛选参数非法时的提示混在一起
    await expect(page.getByRole("status").filter({ hasText: "目标已创建" })).toBeVisible();

    const row = goalRow(page, GOAL_TITLE);
    await expect(row).toBeVisible();
    await expect(row.getByText("未开始", { exact: true })).toBeVisible();
    // 状态由系统管理：新建的行只能「开始 / 暂停 / 归档」，不能直接「完成」
    await expect(row.getByRole("button", { name: "开始", exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "完成", exact: true })).toHaveCount(0);

    // 新目标没有学习记录：累计与条数都是服务端聚合出来的 0，不是前端占位
    await expect(statOf(row, "累计时长")).toHaveText("0 分钟");
    await expect(statOf(row, "学习记录")).toHaveText("0 条");
  });

  // ------------------------------------------------- 未开始 → 进行中（状态机）
  await test.step("点「开始」迁移到「进行中」，可用动作随状态机变化", async () => {
    const row = goalRow(page, GOAL_TITLE);
    await row.getByRole("button", { name: "开始", exact: true }).click();

    // 徽章换成「进行中」；能点「完成」即证明服务端已接受 NOT_STARTED → IN_PROGRESS
    await expect(row.getByText("进行中", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "完成", exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "开始", exact: true })).toHaveCount(0);
  });

  // ------------------------------------------------------- 记一条学习（走快捷入口）
  await test.step("从目标行「记一条学习」进入表单，保存一条学习记录", async () => {
    const row = goalRow(page, GOAL_TITLE);
    await row.getByRole("link", { name: "记一条学习", exact: true }).click();
    // 快捷入口把目标 id 带进 URL 并锚到表单
    await expect(page).toHaveURL(/newSessionGoalId=.+#study-session-form$/);
    await waitForHydration(page);

    // 所属目标已预选成刚建的那个（不是默认的「不关联目标」）
    const selected = page.getByLabel("所属目标").locator("option", { hasText: GOAL_TITLE });
    await expect(selected).toHaveJSProperty("selected", true);

    // 学习日期默认值 = 服务端按 owner 时区算的今天。
    // 此刻浏览器时钟是"明天"：这条能过，就证明 value 来自服务端而不是客户端 Date。
    //
    // 用 `getByRole` 而不是 `getByLabel(..., { exact: true })`：`Field` 给必填字段渲染的
    // 星号是 `<label>` 内的 `<span aria-hidden>*</span>`，可访问名里被正确排除（ARIA 快照
    // 显示 `textbox "学习日期"`），但 `getByLabel` 的 exact 比对用的是 **label 的文本内容**
    // ——"学习日期*" ≠ "学习日期"，会匹配到 0 个元素。改用 role + 可访问名，既保留精确匹配，
    // 又不被装饰字符干扰。
    await expect(page.getByRole("textbox", { name: "学习日期", exact: true })).toHaveValue(
      expectedToday,
    );

    await page.getByLabel("时长（分钟）").fill(String(SESSION_MINUTES));
    await page.getByLabel("学习内容").fill(SESSION_CONTENT);
    await page.getByRole("button", { name: "保存学习记录", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "学习记录已添加" })).toBeVisible();
  });

  // ------------------------------------------- 回到干净的默认列表，确认累计已生效
  await test.step("记录落到列表且累计到目标上（服务端聚合，前端不重算）", async () => {
    await gotoLearning(page);

    const record = sessionRow(page, SESSION_CONTENT);
    await expect(record).toHaveCount(1);
    await expect(record).toBeVisible();
    await expect(record).toContainText(GOAL_TITLE);
    await expect(record).toContainText(`${SESSION_MINUTES} 分钟`);
    // 提交值也必须是服务端日期：客户端时钟此刻仍是"明天"，若提交路径上
    // 任何一处用客户端时间重算或兜底，落库与显示都会是明天，这条必红。
    await expect(record).toContainText(expectedToday);

    const row = goalRow(page, GOAL_TITLE);
    await expect(statOf(row, "累计时长")).toHaveText(`${SESSION_MINUTES} 分钟`);
    await expect(statOf(row, "学习记录")).toHaveText("1 条");
  });

  // ----------------------------------------------------------- 进行中 → 已完成
  await test.step("点「完成」迁移到「已完成」，累计时长与记录数不受状态影响", async () => {
    const row = goalRow(page, GOAL_TITLE);
    await row.getByRole("button", { name: "完成", exact: true }).click();

    await expect(row.getByText("已完成", { exact: true })).toBeVisible();
    // 已完成只能归档：其余动作按钮都应消失
    await expect(row.getByRole("button", { name: "归档", exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "开始", exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "暂停", exact: true })).toHaveCount(0);

    await expect(statOf(row, "累计时长")).toHaveText(`${SESSION_MINUTES} 分钟`);
    await expect(statOf(row, "学习记录")).toHaveText("1 条");
  });

  // ------------------------------------------------------------------ 归档
  await test.step("归档：默认列表仍能看到它，且变成终态（无任何动作按钮）", async () => {
    // 归档前先把「行数 + 标题集合 + 两个数值」都抓下来，归档后逐项比对，
    // 而不是重新猜一遍期望值（猜的话就只是重复实现，抓不到回归）
    const goalCountBefore = await goalsSection(page).locator("li").count();
    const idsBefore = await goalIds(page);
    // 顺带约束"每行都有且只有一个快捷入口链接"，否则 ids 会比行数少而集合比较照样过
    expect(idsBefore).toHaveLength(goalCountBefore);

    const row = goalRow(page, GOAL_TITLE);
    const durationBefore = (await statOf(row, "累计时长").innerText()).trim();
    const studyCountBefore = (await statOf(row, "学习记录").innerText()).trim();
    expect(durationBefore).toBe(`${SESSION_MINUTES} 分钟`);
    expect(studyCountBefore).toBe("1 条");

    await row.getByRole("button", { name: "归档", exact: true }).click();

    await expect(row.getByText("已归档", { exact: true })).toBeVisible();
    await expect(row.getByText("已归档，状态不再变更", { exact: true })).toBeVisible();
    // 终态：行里一个动作按钮都不剩（「记一条学习」是链接，不算按钮）
    await expect(row.getByRole("button")).toHaveCount(0);

    // 归档不是删除：默认列表（无 status 筛选）照样列出它，且一行都没少。
    // 用目标 id 集合比对（而不是标题），顺带证明归档行的快捷入口链接仍然在。
    await expect(goalsSection(page).locator("li")).toHaveCount(goalCountBefore);
    expect(await goalIds(page)).toEqual(idsBefore);

    // 累计时长 / 记录数与归档前一字不差
    await expect(statOf(row, "累计时长")).toHaveText(durationBefore);
    await expect(statOf(row, "学习记录")).toHaveText(studyCountBefore);
  });

  await test.step("归档后学习记录仍然可见、仍挂在目标上、时长未变", async () => {
    const record = sessionRow(page, SESSION_CONTENT);
    await expect(record).toHaveCount(1);
    await expect(record).toBeVisible();
    await expect(record).toContainText(GOAL_TITLE);
    await expect(record).toContainText(`${SESSION_MINUTES} 分钟`);
    await expect(record).toContainText(expectedToday);
  });
});

import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 1 工作闭环 E2E（phase1-design.md §8.3 的八条链路）。
 *
 * 三条约定：
 * 1. **串行**：同一临时库、同一份 owner，链路之间共享数据（项目 → 任务 → 里程碑 → RAID → 日志 → 首页）；
 * 2. **可独立起步**：`auth.spec.ts` 可能先跑（库已初始化）也可能后跑，所以每个用例自己
 *    调 `ensureOwner()`：先探 `/`，未初始化就建号，已初始化就登录；
 * 3. **只断言用户可见的事实**：不 mock、不直连 DB、不降低断言强度。
 *
 * 选择器优先 role / label / 可见文本，不依赖易变的 class；日期一律用上海时区算，
 * 与 `playwright.config.ts` 的 `timezoneId: "Asia/Shanghai"` 一致。
 */
test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const TZ = "Asia/Shanghai";

/** 运行期共享的数据名（串行链路里后一条会引用前一条造出来的实体）。 */
const DATA = {
  projectName: `E2E 交付项目`,
  projectCode: "E2E-DELIVERY",
  clientName: "验收客户",
  parentTask: "准备验收材料",
  childTask: "整理验收附件",
  overdueTask: "昨天该完成的复盘",
  milestoneName: "E2E 里程碑：联调完成",
  /** 链路 3 会把上面的里程碑标记为达成（不再属于「近期」），链路 6 另造一条未达成。 */
  demoMilestone: "E2E 里程碑：验收演示",
  riskTitle: "E2E 风险：第三方接口延期",
  issueTitle: "E2E 问题：测试环境不稳定",
  logText: "和客户过了一遍验收清单，确认下周开始联调。",
  captureText: "手机里记一条：周四下午三点和客户对齐范围。",
  /** 链路 9 专用：这条记录会被真的删掉，不要复用链路 7 那条。 */
  deletableCapture: "记一条待删除的临时想法：验收前清理收件箱。",
};

/** 上海时区的今天（服务端按 owner 时区解释日期，这条必须对齐）。 */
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

const TODAY = shanghaiToday();
const YESTERDAY = shiftDays(TODAY, -1);
const NEXT_WEEK = shiftDays(TODAY, 7);
const NEXT_WEEK_LATER = shiftDays(TODAY, 10);
const IN_THREE_DAYS = shiftDays(TODAY, 3);

/**
 * React 把事件处理器挂到 DOM 节点上即表示 hydration 完成。
 * 未 hydration 时点击 submit 会退化成原生 GET，dev 首次编译慢时尤其容易命中。
 */
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const element = document.querySelector("button");
      return element !== null && Object.keys(element).some((key) => key.startsWith("__reactProps$"));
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

/** 兼容"已初始化"与"未初始化"两种起点。 */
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

/** 打开页面右上角 `<details>` 里的新建表单。 */
async function openCreateForm(page: Page, summaryText: string): Promise<void> {
  await page.locator("summary").filter({ hasText: summaryText }).first().click();
}

/**
 * 收起新建表单。
 *
 * 表单是 `absolute` 浮层（右侧对齐），展开时会盖住表格最右侧的「操作」列，
 * 挡住行内的下拉/按钮点击；建完就收起，避免误点被浮层截获。
 */
async function closeCreateForm(page: Page, summaryText: string): Promise<void> {
  await page.locator("summary").filter({ hasText: summaryText }).first().click();
}

/** 表格行定位：桌面表格里按可见文本找 `tr`。 */
function rowOf(page: Page, text: string) {
  return page.getByRole("row").filter({ hasText: text });
}

/**
 * 移动卡片定位：`DataTable` 在小屏用 `<ul><li>` 渲染，桌面表格同时存在于 DOM 但被隐藏。
 * 返回可见的那张卡片。
 */
function cardOf(page: Page, text: string) {
  return page.locator("li").filter({ hasText: text }).first();
}

test("链路 1：登录 → 新建项目 → 项目列表出现", async ({ page }) => {
  await ensureOwner(page);

  await page.goto("/work/projects");
  await openCreateForm(page, "新建项目");
  await page.getByLabel("项目名称").fill(DATA.projectName);
  await page.getByLabel("项目代号").fill(DATA.projectCode);
  await page.getByLabel("客户名称").fill(DATA.clientName);
  await page.getByRole("button", { name: "创建项目" }).click();

  await expect(page.getByText("项目已创建")).toBeVisible();
  // 收起浮层，避免它盖住列表
  await closeCreateForm(page, "新建项目");

  await expect(page.getByRole("link", { name: DATA.projectName })).toBeVisible();
  await expect(rowOf(page, DATA.projectName)).toContainText(DATA.clientName);
});

test("链路 2：项目下建任务与子任务，IN_PROGRESS → DONE 并显示完成时间", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/work/tasks");

  // 父任务：设截止日 = 今天
  await openCreateForm(page, "新建任务");
  await page.getByLabel("任务标题").fill(DATA.parentTask);
  await page.getByLabel("截止日期").fill(TODAY);
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByRole("button", { name: "创建任务" }).click();
  await expect(page.getByText("任务已创建")).toBeVisible();
  await expect(rowOf(page, DATA.parentTask)).toBeVisible();

  // 子任务：父任务 = 上面那条
  await page.getByLabel("任务标题").fill(DATA.childTask);
  await page.getByLabel("截止日期").fill(TODAY);
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByLabel("父任务").selectOption({ label: DATA.parentTask });
  await page.getByRole("button", { name: "创建任务" }).click();
  await expect(page.getByText("任务已创建").last()).toBeVisible();
  await closeCreateForm(page, "新建任务");

  // 子任务在父任务下方缩进，并带文字标识「子任务」
  const childRow = rowOf(page, DATA.childTask);
  await expect(childRow).toBeVisible();
  await expect(childRow.getByText("子任务", { exact: false })).toBeVisible();

  // 状态机：TODO → IN_PROGRESS → DONE
  // DataTable 同时渲染桌面表格与移动卡片，两者的 select 同名 → 用 .first()（DOM 顺序里表格在前）
  const parentStatus = page.getByLabel(`更改任务 ${DATA.parentTask} 的状态`).first();
  await parentStatus.selectOption("IN_PROGRESS");
  await expect(page.getByLabel(`更改任务 ${DATA.parentTask} 的状态`).first()).toHaveValue(
    "IN_PROGRESS",
  );

  await page.getByLabel(`更改任务 ${DATA.parentTask} 的状态`).first().selectOption("DONE");
  await expect(page.getByLabel(`更改任务 ${DATA.parentTask} 的状态`).first()).toHaveValue("DONE");
  // 完成时间由服务端写 completedAt，前端只显示（不是客户端猜的时间）
  await expect(rowOf(page, DATA.parentTask)).toContainText("完成于");
});

test("链路 3：里程碑三日期独立，改预测不动计划", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/work/milestones");

  await openCreateForm(page, "新建里程碑");
  await page.getByLabel("里程碑名称").fill(DATA.milestoneName);
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByLabel("计划日期").fill(NEXT_WEEK);
  await page.getByLabel("预测日期").fill(NEXT_WEEK_LATER);
  await page.getByRole("button", { name: "创建里程碑" }).click();
  await expect(page.getByText("里程碑已创建")).toBeVisible();
  await closeCreateForm(page, "新建里程碑");

  // 三列同屏
  await expect(page.getByRole("columnheader", { name: "计划" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "预测" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "实际" })).toBeVisible();
  await expect(rowOf(page, DATA.milestoneName)).toContainText(NEXT_WEEK);
  await expect(rowOf(page, DATA.milestoneName)).toContainText(NEXT_WEEK_LATER);

  // 改预测：只动预测，计划必须原值不动
  const row = rowOf(page, DATA.milestoneName);
  await row.locator("summary").filter({ hasText: "调整 / 达成" }).click();
  const movedForecast = shiftDays(NEXT_WEEK_LATER, 2);
  await row.getByLabel("预测日期").fill(movedForecast);
  await row.getByRole("button", { name: "保存预测" }).click();
  await expect(page.getByText("预测日期已更新，计划日期未变")).toBeVisible();

  await expect(rowOf(page, DATA.milestoneName)).toContainText(NEXT_WEEK);
  await expect(rowOf(page, DATA.milestoneName)).toContainText(movedForecast);

  // 标记达成后三日期各有独立值
  const achievedRow = rowOf(page, DATA.milestoneName);
  await achievedRow.getByLabel("实际完成日").fill(shiftDays(TODAY, 2));
  await achievedRow.getByRole("button", { name: "标记达成" }).click();
  await expect(page.getByText("已标记为达成")).toBeVisible();
  await expect(rowOf(page, DATA.milestoneName)).toContainText(shiftDays(TODAY, 2));
});

test("链路 4：RAID 四类可建；RISK 显示评分与依据，非 RISK 显示 —；关闭必填说明", async ({
  page,
}) => {
  await ensureOwner(page);
  await page.goto("/work/raid");

  // RISK：严重 × 高 + 人工评分 8 → 最终分 8（HIGH 档），依据注明人工调整
  // 注意：筛选栏里也有「类型 / 严重度」，同名标签取 DOM 中靠前的表单控件（.first()）
  await openCreateForm(page, "新建 RAID");
  await page.getByLabel("类型").first().selectOption({ label: "风险" });
  await page.getByLabel("标题").fill(DATA.riskTitle);
  await page.getByLabel("关联项目").selectOption({ label: DATA.projectName });
  await page.getByLabel("严重度").first().selectOption({ label: "严重" });
  await page.getByLabel("可能性").selectOption({ label: "高" });
  await page.getByLabel("人工评分（可选，1–12）").fill("8");
  await page.getByRole("button", { name: "创建 RAID" }).click();
  await expect(page.getByRole("status").filter({ hasText: "RAID 记录已创建" })).toBeVisible();
  await closeCreateForm(page, "新建 RAID");

  const riskRow = rowOf(page, DATA.riskTitle);
  await expect(riskRow).toContainText("8");
  await expect(riskRow).toContainText("依据");
  await riskRow.locator("summary").filter({ hasText: "依据" }).click();
  await expect(riskRow.getByText(/人工调整 8/)).toBeVisible();

  // 非 RISK：没有评分模型，评分列只能是 —
  await openCreateForm(page, "新建 RAID");
  await page.getByLabel("类型").first().selectOption({ label: "问题" });
  await page.getByLabel("标题").fill(DATA.issueTitle);
  await page.getByLabel("关联项目").selectOption({ label: DATA.projectName });
  await page.getByRole("button", { name: "创建 RAID" }).click();
  await expect(page.getByRole("status").filter({ hasText: "RAID 记录已创建" })).toBeVisible();
  await closeCreateForm(page, "新建 RAID");
  await expect(rowOf(page, DATA.issueTitle)).toContainText("—");

  // 关闭必须写说明
  const closeTarget = rowOf(page, DATA.riskTitle);
  await closeTarget.locator("summary").filter({ hasText: "调整 / 关闭" }).click();
  await closeTarget.getByLabel("关闭说明").fill("已与供应商确认交付日期，风险降级");
  await closeTarget.getByRole("button", { name: "关闭 RAID" }).click();
  // 「已关闭」同时出现在状态徽章、筛选下拉与提示里 → 只认行内提示（role=status）
  await expect(page.getByRole("status").filter({ hasText: "已关闭" })).toBeVisible();
  await expect(rowOf(page, DATA.riskTitle)).toContainText("已关闭");
});

test("链路 5：工作日志可建，并按日期区间筛选", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/work/work-logs");

  // 新建入口的 summary 文案是「记录工作」（不是「新建工作日志」）
  await openCreateForm(page, "记录工作");
  await page.getByLabel("日志原文").fill(DATA.logText);
  await page.getByLabel("发生日期").fill(TODAY);
  // 表单与筛选栏都有「分类」→ 取 DOM 中靠前的表单控件
  await page.getByLabel("分类").first().selectOption({ label: "会议" });
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByRole("button", { name: "保存日志" }).click();
  await expect(page.getByRole("status").filter({ hasText: "工作日志已保存" })).toBeVisible();
  await closeCreateForm(page, "记录工作");
  await expect(rowOf(page, DATA.logText)).toBeVisible();

  // 区间包含今天 → 可见
  await page.getByLabel("开始日期").fill(TODAY);
  await page.getByLabel("结束日期").fill(TODAY);
  await page.getByRole("button", { name: "筛选" }).click();
  await expect(page.getByRole("row").filter({ hasText: DATA.logText })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`fromLocalDate=${TODAY}`));

  // 区间排除今天（只看昨天）→ 不可见
  await page.getByLabel("开始日期").fill(YESTERDAY);
  await page.getByLabel("结束日期").fill(YESTERDAY);
  await page.getByRole("button", { name: "筛选" }).click();
  await expect(page.getByRole("row").filter({ hasText: DATA.logText })).toHaveCount(0);
});

test("链路 6：首页五个分区显示真实条目；空分区显示「暂无记录」且无评分/进度", async ({ page }) => {
  await ensureOwner(page);

  // 先看一次"还有空分区"的状态：此刻逾期分区为空 → 必须显示「暂无记录」
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /今日任务/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /逾期任务/ })).toBeVisible();
  await expect(page.getByText("暂无记录").first()).toBeVisible();

  // 造一条逾期任务（截止 = 昨天）
  await page.goto("/work/tasks");
  await openCreateForm(page, "新建任务");
  await page.getByLabel("任务标题").fill(DATA.overdueTask);
  await page.getByLabel("截止日期").fill(YESTERDAY);
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByRole("button", { name: "创建任务" }).click();
  await expect(page.getByRole("status").filter({ hasText: "任务已创建" })).toBeVisible();
  await closeCreateForm(page, "新建任务");

  // 近期的未达成里程碑：链路 3 那条已被标记达成，不再属于「近期」，另造一条（今天 +3 天）
  await page.goto("/work/milestones");
  await openCreateForm(page, "新建里程碑");
  await page.getByLabel("里程碑名称").fill(DATA.demoMilestone);
  await page.getByLabel("所属项目").selectOption({ label: DATA.projectName });
  await page.getByLabel("计划日期").fill(IN_THREE_DAYS);
  await page.getByRole("button", { name: "创建里程碑" }).click();
  await expect(page.getByRole("status").filter({ hasText: "里程碑已创建" })).toBeVisible();
  await closeCreateForm(page, "新建里程碑");

  // 五个分区各自出现对应条目
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /今日任务/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /逾期任务/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /近期里程碑/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /需关注 RAID/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /最近工作日志/ })).toBeVisible();

  // 今日任务：子任务是 TODO 且今天到期（父任务已 DONE，终态不进今日）
  await expect(page.getByRole("link", { name: new RegExp(DATA.childTask) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(DATA.overdueTask) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(DATA.demoMilestone) })).toBeVisible();
  // 需关注 RAID：链路 4 的「问题」未关闭且没有责任方
  await expect(page.getByRole("link", { name: new RegExp(DATA.issueTitle) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(DATA.logText.slice(0, 12)) })).toBeVisible();

  // 需关注 RAID 必须说明原因（无责任方 / 高风险 / 目标日已过）
  await expect(page.getByText("无责任方").first()).toBeVisible();

  // 硬约束：没有任何评分、健康度、完成率、进度
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toContain("完成率");
  expect(bodyText).not.toContain("健康分");
  expect(bodyText).not.toContain("进度条");
  expect(bodyText).not.toMatch(/\d+\s*分/);
});

test("链路 7：390px 快速记录 → 收件箱 → 转成工作日志 → 原文可追溯", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ensureOwner(page);

  // 手机视口记一条
  await page.goto("/capture");
  await page.getByLabel("原文").fill(DATA.captureText);
  await page.getByLabel("领域").selectOption({ label: "工作" });
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();

  // 收件箱可见（桌面表格与移动卡片同时存在 → 只认可见的卡片）
  await page.goto("/inbox");
  const captureCard = cardOf(page, DATA.captureText);
  await expect(captureCard).toBeVisible();

  // 手工转换：打开对话框 → 转成工作日志
  await captureCard.getByRole("button", { name: "转换" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("原文（只读）")).toBeVisible();
  await expect(dialog.getByText(DATA.captureText).first()).toBeVisible();
  await dialog.getByLabel("日志内容").fill(DATA.captureText);
  await dialog.getByRole("button", { name: "转为工作日志" }).click();
  await expect(dialog).toBeHidden();

  // 目标日志可见，并带「来自快速记录」来源标识
  await page.goto("/work/work-logs");
  const convertedCard = cardOf(page, DATA.captureText);
  await expect(convertedCard).toBeVisible();
  const sourceLink = convertedCard.getByRole("link", { name: "来自快速记录" });
  await expect(sourceLink).toBeVisible();

  // 顺着来源链接回到收件箱，原文仍在（可追溯）
  await sourceLink.click();
  await expect(page).toHaveURL(/\/inbox/);
  await expect(cardOf(page, DATA.captureText)).toBeVisible();
});

test("链路 8：360/390/430px 下核心页面无横向溢出，可点元素 ≥44px", async ({ page }) => {
  await ensureOwner(page);

  const paths = [
    "/dashboard",
    "/capture",
    "/inbox",
    "/work/projects",
    "/work/tasks",
    "/work/milestones",
    "/work/raid",
    "/work/work-logs",
  ];
  const viewports = [360, 390, 430];

  for (const width of viewports) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of paths) {
      await page.goto(path);
      const metrics = await page.evaluate(() => {
        const root = document.documentElement;
        const tooSmall: string[] = [];
        for (const element of Array.from(
          document.querySelectorAll("a[href], button, summary"),
        )) {
          const rect = element.getBoundingClientRect();
          // 只检查渲染出来的元素（display:none 的 details 内容会被跳过）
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

      expect(metrics.scrollWidth, `${path} @${width}px 出现横向溢出`).toBeLessThanOrEqual(
        metrics.clientWidth,
      );
      expect(metrics.tooSmall, `${path} @${width}px 存在小于 44px 的可点元素`).toEqual([]);
    }
  }
});

test("链路 9：删除快速记录需二次确认——取消不删，确认后记录消失", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ensureOwner(page);

  // 造一条专用记录（链路 7 那条要留着做来源追溯）
  await page.goto("/capture");
  await page.getByLabel("原文").fill(DATA.deletableCapture);
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();

  await page.goto("/inbox");
  await expect(cardOf(page, DATA.deletableCapture)).toBeVisible();

  // 取消：确认框关掉，记录与原文都还在
  await cardOf(page, DATA.deletableCapture).getByRole("button", { name: "删除" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "删除这条快速记录？" })).toBeVisible();
  await expect(dialog.getByText(DATA.deletableCapture)).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();
  await expect(cardOf(page, DATA.deletableCapture)).toBeVisible();

  // 确认：记录消失
  await cardOf(page, DATA.deletableCapture).getByRole("button", { name: "删除" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "确认删除" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("li").filter({ hasText: DATA.deletableCapture })).toHaveCount(0);
});

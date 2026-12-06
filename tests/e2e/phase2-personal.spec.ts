import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Phase 2 个人域闭环 E2E（T33，phase2-design.md §7 T33 的 8 条链路）。
 *
 * 一条链路只钉一件事：健身 → 身体指标 → 学习 → 时间线 → 日复盘 → 周复盘 → 响应式；
 * 外加一条 0999 年下限抽查（`fd68818` 改过共享校验层，T30 验证轮未覆盖）。
 *
 * 断言口径：
 * - 数值从页面读，但期望值来自本文件独立计算（总容量 = Σ 重量 × 次数）；
 * - 复用其他 spec 的共享库时（`workers: 1`，同一次运行共用一个临时库），
 *   学习时长这类"别的 spec 也会写"的数字只断言下界，训练次数/日志这类本文件独占的才断言精确值；
 * - 选择器优先 role / label，表格断言一律先收窄到 `table`，避免移动卡片同文本双命中。
 */

test.describe.configure({ mode: "serial" });

const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const TZ = "Asia/Shanghai";

/** 运行期唯一后缀：同一临时库里多次运行也不会撞名。 */
const RUN_ID = Date.now().toString(36);

const PROJECT_NAME = `E2E 个人域项目 ${RUN_ID}`;
const TASK_TITLE = `E2E 时间线任务 ${RUN_ID}`;
const LOG_TEXT = `E2E 时间线日志 ${RUN_ID}`;
const STUDY_GOAL = `E2E 健身学习目标 ${RUN_ID}`;
const STUDY_CONTENT = `E2E 学习内容 ${RUN_ID}`;
const STUDY_MINUTES = 30;
const WORKOUT_MINUTES = 45;
const WEIGHT_VALUE = "70.5";

/** 训练动作：2 个动作 × 3 组，总容量 = 60×5×3 + 40×8×3 = 1860。 */
const EXERCISES = [
  { name: `深蹲-${RUN_ID}`, weight: "60", reps: "5" },
  { name: `卧推-${RUN_ID}`, weight: "40", reps: "8" },
] as const;
const SETS_PER_EXERCISE = 3;
const EXPECTED_VOLUME = "1860 kg·次";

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
const YESTERDAY = shiftDays(TODAY, -1);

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

/** 打开页面右上角 `<details>` 里的新建表单。 */
async function openCreateForm(page: Page, summaryText: string): Promise<void> {
  await page.locator("summary").filter({ hasText: summaryText }).first().click();
}

async function closeCreateForm(page: Page, summaryText: string): Promise<void> {
  await page.locator("summary").filter({ hasText: summaryText }).first().click();
}

/** 桌面表格行（`tr`）；只在 1280 视口下使用。 */
function rowOf(page: Page, text: string): Locator {
  return page.getByRole("row").filter({ hasText: text });
}

/** 事实统计里某一行 `dd`（按 `dt` 文本找下一个兄弟，不靠序号）。 */
function factValue(page: Page, label: string): Locator {
  return page
    .getByRole("region", { name: "事实统计" })
    .locator("dt", { hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");
}

/** 周复盘事实统计是表格：按 rowheader 找同一行的数值单元格。 */
function weeklyFactValue(page: Page, label: string): Locator {
  return page
    .getByRole("region", { name: "事实统计" })
    .getByRole("rowheader", { name: label, exact: true })
    .locator("xpath=following-sibling::td[1]");
}

/** `45 分钟` / `1 小时 15 分` / `2 小时` → 分钟数。 */
function parseMinutes(text: string): number {
  const hours = /(\d+)\s*小时/.exec(text)?.[1];
  const minutes = /(\d+)\s*分/.exec(text)?.[1];
  return Number(hours ?? 0) * 60 + Number(minutes ?? 0);
}

/** 添加一组并填动作 / 重量 / 次数。`index` 从 0 开始。 */
async function fillSet(
  page: Page,
  index: number,
  exerciseName: string,
  weight: string,
  reps: string,
): Promise<void> {
  const fieldset = page.locator("fieldset").filter({ hasText: `第 ${index + 1} 组` }).first();
  await fieldset.getByLabel("动作名称").fill(exerciseName);
  await fieldset.getByLabel("重量").fill(weight);
  await fieldset.getByLabel("次数").fill(reps);
}

test("T33-1 导航开放：健身 / 学习 / 复盘 / 时间线都是可达真链接", async ({ page }) => {
  await ensureOwner(page);

  const targets: ReadonlyArray<[string, string, string]> = [
    ["健身", "/fitness", "健身"],
    ["学习", "/learning", "学习"],
    ["复盘", "/review", "复盘"],
    ["时间线", "/timeline", "时间线"],
  ];

  for (const [label, href, heading] of targets) {
    const sidebar = page.getByRole("navigation", { name: "主导航" });
    await sidebar.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(
      page.getByRole("main").getByRole("heading", { name: heading, level: 1 }),
    ).toBeVisible();
    await page.goto("/dashboard");
  }
});

test("T33-2 新建训练（2 动作 × 3 组）→ 列表出现，组数 / 时长 / 总容量正确", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/fitness");
  await waitForHydration(page);

  await expect(page.getByLabel("训练日期")).toHaveValue(TODAY);
  await page.getByLabel("时长（分钟）").fill(String(WORKOUT_MINUTES));

  // 初始 1 组；补到 6 组
  for (let index = 0; index < EXERCISES.length * SETS_PER_EXERCISE - 1; index += 1) {
    await page.getByRole("button", { name: "+ 添加动作组" }).click();
  }
  for (let index = 0; index < EXERCISES.length * SETS_PER_EXERCISE; index += 1) {
    const exercise = EXERCISES[Math.floor(index / SETS_PER_EXERCISE)];
    if (exercise === undefined) {
      throw new Error("动作配置错误");
    }
    await fillSet(page, index, exercise.name, exercise.weight, exercise.reps);
  }

  await page.getByRole("button", { name: "创建训练", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "训练已创建" })).toBeVisible();

  const todayRow = rowOf(page, TODAY);
  await expect(todayRow).toHaveCount(1);
  await expect(todayRow).toContainText(`${WORKOUT_MINUTES} 分钟`);
  await expect(todayRow).toContainText("6 组");
  await expect(todayRow).toContainText(EXPECTED_VOLUME);
});

test("T33-3 复制该训练到昨天：昨天多一条，原记录不变", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/fitness");
  await waitForHydration(page);

  const todayRowBefore = await rowOf(page, TODAY).innerText();

  await page.getByLabel(`复制 ${TODAY} 的训练`).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("复制的目标日期").fill(YESTERDAY);
  await dialog.getByRole("button", { name: "确认复制" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const yesterdayRow = rowOf(page, YESTERDAY);
  await expect(yesterdayRow).toHaveCount(1);
  await expect(yesterdayRow).toContainText(`${WORKOUT_MINUTES} 分钟`);
  await expect(yesterdayRow).toContainText("6 组");
  await expect(yesterdayRow).toContainText(EXPECTED_VOLUME);

  // 原记录一字不差
  await expect(rowOf(page, TODAY)).toHaveCount(1);
  expect(await rowOf(page, TODAY).innerText()).toBe(todayRowBefore);
});

test("T33-4 身体指标录体重 → 列表与趋势图都出现该点", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/fitness/metrics");
  await waitForHydration(page);

  await page.getByLabel("数值").fill(WEIGHT_VALUE);
  await page.getByRole("button", { name: "记录指标", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已记录" })).toBeVisible();

  await page.reload();
  const row = rowOf(page, `${WEIGHT_VALUE} kg`);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(TODAY);
  await expect(row.getByText("体重", { exact: true })).toBeVisible();

  // 趋势图是原生 SVG，数据点数量必须 ≥1（此时必然是刚录的这一条）
  await expect(page.getByRole("img", { name: /趋势图，共 [1-9]\d* 个数据点/ })).toBeVisible();
});

test("T33-5 建学习目标 → 记 30 分钟 → 目标累计 30 分钟", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/learning");
  await waitForHydration(page);

  const goals = page.locator('section[aria-labelledby="learning-goals-heading"]');
  await page.getByLabel("目标标题").fill(STUDY_GOAL);
  await page.getByLabel("学科 / 主题").fill("健身与恢复");
  await page.getByRole("button", { name: "创建目标", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "目标已创建" })).toBeVisible();

  const row = goals.locator("li").filter({ hasText: STUDY_GOAL });
  await row.getByRole("button", { name: "开始", exact: true }).click();
  await expect(row.getByText("进行中", { exact: true })).toBeVisible();

  await row.getByRole("link", { name: "记一条学习", exact: true }).click();
  // 带 `newSessionGoalId` 的软导航会按新 key 重挂载表单；先等预选目标真正落到
  // 下拉框，否则在旧实例上填写会被随后的重挂载清空（原生 required 会拦住提交）。
  await expect(page).toHaveURL(/newSessionGoalId=/);
  const goalSelect = page.getByLabel("所属目标");
  await expect(goalSelect.locator("option:checked")).toHaveText(STUDY_GOAL);
  await waitForHydration(page);

  const durationInput = page.getByLabel("时长（分钟）");
  const contentInput = page.getByLabel("学习内容");
  await durationInput.fill(String(STUDY_MINUTES));
  await contentInput.fill(STUDY_CONTENT);
  await expect(durationInput).toHaveValue(String(STUDY_MINUTES));
  await expect(contentInput).toHaveValue(STUDY_CONTENT);
  await page.getByRole("button", { name: "保存学习记录", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "学习记录已添加" })).toBeVisible();

  await page.goto("/learning");
  const reloaded = goals.locator("li").filter({ hasText: STUDY_GOAL });
  const duration = reloaded
    .locator("dt", { hasText: /^累计时长$/ })
    .locator("xpath=following-sibling::dd[1]");
  await expect(duration).toHaveText(`${STUDY_MINUTES} 分钟`);
});

test("T33-6 时间线今天出现训练、学习、任务、工作日志四类条目", async ({ page }) => {
  await ensureOwner(page);

  // 任务与日志今天各造一条（项目用于任务归属与日志副标题）
  await page.goto("/work/projects");
  await openCreateForm(page, "新建项目");
  await page.getByLabel("项目名称").fill(PROJECT_NAME);
  await page.getByRole("button", { name: "创建项目" }).click();
  await expect(page.getByText("项目已创建")).toBeVisible();
  await closeCreateForm(page, "新建项目");

  await page.goto("/work/tasks");
  await openCreateForm(page, "新建任务");
  await page.getByLabel("任务标题").fill(TASK_TITLE);
  await page.getByLabel("截止日期").fill(TODAY);
  await page.getByLabel("所属项目").selectOption({ label: PROJECT_NAME });
  await page.getByRole("button", { name: "创建任务" }).click();
  await expect(page.getByText("任务已创建")).toBeVisible();
  await closeCreateForm(page, "新建任务");

  await page.goto("/work/work-logs");
  await openCreateForm(page, "记录工作");
  // 共享库到这一步时表里已有别的 spec 留下的行内编辑表单（同样叫「日志原文」），
  // 必须收窄到右上角「记录工作」的 details。
  const recordWorkForm = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: "记录工作" }) })
    .first();
  await recordWorkForm.getByLabel("日志原文").fill(LOG_TEXT);
  await recordWorkForm.getByLabel("发生日期").fill(TODAY);
  await recordWorkForm.getByRole("button", { name: "保存日志" }).click();
  await expect(page.getByRole("status").filter({ hasText: "工作日志已保存" })).toBeVisible();
  await closeCreateForm(page, "记录工作");

  // 时间线默认最近 14 天，今天必然有一节
  await page.goto("/timeline");
  const todaySection = page.locator(`section[aria-labelledby="timeline-day-${TODAY}"]`);
  await expect(todaySection).toBeVisible();

  await expect(todaySection.getByText("力量", { exact: true }).first()).toBeVisible();
  await expect(todaySection.getByText("训练", { exact: true }).first()).toBeVisible();
  await expect(todaySection.getByText(STUDY_CONTENT, { exact: true })).toBeVisible();
  await expect(todaySection.getByText("学习", { exact: true }).first()).toBeVisible();
  await expect(todaySection.getByText(TASK_TITLE, { exact: true })).toBeVisible();
  await expect(todaySection.getByText("任务", { exact: true }).first()).toBeVisible();
  await expect(todaySection.getByText(LOG_TEXT, { exact: true })).toBeVisible();
  await expect(todaySection.getByText("工作日志", { exact: true }).first()).toBeVisible();
});

test("T33-7 日复盘：事实统计含今日训练 1 次 / 学习 ≥30 分钟 → 保存后刷新仍在", async ({ page }) => {
  await ensureOwner(page);

  // 从导航入口进复盘，顺带验证 /review 有两个入口
  await page.goto("/review");
  await expect(page.getByRole("link", { name: "日复盘" })).toBeVisible();
  await expect(page.getByRole("link", { name: "周复盘" })).toBeVisible();
  await page.getByRole("link", { name: "日复盘" }).click();
  await expect(page).toHaveURL(/\/review\/daily$/);
  await waitForHydration(page);

  await expect(factValue(page, "训练次数")).toHaveText("1 次");
  expect(parseMinutes(await factValue(page, "学习时长").innerText())).toBeGreaterThanOrEqual(
    STUDY_MINUTES,
  );

  const factsBefore = await page.getByRole("region", { name: "事实统计" }).innerText();

  const highlights = `E2E 复盘亮点 ${RUN_ID}`;
  await page.getByLabel("今日亮点").fill(highlights);
  await page.getByRole("button", { name: /^保存$/, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();

  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("今日亮点")).toHaveValue(highlights);
  // 复盘正文不影响事实统计
  expect(await page.getByRole("region", { name: "事实统计" }).innerText()).toBe(factsBefore);
});

test("T33-8 周复盘：事实统计含本周训练次数与学习时长 → 保存成功", async ({ page }) => {
  await ensureOwner(page);
  await page.goto("/review/weekly");
  await waitForHydration(page);

  const workoutCount = await weeklyFactValue(page, "训练次数").innerText();
  expect(Number(/(\d+)/.exec(workoutCount)?.[1] ?? 0)).toBeGreaterThanOrEqual(1);
  expect(parseMinutes(await weeklyFactValue(page, "学习时长").innerText())).toBeGreaterThanOrEqual(
    STUDY_MINUTES,
  );

  const finalText = `E2E 周复盘 ${RUN_ID}`;
  await page.getByLabel("下周重点").fill(finalText);
  await page.getByRole("button", { name: /^保存$/, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();

  await page.reload();
  await waitForHydration(page);
  await expect(page.getByLabel("下周重点")).toHaveValue(finalText);
});

test("T33-9 0999 年下限：API 400，页面降级到默认区间并提示，不白屏", async ({ page }) => {
  await ensureOwner(page);

  const response = await page.request.get("/api/timeline?fromLocalDate=0999-01-01");
  expect(response.status()).toBe(400);
  const payload = (await response.json()) as { code: string };
  expect(payload.code).toBe("VALIDATION_FAILED");

  await page.goto("/timeline?fromLocalDate=0999-01-01");
  await expect(
    page.getByRole("status").filter({ hasText: "筛选条件不合法" }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: "时间线", level: 1 })).toBeVisible();
});

test("T33-10 360/390/430px × 6 个新页面无横向溢出、可点元素 ≥44px", async ({ page }) => {
  await ensureOwner(page);

  const paths = [
    "/fitness",
    "/fitness/metrics",
    "/learning",
    "/timeline",
    "/review/daily",
    "/review/weekly",
  ];

  for (const width of [360, 390, 430]) {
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

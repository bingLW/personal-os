import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { evaluateImport } from "@/modules/import/preview";
import { readJsonBodyWithLimit } from "@/lib/api/request";

const ISO = "2026-12-06T02:03:04.000Z";

function emptyData() {
  return {
    owner: null,
    projects: [],
    quickCaptures: [],
    tasks: [],
    milestones: [],
    raidItems: [],
    workLogs: [],
    exercises: [],
    workoutSessions: [],
    exerciseSets: [],
    bodyMetrics: [],
    learningGoals: [],
    studySessions: [],
    dailyReviews: [],
    weeklyReviews: [],
  };
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    format: "personal-os-export",
    version: 1,
    exportedAt: ISO,
    appVersion: "0.1.0",
    timezone: "Asia/Shanghai",
    data: { ...emptyData(), ...overrides },
  };
}

function project(id: string, code: string | null = null) {
  return {
    id,
    code,
    name: `项目 ${id}`,
    clientName: null,
    description: null,
    phase: "PRE_SALES",
    status: "NOT_STARTED",
    plannedStartAt: null,
    plannedEndAt: null,
    actualStartAt: null,
    actualEndAt: null,
    healthNote: null,
    archivedAt: null,
    createdAt: ISO,
    updatedAt: ISO,
  };
}

function task(id: string, parentTaskId: string | null = null) {
  return {
    id,
    projectId: null,
    parentTaskId,
    title: `任务 ${id}`,
    description: null,
    status: "TODO",
    priority: "MEDIUM",
    assigneeLabel: null,
    plannedStartAt: null,
    dueAt: null,
    completedAt: null,
    estimateMinutes: null,
    actualMinutes: null,
    tagsJson: null,
    sourceCaptureId: null,
    archivedAt: null,
    createdAt: ISO,
    updatedAt: ISO,
  };
}

describe("导入预览 — 结构校验", () => {
  it("合法载荷返回计数，owner 存在时给出忽略警告", () => {
    const preview = evaluateImport(
      payload({
        owner: {
          email: "a@example.com",
          displayName: null,
          timezone: "Asia/Shanghai",
          locale: "zh-CN",
          weekStartsOn: 1,
          dateFormat: "yyyy-MM-dd",
          theme: "system",
        },
        projects: [project("p1", "P-1")],
        tasks: [task("t1"), task("t2", "t1")],
      }),
      0,
    );
    expect(preview.valid).toBe(true);
    expect(preview.counts.projects).toBe(1);
    expect(preview.counts.tasks).toBe(2);
    expect(preview.counts.raidItems).toBe(0);
    expect(preview.warnings).toEqual(["owner 账号信息不导入，当前账户保持不变。"]);
    expect(preview.existing.totalBusinessRows).toBe(0);
  });

  it("版本 / 未知字段 / 枚举非法都被拒绝", () => {
    const wrongVersion = evaluateImport({ ...payload(), version: 2 }, 0);
    expect(wrongVersion.valid).toBe(false);
    expect(wrongVersion.errors[0]?.message).toContain("不支持的导出格式版本");

    const unknownField = evaluateImport(payload({ projects: [{ ...project("p1"), oops: 1 }] }), 0);
    expect(unknownField.valid).toBe(false);

    const badStatus = evaluateImport(payload({ projects: [{ ...project("p1"), status: "NOPE" }] }), 0);
    expect(badStatus.valid).toBe(false);

    const notJson = evaluateImport({ hello: "world" }, 3);
    expect(notJson.valid).toBe(false);
    expect(notJson.existing.totalBusinessRows).toBe(3);
  });
});

describe("导入预览 — 引用完整性与唯一约束", () => {
  it("引用不存在的项目/父任务会定位到具体路径", () => {
    const preview = evaluateImport(
      payload({
        quickCaptures: [
          {
            id: "c1",
            clientCaptureId: "11111111-1111-4111-8111-111111111111",
            rawText: "原文",
            domain: "WORK",
            entryType: null,
            occurredAt: ISO,
            status: "DRAFT",
            projectId: "missing-project",
            source: "WEB",
            confirmedAt: null,
            archivedAt: null,
            createdAt: ISO,
            updatedAt: ISO,
          },
        ],
        tasks: [task("t1", "missing-parent")],
      }),
      0,
    );
    expect(preview.valid).toBe(false);
    expect(preview.errors).toEqual(
      expect.arrayContaining([
        { path: "data.quickCaptures[0].projectId", message: expect.stringContaining("不存在") },
        { path: "data.tasks[0].parentTaskId", message: expect.stringContaining("不存在") },
      ]),
    );
  });

  it("重复 ID、重复唯一值与父子循环都能被发现", () => {
    const duplicateId = evaluateImport(payload({ projects: [project("p1"), project("p1")] }), 0);
    expect(duplicateId.valid).toBe(false);
    expect(duplicateId.errors[0]?.message).toContain("重复 ID");

    const duplicateCode = evaluateImport(
      payload({ projects: [project("p1", "SAME"), project("p2", "SAME")] }),
      0,
    );
    expect(duplicateCode.errors.some((issue) => issue.message.includes("项目编号重复"))).toBe(true);

    const cycle = evaluateImport(payload({ tasks: [task("a", "b"), task("b", "a")] }), 0);
    expect(cycle.valid).toBe(false);
    expect(cycle.errors.some((issue) => issue.message.includes("循环引用"))).toBe(true);

    const selfParent = evaluateImport(payload({ tasks: [task("a", "a")] }), 0);
    expect(selfParent.errors.some((issue) => issue.message.includes("自己作为父任务"))).toBe(true);
  });

  it("错误最多返回 20 条", () => {
    const tasks = Array.from({ length: 25 }, (_, index) => task(`t${index}`, "missing"));
    const preview = evaluateImport(payload({ tasks }), 0);
    expect(preview.valid).toBe(false);
    expect(preview.errors).toHaveLength(20);
  });
});

describe("readJsonBodyWithLimit — 导入体上限", () => {
  function request(body: string): NextRequest {
    return new NextRequest("http://localhost:3000/api/import/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  }

  it("合法 JSON 正常解析；超限与非法 JSON 返回 VALIDATION_FAILED", async () => {
    await expect(readJsonBodyWithLimit(request('{"a":1}'), 100, "太大")).resolves.toEqual({ a: 1 });

    await expect(readJsonBodyWithLimit(request('{"a":"0123456789"}'), 5, "太大")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      message: "太大",
    });

    await expect(readJsonBodyWithLimit(request("not-json"), 100, "太大")).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  computeDiaryContentHash,
  sha256Hex,
} from "@/modules/diary/rules/hash";
import {
  countTagOccurrences,
  domainFromTags,
  entrySummary,
  matchesTag,
  normalizeTag,
  parseMemosTags,
  parseTagsJson,
} from "@/modules/diary/rules/tags";
import { validateAnalysisPeriod, weekRangeOf } from "@/modules/diary/rules/period";
import { crc32, createZip } from "@/modules/diary/rules/zip";
import { decodeDiaryCursor, encodeDiaryCursor } from "@/modules/diary/schemas";
import { mapMemosMemo, memosUidFromName } from "@/modules/diary/memos-dto";

describe("日记标签", () => {
  it("normalizeTag 去掉 # 前缀与空白并保留大小写归一", () => {
    expect(normalizeTag("  #工作 ")).toBe("工作");
    expect(normalizeTag("#Daily")).toBe("Daily");
    expect(normalizeTag("#")).toBe("");
  });

  it("parseMemosTags 兼容字符串/对象，去重且忽略大小写", () => {
    expect(parseMemosTags(["#工作", "工作", "#学习", 42])).toEqual(["工作", "学习"]);
    expect(parseMemosTags([{ name: "#健身" }, { tag: "#健身" }, { bad: 1 }])).toEqual(["健身"]);
    expect(parseMemosTags("x")).toEqual([]);
  });

  it("parseTagsJson 对损坏 JSON 返回空数组", () => {
    expect(parseTagsJson('["a","b"]')).toEqual(["a", "b"]);
    expect(parseTagsJson("{bad")).toEqual([]);
    expect(parseTagsJson(null)).toEqual([]);
  });

  it("matchesTag 忽略 # 与大小写", () => {
    expect(matchesTag(["工作", "Daily"], "#工作")).toBe(true);
    expect(matchesTag(["工作"], "daily")).toBe(false);
    expect(matchesTag(["Daily"], "DAILY")).toBe(true);
  });

  it("entrySummary 去掉 Markdown 标记并截断", () => {
    expect(entrySummary("## 标题\n\n**加粗** #标签 正文")).toBe("标题 加粗 标签 正文");
    const long = "字".repeat(300);
    const summary = entrySummary(long, 50);
    expect(summary.length).toBe(51);
    expect(summary.endsWith("…")).toBe(true);
  });

  it("countTagOccurrences 统计并排序", () => {
    const result = countTagOccurrences([["工作"], ["工作", "学习"], []]);
    expect(result).toEqual([
      { tag: "工作", count: 2 },
      { tag: "学习", count: 1 },
    ]);
  });

  it("domainFromTags 只认显式领域标签，否则未分类", () => {
    expect(domainFromTags(["工作", "学习"])).toEqual({ key: "工作", label: "工作" });
    expect(domainFromTags(["Daily"]).key).toBe("未分类");
    expect(domainFromTags([]).label).toBe("未分类");
  });
});

describe("日记内容哈希", () => {
  const base = {
    content: "今天完成审核",
    tags: ["工作", "Daily"],
    createTime: "2026-12-01T01:00:00.000Z",
    updateTime: "2026-12-01T02:00:00.000Z",
    displayTime: null,
  };

  it("标签顺序与大小写不影响哈希", () => {
    const left = computeDiaryContentHash(base);
    const right = computeDiaryContentHash({ ...base, tags: ["daily", "工作"] });
    expect(left).toBe(right);
    expect(left).toMatch(/^[a-f0-9]{64}$/);
  });

  it("正文、标签或时间任一变化都会改变哈希", () => {
    const hash = computeDiaryContentHash(base);
    expect(computeDiaryContentHash({ ...base, content: "改" })).not.toBe(hash);
    expect(computeDiaryContentHash({ ...base, tags: ["工作"] })).not.toBe(hash);
    expect(computeDiaryContentHash({ ...base, updateTime: "2026-12-02T02:00:00.000Z" })).not.toBe(hash);
  });

  it("sha256Hex 稳定", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("Memos DTO 映射", () => {
  it("只映射白名单字段", () => {
    const memo = mapMemosMemo({
      name: "memos/abc",
      creator: "users/1",
      content: "正文",
      tags: ["#工作"],
      createTime: "2026-12-01T01:00:00Z",
      updateTime: "2026-12-01T02:00:00Z",
      visibility: "PRIVATE",
      attachments: [{ name: "a.png", type: "image/png", size: "12" }],
      unknown: "ignored",
    });
    expect(memo).not.toBeNull();
    expect(memo?.uid).toBe("abc");
    expect(memo?.creatorName).toBe("users/1");
    expect(memo?.tags).toEqual(["工作"]);
    expect(memo?.attachments).toEqual([{ name: "a.png", type: "image/png", size: 12 }]);
  });

  it("缺少 name 或 createTime 返回 null", () => {
    expect(mapMemosMemo({ content: "x", createTime: "2026-12-01T00:00:00Z" })).toBeNull();
    expect(mapMemosMemo({ name: "memos/abc", content: "x" })).toBeNull();
    expect(mapMemosMemo(null)).toBeNull();
  });

  it("memosUidFromName 取最后一段", () => {
    expect(memosUidFromName("memos/abc")).toBe("abc");
    expect(memosUidFromName("abc")).toBe("abc");
  });
});

describe("分析区间校验", () => {
  const today = "2026-12-20";
  const context = { weekStartsOn: 1, today };

  it("日分析必须同一天且不晚于今天", () => {
    expect(
      validateAnalysisPeriod(
        { analysisType: "DAILY", periodStart: "2026-12-10", periodEnd: "2026-12-10" },
        context,
      ),
    ).toBeNull();
    expect(
      validateAnalysisPeriod(
        { analysisType: "DAILY", periodStart: "2026-12-10", periodEnd: "2026-12-11" },
        context,
      ),
    ).toContain("同一天");
    expect(
      validateAnalysisPeriod(
        { analysisType: "DAILY", periodStart: "2026-12-21", periodEnd: "2026-12-21" },
        context,
      ),
    ).toContain("晚于今天");
  });

  it("周分析必须 7 天且从周一开始", () => {
    expect(
      validateAnalysisPeriod(
        { analysisType: "WEEKLY", periodStart: "2026-12-07", periodEnd: "2026-12-13" },
        context,
      ),
    ).toBeNull();
    expect(
      validateAnalysisPeriod(
        { analysisType: "WEEKLY", periodStart: "2026-12-08", periodEnd: "2026-12-14" },
        context,
      ),
    ).toContain("周首日");
    expect(
      validateAnalysisPeriod(
        { analysisType: "WEEKLY", periodStart: "2026-12-07", periodEnd: "2026-12-12" },
        context,
      ),
    ).toContain("7 天");
  });

  it("月分析必须整月", () => {
    expect(
      validateAnalysisPeriod(
        { analysisType: "MONTHLY", periodStart: "2026-11-01", periodEnd: "2026-11-30" },
        context,
      ),
    ).toBeNull();
    expect(
      validateAnalysisPeriod(
        { analysisType: "MONTHLY", periodStart: "2026-11-02", periodEnd: "2026-11-30" },
        context,
      ),
    ).toContain("1 号");
    expect(
      validateAnalysisPeriod(
        { analysisType: "MONTHLY", periodStart: "2026-11-01", periodEnd: "2026-11-29" },
        context,
      ),
    ).toContain("完整自然月");
  });

  it("自定义区间最多 92 天", () => {
    expect(
      validateAnalysisPeriod(
        { analysisType: "CUSTOM", periodStart: "2026-09-01", periodEnd: "2026-12-02" },
        context,
      ),
    ).toContain("92");
  });

  it("weekRangeOf 按周首日取整周", () => {
    expect(weekRangeOf("2026-12-09", 1)).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(weekRangeOf("2026-12-09", 0)).toEqual({ start: "2026-12-06", end: "2026-12-12" });
  });
});

describe("ZIP 写入器", () => {
  it("CRC32 与已知值一致", () => {
    expect(crc32(Buffer.from("123456789", "utf8"))).toBe(0xcbf43926);
  });

  it("生成可解析的本地头、中央目录与 EOCD", () => {
    const zip = createZip(
      [
        { name: "2026-12-01-a.md", data: Buffer.from("正文 A", "utf8") },
        { name: "2026-12-02-b.md", data: Buffer.from("正文 B", "utf8") },
      ],
      new Date("2026-12-01T00:00:00Z"),
    );
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocdOffset + 8)).toBe(2);
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(2);

    // 第一个条目数据按 STORE 原样出现
    expect(zip.includes(Buffer.from("正文 A", "utf8"))).toBe(true);
  });
});

describe("游标编解码", () => {
  it("编码后可解码回偏移量", () => {
    expect(decodeDiaryCursor(encodeDiaryCursor(20))).toBe(20);
    expect(decodeDiaryCursor(undefined)).toBe(0);
    expect(decodeDiaryCursor("not-a-cursor")).toBe(0);
  });
});

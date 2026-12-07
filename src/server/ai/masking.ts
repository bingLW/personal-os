import "server-only";

/**
 * 上下文脱敏（Phase 4 / P4-D5）。
 *
 * 只处理**文本**：AI 上下文里的字符串在发送前逐条过 `maskText`。
 * 预览接口展示的就是脱敏后的对象，所见即发送内容。
 *
 * 规则刻意偏保守（宁可多遮）：16–19 位数字、32+ 位字母数字串也会被替换。
 * 误遮无业务损失，漏遮是隐私事故。
 */

export const MASK_TOKEN = "[已脱敏]";

type MaskRule = { pattern: RegExp; replacement: string | ((match: string) => string) };

const RULES: readonly MaskRule[] = [
  // URL 中的 userinfo：https://user:pass@host → https://[已脱敏]@host
  {
    pattern: /\bhttps?:\/\/[^\s/@]+:[^\s/@]+@/gi,
    replacement: (match) => match.replace(/\/\/.*@$/, `//${MASK_TOKEN}@`),
  },
  // password / token / secret / api_key 形键值
  {
    pattern: /\b(password|passwd|pwd|token|secret|api[_-]?key)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi,
    replacement: `$1=${MASK_TOKEN}`,
  },
  { pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, replacement: MASK_TOKEN },
  // 18 位身份证（末位可为 X）
  { pattern: /(?<!\d)\d{17}[\dXx](?!\d)/g, replacement: MASK_TOKEN },
  // 中国大陆手机号
  { pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g, replacement: MASK_TOKEN },
  // 16–19 位银行卡 / 长数字
  { pattern: /(?<!\d)\d{16,19}(?!\d)/g, replacement: MASK_TOKEN },
  { pattern: /(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g, replacement: MASK_TOKEN },
  // 长 token / hash / base64
  { pattern: /[A-Za-z0-9_-]{32,}/g, replacement: MASK_TOKEN },
];

export type MaskResult<T> = { value: T; maskedCount: number };

export function maskText(input: string): MaskResult<string> {
  let text = input;
  let maskedCount = 0;

  for (const rule of RULES) {
    text = text.replace(rule.pattern, (...args: unknown[]) => {
      const match = String(args[0]);
      maskedCount += 1;
      return typeof rule.replacement === "function" ? rule.replacement(match) : rule.replacement;
    });
  }

  return { value: text, maskedCount };
}

const MAX_DEPTH = 8;

export function maskObject(value: unknown, depth = 0): MaskResult<unknown> {
  if (depth > MAX_DEPTH) {
    return { value: "[TRUNCATED]", maskedCount: 0 };
  }
  if (typeof value === "string") {
    return maskText(value);
  }
  if (Array.isArray(value)) {
    let maskedCount = 0;
    const items = value.map((item) => {
      const result = maskObject(item, depth + 1);
      maskedCount += result.maskedCount;
      return result.value;
    });
    return { value: items, maskedCount };
  }
  if (typeof value === "object" && value !== null && !(value instanceof Date)) {
    let maskedCount = 0;
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const result = maskObject(item, depth + 1);
      maskedCount += result.maskedCount;
      output[key] = result.value;
    }
    return { value: output, maskedCount };
  }
  return { value, maskedCount: 0 };
}

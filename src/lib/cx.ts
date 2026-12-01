/** 拼接 className，过滤 falsy 值。避免引入 clsx 之类的额外依赖。 */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter((part): part is string => typeof part === "string" && part !== "").join(" ");
}

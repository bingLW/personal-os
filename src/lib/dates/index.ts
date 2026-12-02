/**
 * 时间与时区工具的统一出口。
 *
 * 业务代码一律 `import { ... } from "@/lib/dates"`，
 * 不要直接引子路径，也不要自己写 `toISOString().slice(0,10)`。
 */
export * from "./local-date";
export * from "./range";
export * from "./format";
export * from "./timezones";

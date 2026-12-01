/**
 * `server-only` 的空实现，仅用于 vitest 环境。
 *
 * 真实包在非 `react-server` 条件下会 `throw new Error(...)`，导致 Node 侧测试
 * 无法 import 任何服务端模块。生产构建由 Next 的 `react-server` export 条件保证
 * 服务端模块不会进入客户端 bundle，因此测试环境替换为空模块是安全的。
 */
export {};

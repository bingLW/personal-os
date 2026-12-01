import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  // 原生模块与 Prisma driver adapter 不参与打包，运行时从 node_modules 解析。
  // 见 phase0-design.md §1.3 风险 10。
  serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"],
  // 注意：Next 16 已移除 next.config 的 eslint 字段；lint 由 `eslint .` 负责。
};

export default nextConfig;

import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // 用 process.env 而不是 env()：env() 在变量缺失时会抛错，
    // 会让不需要连库的 `prisma generate` 在 CI/新机器上直接失败。
    url: process.env.DATABASE_URL ?? "file:./storage/personal-os.db",
  },
});

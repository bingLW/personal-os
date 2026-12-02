# syntax=docker/dockerfile:1
#
# Personal OS — Phase 0 生产镜像（多阶段 + standalone）
# 设计依据：docs/architecture/phase0-design.md §7.2
#
# 阶段职责：
#   deps     只装依赖（锁死 lockfile），缓存友好
#   builder  在容器内 generate + build（原生模块必须按 linux 目标编译/下载）
#   migrator 保留 prisma CLI，一次性跑 migrate deploy
#   runner   standalone 最小运行时，非 root

FROM node:22-alpine AS base
# openssl：Prisma 引擎必需（缺了会报 "Unable to require libssl"）
# libc6-compat：部分 npm 包按 glibc 路径探测
RUN corepack enable && apk add --no-cache libc6-compat openssl
WORKDIR /app

# ---------------------------------------------------------------- 依赖
FROM base AS deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# ---------------------------------------------------------------- 构建
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# 构建期占位环境变量。
# 为什么需要：`next build` 在收集页面数据时会 import 到 src/lib/env.ts，
# 该模块 fail-fast，缺值直接抛错。这里只放**占位值**，真实密钥运行时由 compose 注入。
# builder 是独立阶段，这些 ENV 不会进入 runner 镜像。
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    DATABASE_URL="file:/app/build-placeholder.db" \
    AUTH_SECRET="build-time-placeholder-at-least-32-chars" \
    APP_URL="http://localhost:3000"

RUN pnpm prisma generate && pnpm build

# ---------------------------------------------------------------- 迁移
FROM base AS migrator
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml prisma.config.ts ./
COPY prisma ./prisma

# migrate 以 root 运行（需要写卷），跑完把数据目录交给 runner 的 uid/gid 1001，
# 否则 runner 以 nextjs 身份起不来（SQLITE_READONLY / 无法创建 -wal）。
CMD ["sh", "-c", "pnpm prisma migrate deploy && chown -R 1001:1001 /app/data"]

# ---------------------------------------------------------------- 运行
FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs \
 && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /app/data/uploads /app/data/backups \
 && chown -R nextjs:nodejs /app/data

# ⚠️ 这三行是 standalone 的必需项，漏任何一行都会让容器里所有 JS/CSS 404，
# 表单退化成原生 GET 提交（表现为 URL 变成 /login?email=...）。
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]

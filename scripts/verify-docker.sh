#!/usr/bin/env bash
#
# T10 验收脚本：证明「容器重建后数据仍在」。
# 设计依据：docs/architecture/phase0-design.md §7.5
#
# 与 §7.5 的差异（有意为之）：
# 1. 用独立 compose 项目名 personal-os-verify —— 绝不碰用户真实的 personal-os 卷；
# 2. 所有 POST 都带 Origin 头（否则 CSRF 同源校验会 403）；
# 3. 不用 md5 相等来证明持久化：每次登录都会写 session 行，md5 必然变。
#    改用「写入探针文件 + 重建后仍存在」+「owner 仍可登录 + setup 仍 409」三重证据。
#
# 用法：bash scripts/verify-docker.sh
# 可选环境变量：KEEP_RUNNING=1 保留容器（便于排查）

set -euo pipefail

PROJECT=personal-os-verify
BASE=http://localhost:3000
ORIGIN="$BASE"
EMAIL="owner@example.com"
PASSWORD="a-very-long-password-1"
PROBE_FILE="/app/data/uploads/.persistence-probe"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/pos-verify-docker-XXXXXX")"
ENV_FILE="$WORK_DIR/compose.env"
EMPTY_ENV="$WORK_DIR/empty.env"
COOKIE1="$WORK_DIR/cookie1.txt"
COOKIE2="$WORK_DIR/cookie2.txt"

step() { printf '\n=== %s ===\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
compose() { docker compose -p "$PROJECT" --env-file "$ENV_FILE" "$@"; }

cleanup() {
  if [ "${KEEP_RUNNING:-0}" = "1" ]; then
    printf '\nKEEP_RUNNING=1，容器保留。手动清理：\n  docker compose -p %s --env-file %s down -v\n' "$PROJECT" "$ENV_FILE"
    return
  fi
  compose down --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

wait_healthy() {
  local attempt
  for attempt in $(seq 1 90); do
    if curl -fsS "$BASE/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  fail "health 在 180 秒内未就绪"
}

# ---------------------------------------------------------------- 准备
mkdir -p "$WORK_DIR"
: > "$EMPTY_ENV"
# hex 编码，避免 base64 的 + / = 在 env 文件里出岔子
AUTH_SECRET="$(openssl rand -hex 32)"
printf 'AUTH_SECRET=%s\nAPP_URL=%s\n' "$AUTH_SECRET" "$ORIGIN" > "$ENV_FILE"

step "0) 清理上一次验证用的项目（独立项目名，不影响真实部署）"
compose down -v --remove-orphans >/dev/null 2>&1 || true
echo "已清理 project=$PROJECT"

# ---------------------------------------------------------------- 1 启动
step "1) docker compose up -d --build"
compose up -d --build

MIGRATE_ID="$(compose ps -aq migrate || true)"
[ -n "$MIGRATE_ID" ] || fail "找不到 migrate 容器"
MIGRATE_EXIT="$(docker inspect -f '{{.State.ExitCode}}' "$MIGRATE_ID")"
echo "migrate 容器退出码 = $MIGRATE_EXIT"
[ "$MIGRATE_EXIT" = "0" ] || { docker logs "$MIGRATE_ID" 2>&1 | tail -20; fail "migrate 失败"; }

wait_healthy
echo "health = $(curl -fsS "$BASE/api/health")"

# ---------------------------------------------------------------- 2 首次初始化
step "2) 创建 owner（首次初始化）"
SETUP_CODE="$(curl -s -o "$WORK_DIR/setup.json" -w '%{http_code}' -X POST "$BASE/api/auth/setup" \
  -H 'content-type: application/json' -H "Origin: $ORIGIN" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
echo "setup HTTP $SETUP_CODE"
[ "$SETUP_CODE" = "201" ] || { cat "$WORK_DIR/setup.json"; fail "setup 期望 201"; }

step "3) 登录并保存 cookie"
LOGIN_CODE="$(curl -s -o /dev/null -w '%{http_code}' -c "$COOKIE1" -X POST "$BASE/api/auth/login" \
  -H 'content-type: application/json' -H "Origin: $ORIGIN" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
echo "login HTTP $LOGIN_CODE"
[ "$LOGIN_CODE" = "200" ] || fail "login 期望 200"

step "4) 会话有效"
curl -fsS -b "$COOKIE1" "$BASE/api/auth/session" | grep -q "$EMAIL" || fail "session 未返回 owner"
echo "session 返回 $EMAIL"

# ---------------------------------------------------------------- 3 指纹 + 探针
step "5) 记录 /app/data 状态 + 写入持久化探针"
compose exec -T app sh -c "ls -l /app/data && echo probe-\$(date +%s) > $PROBE_FILE && cat $PROBE_FILE"
BEFORE_LIST="$(compose exec -T app sh -c 'ls -A /app/data | sort')"
BEFORE_MD5="$(compose exec -T app sh -c 'md5sum /app/data/personal-os.db' | awk '{print $1}')"
echo "重建前 md5 = $BEFORE_MD5"
echo "重建前 /app/data 条目：$(echo "$BEFORE_LIST" | tr '\n' ' ')"

# ---------------------------------------------------------------- 4 重建
step "6) docker compose down（保留卷）→ up -d"
compose down
compose up -d
wait_healthy
echo "重建后 health = $(curl -fsS "$BASE/api/health")"

# ---------------------------------------------------------------- 5 重建后断言
step "7) 重建后仍可登录"
LOGIN2_CODE="$(curl -s -o /dev/null -w '%{http_code}' -c "$COOKIE2" -X POST "$BASE/api/auth/login" \
  -H 'content-type: application/json' -H "Origin: $ORIGIN" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
echo "login HTTP $LOGIN2_CODE"
[ "$LOGIN2_CODE" = "200" ] || fail "重建后登录失败"
curl -fsS -b "$COOKIE2" "$BASE/api/auth/session" | grep -q "$EMAIL" || fail "重建后 session 无效"
echo "session 仍返回 $EMAIL"

step "8) 重建后 setup 仍关闭（409）"
SETUP2_CODE="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/setup" \
  -H 'content-type: application/json' -H "Origin: $ORIGIN" \
  -d '{"email":"x@y.com","password":"aaaaaaaaaaaa"}')"
echo "setup HTTP $SETUP2_CODE"
[ "$SETUP2_CODE" = "409" ] || fail "重建后 setup 未被关闭（期望 409，实际 ${SETUP2_CODE}）"

step "9) 重建后 /app/data 三个条目仍在 + 探针文件存活"
compose exec -T app sh -c 'ls -l /app/data'
AFTER_LIST="$(compose exec -T app sh -c 'ls -A /app/data | sort')"
echo "重建后 /app/data 条目：$(echo "$AFTER_LIST" | tr '\n' ' ')"
for entry in personal-os.db uploads backups; do
  echo "$AFTER_LIST" | grep -qx "$entry" || fail "/app/data 缺少 $entry"
done
compose exec -T app sh -c "test -f $PROBE_FILE" || fail "探针文件丢失，卷没有保留"
echo "探针文件仍在：$(compose exec -T app sh -c "cat $PROBE_FILE")"

AFTER_MD5="$(compose exec -T app sh -c 'md5sum /app/data/personal-os.db' | awk '{print $1}')"
echo "重建后 md5 = ${AFTER_MD5}（与重建前不同是正常的：登录会写 session 行）"

# ---------------------------------------------------------------- 6 AUTH_SECRET 必填
step "10) 未设置 AUTH_SECRET 时 docker compose up 必须失败"
UNSET_CODE=0
docker compose -p "$PROJECT" --env-file "$EMPTY_ENV" up -d --no-build >/dev/null 2>"$WORK_DIR/unset.err" || UNSET_CODE=$?
if [ "$UNSET_CODE" -eq 0 ]; then
  fail "未设置 AUTH_SECRET 竟然启动成功——弱密钥兜底必须不存在"
fi
echo "退出码 = ${UNSET_CODE}（非 0，符合预期）"
echo "错误输出：$(tail -2 "$WORK_DIR/unset.err" | tr '\n' ' ')"

# ---------------------------------------------------------------- 7 镜像体积
step "11) 镜像体积"
docker image ls --format '{{.Repository}}:{{.Tag}}\t{{.Size}}' | grep -i "personal-os" || true

printf '\nPASS: 容器重建后数据保留，setup 保持关闭，AUTH_SECRET 未设置时启动失败\n'

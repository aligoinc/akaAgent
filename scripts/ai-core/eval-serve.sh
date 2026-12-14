#!/usr/bin/env bash
# Bộ kiểm thử hành vi Bộ xử lý (Trung tâm AI): dựng PostgreSQL có V739 thật + thế giới theo seed, chạy cổng công cụ thật của API Web
# (akaAgentWebApp scripts/ai-core/eval/may-chu.mts) trên các cổng EVAL_PORTS, chạy tới khi bị dừng. Ghi pg.env vào thư mục ra để máy
# chấm đọc DB trong lúc máy chủ còn chạy.
# Dùng: WEBAPP_REPO=<akaAgentWebApp> EVAL_PLAYBOOK=<sổ tay.md> [EVAL_POOL=<mẫu.json>] bash scripts/ai-core/eval-serve.sh <seed> <thư mục ra> <cổng,cổng...>
set -euo pipefail
: "${WEBAPP_REPO:?}" "${EVAL_PLAYBOOK:?}"
SEED=$1; OUT=$(realpath "$2"); PORTS=$3
mkdir -p "$OUT"
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-$((56000 + SEED % 1000))}"
source "$(dirname "$0")/pgbase-v739.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
base_v739
psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null
psql_ -c "UPDATE public.auto_system_settings SET value = '{\"mode\":\"shadow\",\"audience\":\"all\",\"organizationIds\":[],\"producers\":{\"viec_ket\":false,\"chay_xong\":false,\"du_bao\":false,\"xem_ngay\":false,\"suc_khoe\":false,\"danh_gia_tuan\":false,\"chu_de\":false}}' WHERE key = 'ai_core.config'" >/dev/null
( cd "$WEBAPP_REPO/apps/api" && npx tsx ../../scripts/ai-core/eval/sinh.mts "$SEED" "$OUT" "${EVAL_POOL:-}" )
psql_ -f "$OUT/the-gioi.sql" >/dev/null
printf 'PSQL=%s\nPGHOST_=%s\nPGPORT_=%s\n' "$BIN/psql" "$TMP" "$PORT" > "$OUT/pg.env"
: > "$OUT/goi.jsonl"
cd "$WEBAPP_REPO/apps/api"
EVAL_WORLD="$OUT/the-gioi.json" EVAL_LOG="$OUT/goi.jsonl" EVAL_PORTS="$PORTS" EVAL_PSQL="$BIN/psql" EVAL_PGHOST="$TMP" EVAL_PGPORT="$PORT" \
  EVAL_PLAYBOOK="$EVAL_PLAYBOOK" npx tsx ../../scripts/ai-core/eval/may-chu.mts

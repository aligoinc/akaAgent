#!/usr/bin/env bash
# Vòng kiểm thử lớp 2 (ba hàm Trợ lý aka tự tạo lượt gửi) trên cụm PostgreSQL tạm nền V739 (không chạm DB thật).
#   NOTIFY_PG_TMP=<thư mục user postgres đọc được> VONG_OUT=<thư mục kết quả> bash scripts/notification-expired-stop/vong/vong_tro_ly.sh <seed>...
set -uo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
source "$DIR/../../ai-core/pgbase-v739.sh"
OUT="${VONG_OUT:-$TMP/out}"
trap 'stop_pg' EXIT
md5f() { psql_ -At -c "SELECT md5(pg_get_functiondef('$1'::regprocedure))"; }
nen() {
  base_v739 >/dev/null 2>&1
  psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null 2>&1
  local sig m
  while IFS='=' read -r sig m; do
    [ "$(md5f "$sig")" = "$m" ] || { echo "NỀN KHÁC PRODUCTION: $sig $(md5f "$sig") (cần $m)"; exit 2; }
  done <<'X'
private.aka_agent_proactive_emit(bigint,bigint,bigint[],text,boolean,boolean,timestamp with time zone)=458a7ac22d06de94e2f5efa68a09bcf5
private.aka_agent_ai_assistant_notify(bigint)=5fe1f904c9efc35f0bc424103d6bc3d9
private.ai_core_emit(bigint,boolean,timestamp with time zone)=e6b45a5587909a5976564577b3628639
X
  psql_ -f "$ROOT/migrations/migration_v794_notification_stop_when_expired.sql" >/dev/null
  if [ -n "${VONG_DOT_BIEN:-}" ]; then psql_ -f "$VONG_DOT_BIEN" >/dev/null; fi
}
rc=0
for seed in "$@"; do
  d="$OUT/l2-$seed"; mkdir -p "$d"
  python3 "$DIR/vong_tro_ly.py" gen "$seed" "$d" || { rc=1; continue; }
  nen
  if ! psql_ -f "$d/world.sql" >"$d/run.log" 2>&1; then echo "seed $seed: kịch bản lỗi"; tail -5 "$d/run.log"; rc=1; continue; fi
  psql_ -At -c "$(python3 "$DIR/vong_tro_ly.py" dump)" >"$d/actual.json"
  python3 "$DIR/vong_tro_ly.py" cmp "$d" || rc=1
done
exit $rc

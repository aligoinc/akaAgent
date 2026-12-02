#!/usr/bin/env bash
# V706 (sửa "việc bán hàng hôm nay" sau kiểm thử dữ liệu thật 02/12/2026) trên cụm PostgreSQL tạm: nền V697 + V700 + chỉ mục + V701,
# áp V706, chạy lại toàn bộ bộ kiểm V701 trên bản mới, dữ liệu V706 (đếm nhiều dòng / tin hệ thống / tin chào tự động), gỡ về đúng
# thân hàm cũ và thấy lại lỗi cũ, áp lại, apply lại khi đã có trong sổ bị từ chối.
# Dùng: bash scripts/assistant-sales-today/v706-smoke.sh
set -euo pipefail
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55706}"
source "$(dirname "$0")/../assistant-proactive/pgbase.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
DIR="$ROOT/scripts/assistant-sales-today"
base
psql_ -f "$ROOT/migrations/migration_v697_aka_assistant_proactive.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201002011', 'migration_v697_aka_assistant_proactive', '{}')" >/dev/null
psql_ -f "$DIR/v701-fixture.sql" >/dev/null
psql_ -f "$ROOT/migrations/migration_v700_aka_assistant_sales_today.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201110654', 'migration_v700_aka_assistant_sales_today', '{}')" >/dev/null
grep -E '^CREATE INDEX' -A2 "$ROOT/migrations/migration_v700_aka_assistant_sales_today_index.sql" | grep -v '^--$' | paste -sd' ' | sed 's/; /;\n/g' \
  | while IFS= read -r stmt; do [ -n "$stmt" ] && psql_ -c "$stmt" >/dev/null; done
psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201110730', 'migration_v701_aka_assistant_reply_waiting', '{}')" >/dev/null
fp() { psql_ -At -c "SELECT string_agg(md5(prosrc), ',' ORDER BY proname) FROM pg_proc WHERE proname IN ('aka_agent_reply_kind', 'aka_agent_assistant_sales_today_v1', 'aka_agent_proactive_detect_replies')"; }
BEFORE="$(fp)"
psql_ -f "$ROOT/migrations/migration_v706_aka_assistant_sales_today_fixes.sql" >/dev/null
echo "ok  - V706 applied"
out="$(psql_ -At -f "$DIR/v701-checks.sql" 2>&1)" || { echo "$out" | tail -12; echo FAIL; exit 1; }
grep -q '^DONE$' <<<"$out" || { echo "FAIL: bộ kiểm V701 không chạy hết trên V706"; exit 1; }
echo "ok  - bộ kiểm V701 đạt trên V706 ($(grep -c '^ok' <<<"$out") ca)"
psql_ -f "$DIR/v706-data.sql" >/dev/null
[ -n "${V706_DEBUG:-}" ] && psql_ -At -c "SELECT public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'counts'"
out="$(psql_ -At -f "$DIR/v706-checks.sql" 2>&1)" || { echo "$out" | tail -12; echo FAIL; exit 1; }
grep -E '^ok' <<<"$out"; grep -q '^DONE$' <<<"$out" || { echo "FAIL: bộ kiểm V706 không chạy hết"; exit 1; }
AFTER="$(fp)"
psql_ -f "$ROOT/migrations/rollback_v706_aka_assistant_sales_today_fixes.sql" >/dev/null
[ "$(fp)" = "$BEFORE" ] || { echo "FAIL: gỡ không trả đúng thân hàm"; exit 1; }
old="$(psql_ -At -c "SELECT public.aka_agent_assistant_sales_today_v1(601, 6001) -> 'waiting' -> 'counts' ->> 'replied'")"
[ "$old" -lt 51 ] || { echo "FAIL: bản cũ không tái hiện lỗi đếm ($old)"; exit 1; }
echo "ok  - gỡ: thân hàm như V700 / V701; bản cũ đếm $old / 51 (tái hiện lỗi)"
psql_ -c "DELETE FROM private.auto_assistant_signals WHERE staff_id = 601" >/dev/null
psql_ -c "SELECT private.aka_agent_proactive_detect_replies(fx_at('12:00'))" >/dev/null
old_a5="$(psql_ -At -c "SELECT coalesce(string_agg(data -> 'people' -> 0 ->> 'conversationId', ','), '') FROM private.auto_assistant_signals WHERE staff_id = 601 AND code = 'A5'")"
[ "$old_a5" != "$(psql_ -At -c "SELECT md5('600352')::uuid::text")" ] || { echo "FAIL: bản cũ đã nhắc đúng sys2"; exit 1; }
echo "ok  - bản cũ A5: nhắc nhầm tin chào tự động / bỏ sót sys2 (tái hiện lỗi)"
psql_ -f "$ROOT/migrations/migration_v706_aka_assistant_sales_today_fixes.sql" >/dev/null
[ "$(fp)" = "$AFTER" ] || { echo "FAIL: áp lại sau gỡ khác lần đầu"; exit 1; }
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261202090000', 'migration_v706_aka_assistant_sales_today_fixes', '{}')" >/dev/null
if psql_ -f "$ROOT/migrations/migration_v706_aka_assistant_sales_today_fixes.sql" >/dev/null 2>&1; then echo "FAIL: apply lại không bị từ chối"; exit 1; fi
echo "ok  - áp lại sau gỡ giống lần đầu; apply lại khi đã có trong sổ bị từ chối"
echo "V706 smoke: đạt"

#!/usr/bin/env bash
# V701 (Trợ lý aka chủ động: A5 khách hỏi giá chưa được trả lời) trên cụm PostgreSQL tạm: nền V697 (pgbase.sh) + bảng V700 đọc
# (v701-fixture.sql) + V700, áp V701, bộ kiểm hành vi, apply lại bị từ chối, gỡ trả đúng thân hàm / ràng buộc, apply lại sau khi gỡ.
# Dùng: bash scripts/assistant-sales-today/v701-smoke.sh
set -euo pipefail
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55701}"
source "$(dirname "$0")/../assistant-proactive/pgbase.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
DIR="$ROOT/scripts/assistant-sales-today"
base
psql_ -f "$ROOT/migrations/migration_v697_aka_assistant_proactive.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201002011', 'migration_v697_aka_assistant_proactive', '{}')" >/dev/null
psql_ -f "$DIR/v701-fixture.sql" >/dev/null
psql_ -f "$ROOT/migrations/migration_v700_aka_assistant_sales_today.sql" >/dev/null
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201090000', 'migration_v700_aka_assistant_sales_today', '{}')" >/dev/null
if psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null 2>&1; then echo "FAIL: V701 chạy khi chưa có chỉ mục V700"; exit 1; fi
echo "ok  - V701 từ chối khi chưa có chỉ mục V700"
grep -E '^CREATE INDEX' -A2 "$ROOT/migrations/migration_v700_aka_assistant_sales_today_index.sql" | grep -v '^--$' | paste -sd' ' | sed 's/; /;\n/g' \
  | while IFS= read -r stmt; do [ -n "$stmt" ] && psql_ -c "$stmt" >/dev/null; done
fp() { psql_ -At -c "SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('$1')"; }
ITEM='private.aka_agent_proactive_item(private.auto_assistant_signals)'
CONTROL='public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)'
CON() { psql_ -At -c "SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ' | ' ORDER BY conname) FROM pg_constraint WHERE conname IN ('auto_assistant_signals_code_check', 'auto_assistant_signal_prefs_code_check')"; }
ITEM_BEFORE="$(fp "$ITEM")"; CONTROL_BEFORE="$(fp "$CONTROL")"; CON_BEFORE="$(CON)"
psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null
echo "ok  - V701 applied"
out="$(psql_ -At -f "$DIR/v701-checks.sql" 2>&1)" || { echo "$out" | tail -12; echo FAIL; exit 1; }
grep -E '^ok' <<<"$out"
grep -q '^DONE$' <<<"$out" || { echo "FAIL: bộ kiểm không chạy hết"; exit 1; }
echo "($(grep -c '^ok' <<<"$out") ca)"
psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201120000', 'migration_v701_aka_assistant_reply_waiting', '{}')" >/dev/null
if psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null 2>&1; then echo "FAIL: apply lại không bị từ chối"; exit 1; fi
echo "ok  - apply lại bị từ chối"
psql_ -f "$ROOT/migrations/rollback_v701_aka_assistant_reply_waiting.sql" >/dev/null
[ "$(fp "$ITEM")" = "$ITEM_BEFORE" ] && [ "$(fp "$CONTROL")" = "$CONTROL_BEFORE" ] || { echo "FAIL: gỡ không trả đúng thân hàm"; exit 1; }
[ "$(CON)" = "$CON_BEFORE" ] || { echo "FAIL: gỡ không trả đúng ràng buộc"; exit 1; }
[ "$(psql_ -At -c "SELECT count(*) FROM pg_proc WHERE proname IN ('aka_agent_proactive_detect_replies', 'aka_agent_sales_today_allowed')")" = 0 ] \
  || { echo "FAIL: còn hàm V701"; exit 1; }
[ "$(psql_ -At -c "SELECT count(*) FROM private.auto_assistant_signals WHERE code = 'A5'")" = 0 ] || { echo "FAIL: còn tín hiệu A5"; exit 1; }
echo "ok  - gỡ: thân hàm, ràng buộc như V697, không còn hàm / tín hiệu A5"
psql_ -c "DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v701_aka_assistant_reply_waiting'" >/dev/null
psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null
echo "ok  - apply lại sau khi gỡ"
# Gỡ V700: từ chối khi V701 còn; gỡ V701 rồi V700 thì hết hàm / bảng / cột / công tắc; apply lại V700 sau đó được.
if psql_ -f "$ROOT/migrations/rollback_v700_aka_assistant_sales_today.sql" >/dev/null 2>&1; then echo "FAIL: gỡ V700 khi V701 còn"; exit 1; fi
psql_ -f "$ROOT/migrations/rollback_v701_aka_assistant_reply_waiting.sql" >/dev/null
psql_ -f "$ROOT/migrations/rollback_v700_aka_assistant_sales_today.sql" >/dev/null
psql_ -c "DROP INDEX CONCURRENTLY IF EXISTS public.auto_campaign_engagement_responded_v700" >/dev/null
psql_ -c "DROP INDEX CONCURRENTLY IF EXISTS public.auto_campaign_engagement_friended_v700" >/dev/null
[ "$(psql_ -At -c "SELECT count(*) FROM pg_proc WHERE proname IN ('aka_agent_assistant_sales_today_v1', 'aka_agent_assistant_business_profile_v1', 'aka_agent_followup_campaign_engagement', 'aka_agent_reply_kind')")" = 0 ] \
  && [ "$(psql_ -At -c "SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.auto_campaign_detail_zalo_engagement'::regclass AND attname IN ('followed_up_at', 'reply_kind') AND NOT attisdropped")" = 0 ] \
  && [ "$(psql_ -At -c "SELECT to_regclass('private.auto_assistant_business_profiles') IS NULL AND NOT EXISTS (SELECT 1 FROM auto_system_settings WHERE key = 'ai_assistant.sales_today')")" = t ] \
  || { echo "FAIL: gỡ V700 còn sót"; exit 1; }
psql_ -c "DELETE FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v70%'" >/dev/null
psql_ -f "$ROOT/migrations/migration_v700_aka_assistant_sales_today.sql" >/dev/null
echo "ok  - gỡ V700 sau V701, apply lại V700"
echo PASS

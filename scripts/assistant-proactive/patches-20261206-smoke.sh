#!/usr/bin/env bash
# Hai bản vá ngoài kho áp lên akachat 06/12/2026 (migrations/snapshots/assistant-proactive-email-20261206/README.md): "email ngay"
# (tick) và A6 "Email nhận thông báo đang lỗi" (tick, item, control RPC, hai ràng buộc, hai hàm mới). Kiểm trên cụm PostgreSQL tạm:
#   1. V697 → V700 → chỉ mục V700 → V701 của kho này ra đúng các hàm mà hai bản vá đọc trên production trước khi áp (md5
#      pg_get_functiondef), tức là nguồn trong kho + hai bản vá = production;
#   2. áp hai bản vá theo hai thứ tự đều ra đúng bản chụp production live-20261206.json (định nghĩa hàm, ràng buộc, quyền);
#   3. bản gỡ V701 / V697 từ chối khi còn bản vá A6; gỡ hai bản vá trả đúng md5 trước, sau đó gỡ V701 được như cũ.
# Tệp SQL của hai bản vá là bản chép nguyên văn từ akaAgentWebApp (md5 = sổ migration), không sửa.
# Dùng: bash scripts/assistant-proactive/patches-20261206-smoke.sh
set -euo pipefail
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55706}"
source "$(dirname "$0")/pgbase.sh"
trap 'stop_pg; rm -rf "$TMP"' EXIT
SNAP="$ROOT/migrations/snapshots/assistant-proactive-email-20261206"
DIR="$ROOT/scripts/assistant-sales-today"
LIVE="$SNAP/live-20261206.json"
n=0
ok() { n=$((n + 1)); echo "ok  - $1"; }
fail() { echo "FAIL: $1"; exit 1; }

# Bản chép phải đúng md5 sổ migration production (apply-receipt.json).
for pair in migration_proactive_email_new.sql:c90e4759ca6df71f6a8dd8d48083cb28 migration_proactive_email_loi.sql:4ff4a02a4f052cda528dbbc13d3558e0 \
            rollback_proactive_email_new.sql:d71a452325060d37de18d088e109dfde rollback_proactive_email_loi.sql:7281d12611666006060d7a07f5a4e1f9; do
  [ "$(md5sum "$SNAP/${pair%%:*}" | cut -d' ' -f1)" = "${pair##*:}" ] || fail "${pair%%:*} khác bản đã áp"
done
ok "bốn tệp bản vá đúng md5 đã áp / đã kiểm"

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
# Bảng do bộ đọc thư báo lỗi của SqlServerDashboard ghi (cột như production 06/12/2026); hàm trạng thái A6 (LANGUAGE sql) đọc nó.
psql_ >/dev/null <<'SQL'
CREATE TABLE public.aka_email_loi (
  email text PRIMARY KEY, is_email_loi boolean NOT NULL DEFAULT true, loai_loi text NOT NULL, chan_den timestamptz, ma_loi text,
  smtp_code integer, chi_tiet text, tieu_de_thu text, so_lan_loi integer NOT NULL DEFAULT 1, lan_dau_at timestamptz NOT NULL DEFAULT now(),
  lan_cuoi_at timestamptz NOT NULL DEFAULT now(), nguon text NOT NULL DEFAULT 'bounce', go_co_at timestamptz, go_co_boi text,
  updated_at timestamptz NOT NULL DEFAULT now());
SQL

TICK='private.aka_agent_proactive_tick(timestamptz)'
ITEM='private.aka_agent_proactive_item(private.auto_assistant_signals)'
CONTROL='public.aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)'
RECORD='private.aka_agent_proactive_record(bigint,bigint,text,text,bigint,bigint,jsonb,text,bigint)'
ROUTE='private.aka_agent_proactive_route(bigint,bigint,text)'
DETECT='private.aka_agent_proactive_detect_email_loi(timestamptz,integer)'
NOTICES='public.aka_agent_notification_email_loi_notices(text[])'
def() { psql_ -At -c "SELECT coalesce(md5(pg_get_functiondef(to_regprocedure('$1'))), 'none')"; }
state() { echo "$(def "$TICK") $(def "$ITEM") $(def "$CONTROL") $(def "$DETECT") $(def "$NOTICES")"; }
CON() { psql_ -At -c "SELECT string_agg(conrelid::regclass::text || '.' || conname || ':' || pg_get_constraintdef(oid), ' | ' ORDER BY conname) FROM pg_constraint WHERE conname IN ('auto_assistant_signals_code_check', 'auto_assistant_signal_prefs_code_check')"; }
live_state() { python3 -I -c '
import json, sys
d = {f["signature"]: f["functiondef_md5"] for f in json.load(open(sys.argv[1]))["functions"]}
print(" ".join(d[k] for k in ("private.aka_agent_proactive_tick(timestamp with time zone)", "private.aka_agent_proactive_item(private.auto_assistant_signals)",
  "aka_agent_control_assistant_proactive(bigint,bigint,text,jsonb)", "private.aka_agent_proactive_detect_email_loi(timestamp with time zone,integer)",
  "aka_agent_notification_email_loi_notices(text[])")))' "$LIVE"; }
live_con() { python3 -I -c '
import json, sys
c = sorted(json.load(open(sys.argv[1]))["constraints"], key=lambda c: c["name"])
print(" | ".join(x["table"] + "." + x["name"] + ":" + x["definition"] for x in c))' "$LIVE"; }
# Hàm trong bản chụp phải trùng từng ký tự với hàm dựng lại (md5 có thể trùng mà chữ khác thì không, nhưng so cả chữ cho chắc).
same_text() { python3 -I -c '
import json, subprocess, sys
live, psql = sys.argv[1], sys.argv[2:]
for f in json.load(open(live))["functions"]:
    sig = f["signature"].replace("'"'"'", "'"'"''"'"'")
    got = subprocess.run(psql + ["-At", "-c", "SELECT pg_get_functiondef(to_regprocedure('"'"'%s'"'"'))" % sig], capture_output=True, text=True, check=True).stdout
    if got.rstrip("\n") != f["definition"].rstrip("\n"):
        sys.exit("khác bản chụp: " + f["signature"])
' "$LIVE" "$BIN/psql" -X -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q; }
acl() { psql_ -At -c "SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, '') || '@' || pg_get_userbyid(p.proowner), ' | ' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.oid IN (to_regprocedure('$TICK'), to_regprocedure('$ITEM'), to_regprocedure('$CONTROL'), to_regprocedure('$DETECT'), to_regprocedure('$NOTICES'))"; }
live_acl() { python3 -I -c '
import json, sys
a = sorted(json.load(open(sys.argv[1]))["acl"], key=lambda a: a["signature"])
print(" | ".join(x["signature"] + "=" + x["proacl"] + "@" + x["owner"] for x in a))' "$LIVE"; }

# 1. Nguồn trong kho = bản production mà hai bản vá đọc trước khi áp.
[ "$(def "$TICK")" = 20a503a99217495d3c15fa33f4f60ad5 ] || fail "tick sau V697 / V701 khác production 06/12 ($(def "$TICK"))"
[ "$(def "$ITEM")" = 99949284971f3e24897ea2e1b3bf6a8a ] || fail "item sau V701 khác production 06/12 ($(def "$ITEM"))"
[ "$(def "$CONTROL")" = 2f9a6863d3426ce6d27c7ee9a21264c5 ] || fail "control RPC sau V701 khác production 06/12 ($(def "$CONTROL"))"
[ "$(def "$RECORD")" = fc0d9d4a9e3ff447a257741fcce057a4 ] && [ "$(def "$ROUTE")" = bbdf1c8349655b1a831100717cca2cee ] || fail "record / route khác production 06/12"
ok "V697 + V700 + V701 ra đúng tick / item / control / record / route production đọc 06/12 (trước bản vá)"
BEFORE="$(state)"
LIVE_STATE="$(live_state)"; LIVE_CON="$(live_con)"

check_live() { # check_live <nhãn>
  [ "$(state)" = "$LIVE_STATE" ] || fail "$1: md5 khác bản chụp production ($(state))"
  [ "$(CON)" = "$LIVE_CON" ] || fail "$1: ràng buộc khác bản chụp production ($(CON))"
  same_text || fail "$1: chữ hàm khác bản chụp"
  ok "$1: năm hàm + hai ràng buộc trùng bản chụp production live-20261206.json"
}
back_before() { # back_before <nhãn>
  [ "$(state)" = "$BEFORE" ] || fail "$1: gỡ không trả đúng md5 trước ($(state))"
  ok "$1: trả đúng md5 trước (hai hàm mới đã xoá)"
}

# 2. Thứ tự đã áp trên production: email ngay → A6.
psql_ -f "$SNAP/migration_proactive_email_new.sql" >/dev/null
psql_ -f "$SNAP/migration_proactive_email_loi.sql" >/dev/null
check_live "email ngay → A6"
[ "$(acl)" = "$(live_acl)" ] || fail "quyền / chủ hàm khác bản chụp: $(acl) ≠ $(live_acl)"
ok "quyền và chủ của năm hàm như production"

# 3. Bản gỡ V701 / V697 không được chạy khi còn bản vá A6 (sẽ xoá nhánh A6 trong khi hàm dò A6 vẫn chạy).
out="$(psql_ -f "$ROOT/migrations/rollback_v701_aka_assistant_reply_waiting.sql" 2>&1 || true)"
grep -q 'còn bản vá A6' <<<"$out" || { echo "$out" | tail -5; fail "gỡ V701 không bị chặn khi còn A6"; }
[ "$(state)" = "$LIVE_STATE" ] || fail "gỡ V701 bị chặn mà vẫn đổi hàm"
ok "gỡ V701 từ chối khi còn bản vá A6, không đổi gì"
out="$(psql_ -f "$ROOT/migrations/rollback_v697_aka_assistant_proactive.sql" 2>&1 || true)"
grep -q 'còn bản vá A6' <<<"$out" || { echo "$out" | tail -5; fail "gỡ V697 không bị chặn khi còn A6"; }
[ "$(state)" = "$LIVE_STATE" ] && [ "$(psql_ -At -c "SELECT to_regclass('private.auto_assistant_signals') IS NOT NULL")" = t ] || fail "gỡ V697 bị chặn mà vẫn đổi"
ok "gỡ V697 từ chối khi còn bản vá A6, không đổi gì"

psql_ -f "$SNAP/rollback_proactive_email_loi.sql" >/dev/null
psql_ -f "$SNAP/rollback_proactive_email_new.sql" >/dev/null
back_before "gỡ A6 rồi email ngay"

# 4. Thứ tự ngược (A6 trước) ra cùng bản.
psql_ -f "$SNAP/migration_proactive_email_loi.sql" >/dev/null
psql_ -f "$SNAP/migration_proactive_email_new.sql" >/dev/null
check_live "A6 → email ngay"
psql_ -f "$SNAP/rollback_proactive_email_new.sql" >/dev/null
psql_ -f "$SNAP/rollback_proactive_email_loi.sql" >/dev/null
back_before "gỡ email ngay rồi A6"

# 5. Còn dòng mã A6 (tin đã gửi; bản gỡ A6 giữ ràng buộc nới) thì gỡ V701 cũng dừng, câu báo chỉ cách thu hẹp.
psql_ -c "INSERT INTO private.auto_assistant_signals (staff_id, organization_id, code, subject_key, status) VALUES (1, 1, 'A6', 'x@example.com', 'resolved')" >/dev/null
out="$(psql_ -f "$ROOT/migrations/rollback_v701_aka_assistant_reply_waiting.sql" 2>&1 || true)"
grep -q 'còn dòng mã A6' <<<"$out" || { echo "$out" | tail -5; fail "gỡ V701 không báo dòng A6"; }
psql_ -c "DELETE FROM private.auto_assistant_signals WHERE code = 'A6'" >/dev/null
ok "gỡ V701 từ chối khi còn dòng mã A6"

# 6. Hết bản vá thì gỡ V701 như trước (thân hàm / ràng buộc về V697).
psql_ -f "$ROOT/migrations/rollback_v701_aka_assistant_reply_waiting.sql" >/dev/null
[ "$(psql_ -At -c "SELECT string_agg(pg_get_constraintdef(oid), ' | ' ORDER BY conname) FROM pg_constraint WHERE conname IN ('auto_assistant_signals_code_check', 'auto_assistant_signal_prefs_code_check')")" \
  = "CHECK ((code = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text]))) | CHECK ((code = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text])))" ] \
  || fail "gỡ V701 không trả ràng buộc về V697"
ok "gỡ hai bản vá rồi gỡ V701 được như trước"
echo "PASS ($n ca)"

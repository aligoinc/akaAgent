#!/usr/bin/env bash
# Vòng kiểm thử V794 + từ chối nhận email + cài đặt tắt email trên cụm PostgreSQL tạm (không chạm DB thật).
#   NOTIFY_PG_TMP=<thư mục user postgres đọc được> WEBAPP_REPO=<akaAgentWebApp> VONG_OUT=<thư mục kết quả> \
#     bash scripts/notification-expired-stop/vong/vong.sh <seed> [<seed> ...]
# Mỗi seed: dựng lại nền (V739 + hàm làm sạch email + từ chối nhận email của akaAgentWebApp + V794, md5 = production),
# sinh thế giới + đáp án độc lập (vong.py), chạy kịch bản bằng hàm thật, so khớp. Thoát khác 0 nếu có lệch.
set -uo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
source "$DIR/../../ai-core/pgbase-v739.sh"
WEBAPP="${WEBAPP_REPO:-$ROOT/../akaagentwebapp}"
OUT="${VONG_OUT:-$TMP/out}"
trap 'stop_pg' EXIT
md5f() { psql_ -At -c "SELECT md5(pg_get_functiondef('$1'::regprocedure))"; }
nen() {
  # Nền V739 (thông báo + V621/V622/V624/V697/V700/V701/V728 + V739): đủ năm hàm V794 sửa, trùng md5 production.
  base_v739 >/dev/null 2>&1
  psql_ -f "$ROOT/migrations/migration_v739_ai_core.sql" >/dev/null 2>&1
  psql_ -c "ALTER TABLE public.auto_email_notification_settings ADD COLUMN IF NOT EXISTS auto_email_filled_at timestamptz" >/dev/null
  psql_ -f "$DIR/nen_clean_email.sql" >/dev/null
  # Production có ràng buộc đã kiểm (VALID); nền cục bộ dựng NOT VALID — dựng lại như production trước khi áp từ chối nhận email.
  psql_ -c "ALTER TABLE public.auto_email_notification_settings DROP CONSTRAINT auto_email_notification_settings_client_check;
    ALTER TABLE public.auto_email_notification_settings ADD CONSTRAINT auto_email_notification_settings_client_check
    CHECK (updated_by_client IS NULL OR updated_by_client = ANY (ARRAY['web','ios','desktop','legacy','system','default_seed']))" >/dev/null
  psql_ -f "$WEBAPP/scripts/sql/notification-email-opt-out/migration_notification_email_opt_out.sql" >/dev/null
  psql_ -f "$ROOT/migrations/migration_v794_notification_stop_when_expired.sql" >/dev/null
  # Hàm thật trên production 14/12/2026 (fanout / lập lịch là đích của V794).
  local want="private.aka_agent_notification_fanout(bigint)=${VONG_FANOUT_MD5:-a4cde0e7a12621da5e0db6c5f2ac30e8}
private.aka_agent_notification_schedule_reports(timestamp with time zone)=${VONG_REPORTS_MD5:-eb10ef5a029e74869b40d9a5502188a2}
private.aka_agent_proactive_emit(bigint,bigint,bigint[],text,boolean,boolean,timestamp with time zone)=46a7e85b820acd44bc0587f7773e9d5a
private.aka_agent_ai_assistant_notify(bigint)=c6c2c0a83055e4956623a623c4d842f0
private.ai_core_emit(bigint,boolean,timestamp with time zone)=33a8301df20f8b22acf15c08e4ca9d6d
public.aka_agent_notification_email_opt_out(bigint,bigint,text,text,bigint)=86793f24373f6e8c57cc16ef80c5f1d1
private.aka_agent_notification_clean_email(text)=93b63acd6fa5bf26dc5212e5524efdb0
private.aka_agent_notification_refresh_channel_state(bigint,text)=f66df4c38714c4bf08cc89fdb9a4f116
private.aka_agent_notification_settings_before()=16d3b24203525e5208d83f01bafa8f86
private.aka_agent_notification_settings_after()=c9b392d39841f6781f2e11b0278ec95c"
  while IFS='=' read -r sig m; do
    [ "$(md5f "$sig")" = "$m" ] || { echo "NỀN KHÁC PRODUCTION: $sig $(md5f "$sig") (cần $m)"; exit 2; }
  done <<<"$want"
  # Đột biến (chỉ để chứng minh bộ kiểm bắt được lỗi): tệp SQL chạy sau khi dựng nền.
  if [ -n "${VONG_DOT_BIEN:-}" ]; then psql_ -f "$VONG_DOT_BIEN" >/dev/null; fi
}
DUMP="SELECT json_build_object(
 'today', to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
 'morning', (SELECT json_agg(staff_id || ':' || event_type) FROM public.auto_notifications WHERE dedupe_key LIKE 'sched:%'),
 'notes', (SELECT json_object_agg(n.dedupe_key, json_build_object('email_state', n.email_state, 'push_state', n.push_state,
     'last_error', n.last_error, 'deliveries', (SELECT json_agg(d.channel || '|' || d.destination || '|' || d.status || '|' ||
     coalesce(d.last_error_code, 'None')) FROM public.auto_notification_deliveries d WHERE d.notification_id = n.id)))
   FROM public.auto_notifications n),
 'optouts', (SELECT json_agg(result ORDER BY phase = 'sau', seq) FROM vong_optout),
 'settings', (SELECT json_object_agg(staff_id::text, json_build_object('recipients', recipient_emails, 'verified', verified_emails,
     'is_enabled', is_enabled)) FROM public.auto_email_notification_settings))"
rc=0
for seed in "$@"; do
  d="$OUT/$seed"; mkdir -p "$d"
  if [ -n "${VONG_MAU_THAT:-}" ]; then
    python3 "$DIR/vong.py" that "$VONG_MAU_THAT" "$seed" "$d" || { rc=1; continue; }   # mẫu production đã ẩn danh (không commit)
  else
    python3 "$DIR/vong.py" gen "$seed" "$d" || { rc=1; continue; }
  fi
  nen
  if ! psql_ -f "$d/world.sql" >"$d/run.log" 2>&1; then echo "seed $seed: kịch bản lỗi"; tail -5 "$d/run.log"; rc=1; continue; fi
  psql_ -At -c "$DUMP" >"$d/actual.json"
  python3 "$DIR/vong.py" cmp "$d" || rc=1
done
exit $rc

#!/usr/bin/env bash
# Kiểm V691 trên PostgreSQL cục bộ: thân hàm V368 (= production 30/11/2026) → V691 → gỡ → V691 lại.
#   bash scripts/email-tracking-v691-smoke.sh   (PGBIN mặc định /usr/lib/postgresql/16/bin)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
WORK="$(mktemp -d)"
PORT="${PORT:-55691}"
cleanup() { "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

if [ "$(id -u)" = "0" ]; then RUN=(runuser -u postgres --); chown -R postgres "$WORK"; else RUN=(); fi
export LC_ALL=C
"${RUN[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
PSQL=("${RUN[@]}" "$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt)

node "$ROOT/scripts/build-v691-sql.cjs" >/dev/null
V368_FNS="$WORK/v368_fns.sql"
python3 - "$ROOT/migrations/migration_v368_email_status_observations.sql" "$V368_FNS" <<'PY'
import re, sys
s = open(sys.argv[1], encoding='utf-8').read()
out = []
for name in ['aka_agent_mark_email_click', 'aka_agent_mark_email_open', 'aka_agent_project_linked_email_status_v366']:
    m = re.search(r'(CREATE OR REPLACE FUNCTION public\.' + name + r'\(.*?\$function\$.*?\$function\$\n;)', s, re.S)
    out.append(m.group(1))
open(sys.argv[2], 'w', encoding='utf-8').write('\n\n'.join(out) + '\n')
PY
chmod a+r "$WORK"/*.sql

"${PSQL[@]}" <<'SQL'
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
CREATE TABLE public.auto_status (id bigint PRIMARY KEY, code text, component_type text);
INSERT INTO public.auto_status VALUES (1,'campaign_detail_success','campaign_detail'),(2,'campaign_detail_viewed','campaign_detail'),(3,'campaign_detail_clicked','campaign_detail');
CREATE TABLE public.auto_campaign_details (
  id bigint PRIMARY KEY, campaign_id bigint, account_id bigint, input_data_id bigint, action_code text,
  status text, status_id bigint, sub_status_id bigint, policy_snapshot jsonb, is_delete boolean DEFAULT false);
CREATE TABLE public.auto_email_message_trackings (
  id bigserial PRIMARY KEY, open_token uuid NOT NULL DEFAULT gen_random_uuid(), campaign_detail_id bigint,
  campaign_id bigint, account_id bigint, input_data_id bigint, recipient_email text, recipient_name text, subject text,
  message_id text, open_count integer NOT NULL DEFAULT 0, click_count integer NOT NULL DEFAULT 0, sent_at timestamptz,
  first_opened_at timestamptz, last_opened_at timestamptz, first_clicked_at timestamptz, last_clicked_at timestamptz,
  last_open_user_agent text, last_click_user_agent text, is_delete boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.auto_email_link_trackings (
  id bigserial PRIMARY KEY, message_tracking_id bigint, link_index integer, original_url text,
  click_token uuid NOT NULL DEFAULT gen_random_uuid(), click_count integer NOT NULL DEFAULT 0,
  first_clicked_at timestamptz, last_clicked_at timestamptz, last_click_user_agent text,
  is_delete boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE ROLE service_role;
SQL
"${PSQL[@]}" -f "$V368_FNS"
"${PSQL[@]}" <<'SQL'
CREATE TRIGGER trg_aka_agent_project_linked_email_status_v366 AFTER INSERT OR UPDATE OF campaign_detail_id
  ON public.auto_email_message_trackings FOR EACH ROW EXECUTE FUNCTION aka_agent_project_linked_email_status_v366();
GRANT EXECUTE ON FUNCTION public.aka_agent_mark_email_open(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.aka_agent_mark_email_click(text,text) TO service_role;
SQL

PASS=0
check() { # check <mô tả> <SQL trả 't'>
  local got; got="$("${PSQL[@]}" -c "$2")"
  if [ "$got" = "t" ]; then PASS=$((PASS + 1)); echo "PASS $1"; else echo "FAIL $1 (got: $got)"; exit 1; fi
}

apply_v691() {
  "${PSQL[@]}" -f "$ROOT/migrations/migration_v691_email_tracking_ignore_prefetch.sql"
  "${PSQL[@]}" -c "INSERT INTO supabase_migrations.schema_migrations VALUES (to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),'migration_v691_email_tracking_ignore_prefetch',NULL)"
}

seed() { # 4 thư: đã gửi 10 phút trước / vừa gửi / chưa đánh dấu gửi xong / bản chép để thử chuỗi nhận dạng
  "${PSQL[@]}" <<'SQL'
TRUNCATE public.auto_email_link_trackings, public.auto_email_message_trackings, public.auto_campaign_details;
INSERT INTO public.auto_campaign_details (id, campaign_id, action_code, status, status_id, policy_snapshot)
SELECT g, 1, 'email_send', 'thành công', 1, '{"operationState":"committed"}' FROM generate_series(1,4) g;
INSERT INTO public.auto_email_message_trackings (id, open_token, campaign_detail_id, campaign_id, sent_at) VALUES
 (1, '11111111-1111-1111-1111-111111111111', 1, 1, now() - interval '10 minutes'),
 (2, '22222222-2222-2222-2222-222222222222', 2, 1, now() - interval '5 seconds'),
 (3, '33333333-3333-3333-3333-333333333333', NULL, 1, NULL),
 (4, '44444444-4444-4444-4444-444444444444', 4, 1, now() - interval '10 minutes');
INSERT INTO public.auto_email_link_trackings (id, message_tracking_id, link_index, original_url, click_token) VALUES
 (1, 1, 0, 'https://example.com/a', 'aaaaaaaa-1111-1111-1111-111111111111'),
 (2, 2, 0, 'https://example.com/b', 'aaaaaaaa-2222-2222-2222-222222222222');
-- Sau V691 trigger ghi sent_confirmed_at = giờ chèn; đặt lại theo sent_at để mô phỏng thư đã gửi từ trước.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'auto_email_message_trackings' AND column_name = 'sent_confirmed_at') THEN
    EXECUTE 'UPDATE public.auto_email_message_trackings SET sent_confirmed_at = sent_at';
  END IF;
END $$;
SQL
}

run_cases() {
  local label="$1"
  seed
  local real_ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
  local bot_ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0"
  "${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('11111111-1111-1111-1111-111111111111', '$real_ua')" >/dev/null
  "${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('22222222-2222-2222-2222-222222222222', '$real_ua')" >/dev/null
  "${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('33333333-3333-3333-3333-333333333333', '$real_ua')" >/dev/null
  "${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('44444444-4444-4444-4444-444444444444', '$bot_ua')" >/dev/null
  check "$label: thư gửi 10 phút trước, mở bằng trình duyệt thường → đã xem" \
    "SELECT open_count = 1 AND prefetch_open_count = 0 FROM public.auto_email_message_trackings WHERE id = 1"
  check "$label: thư gửi 10 phút trước → trạng thái phụ đã xem" \
    "SELECT sub_status_id = 2 FROM public.auto_campaign_details WHERE id = 1"
  check "$label: mở 5 giây sau khi gửi → bỏ qua, không đã xem" \
    "SELECT open_count = 0 AND prefetch_open_count = 1 AND first_opened_at IS NULL FROM public.auto_email_message_trackings WHERE id = 2"
  check "$label: mở 5 giây sau khi gửi → trạng thái phụ trống" \
    "SELECT sub_status_id IS NULL FROM public.auto_campaign_details WHERE id = 2"
  check "$label: mở khi app chưa đánh dấu gửi xong → bỏ qua" \
    "SELECT open_count = 0 AND prefetch_open_count = 1 FROM public.auto_email_message_trackings WHERE id = 3"
  check "$label: chuỗi nhận dạng Chrome 42 + Edge 12 → bỏ qua dù đã 10 phút" \
    "SELECT open_count = 0 AND prefetch_open_count = 1 AND last_prefetch_open_user_agent LIKE '%Edge/12.246%' FROM public.auto_email_message_trackings WHERE id = 4"

  # Bấm link
  check "$label: bấm link 5 giây sau khi gửi → vẫn trả link gốc" \
    "SELECT ok AND original_url = 'https://example.com/b' FROM public.aka_agent_mark_email_click('aaaaaaaa-2222-2222-2222-222222222222', '$real_ua')"
  check "$label: bấm link 5 giây sau khi gửi → không đã click" \
    "SELECT m.click_count = 0 AND m.prefetch_click_count = 1 AND l.click_count = 0 AND d.sub_status_id IS NULL
     FROM public.auto_email_message_trackings m JOIN public.auto_email_link_trackings l ON l.message_tracking_id = m.id
     JOIN public.auto_campaign_details d ON d.id = m.campaign_detail_id WHERE m.id = 2"
  check "$label: bấm link 10 phút sau khi gửi → đã click" \
    "SELECT ok AND original_url = 'https://example.com/a' FROM public.aka_agent_mark_email_click('aaaaaaaa-1111-1111-1111-111111111111', '$real_ua')"
  check "$label: bấm link 10 phút sau → trạng thái phụ đã click" \
    "SELECT m.click_count = 1 AND d.sub_status_id = 3 FROM public.auto_email_message_trackings m
     JOIN public.auto_campaign_details d ON d.id = m.campaign_detail_id WHERE m.id = 1"
  # Sau 60 giây người đọc mở lại thư đã bị bỏ qua lần đầu → đã xem.
  "${PSQL[@]}" -c "UPDATE public.auto_email_message_trackings SET sent_at = now() - interval '2 minutes', sent_confirmed_at = now() - interval '2 minutes' WHERE id = 2"
  "${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('22222222-2222-2222-2222-222222222222', '$real_ua')" >/dev/null
  check "$label: mở lại sau 60 giây → đã xem, giữ số lượt bỏ qua" \
    "SELECT m.open_count = 1 AND m.prefetch_open_count = 1 AND d.sub_status_id = 2
     FROM public.auto_email_message_trackings m JOIN public.auto_campaign_details d ON d.id = m.campaign_detail_id WHERE m.id = 2"
  # Liên kết dòng lịch sử sau một lượt bỏ qua: trigger V366 không được đánh đã xem.
  "${PSQL[@]}" <<'SQL'
INSERT INTO public.auto_campaign_details (id, campaign_id, action_code, status, status_id, policy_snapshot)
VALUES (9, 1, 'email_send', 'thành công', 1, '{"operationState":"committed"}');
INSERT INTO public.auto_email_message_trackings (id, open_token, campaign_id, sent_at)
VALUES (9, '99999999-9999-9999-9999-999999999999', 1, NULL);
SELECT public.aka_agent_mark_email_open('99999999-9999-9999-9999-999999999999', 'x');
UPDATE public.auto_email_message_trackings SET campaign_detail_id = 9, sent_at = now() WHERE id = 9;
SQL
  check "$label: lượt bỏ qua trước khi liên kết dòng lịch sử → không đã xem" \
    "SELECT sub_status_id IS NULL FROM public.auto_campaign_details WHERE id = 9"
  check "$label: token sai vẫn trả ok=false" \
    "SELECT NOT ok FROM public.aka_agent_mark_email_open('not-a-uuid', 'x')"
}

old_acl="$("${PSQL[@]}" -c "SELECT string_agg(proacl::text, '|' ORDER BY proname) FROM pg_proc WHERE proname IN ('aka_agent_mark_email_open','aka_agent_mark_email_click')")"
apply_v691
run_cases "V691"
check "V691: quyền EXECUTE giữ nguyên" \
  "SELECT string_agg(proacl::text, '|' ORDER BY proname) = '$old_acl' FROM pg_proc WHERE proname IN ('aka_agent_mark_email_open','aka_agent_mark_email_click')"

if "${PSQL[@]}" -f "$ROOT/migrations/migration_v691_email_tracking_ignore_prefetch.sql" >/dev/null 2>&1; then
  echo "FAIL apply lại phải bị từ chối"; exit 1
else PASS=$((PASS + 1)); echo "PASS apply lại bị từ chối"; fi

"${PSQL[@]}" -f "$ROOT/migrations/rollback_v691_email_tracking_ignore_prefetch.sql"
check "Gỡ: thân hàm về V368" \
  "SELECT bool_and(md5(prosrc) IN ('c2a7fb945f665c64b9d1929b46a4c018','73e94921ea3b83c249e9943a2ec5de69')) FROM pg_proc WHERE proname IN ('aka_agent_mark_email_open','aka_agent_mark_email_click')"
check "Gỡ: bỏ cột prefetch_* / sent_confirmed_at, trigger, hàm trigger" \
  "SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'auto_email_message_trackings' AND (column_name LIKE '%prefetch%' OR column_name = 'sent_confirmed_at')) = 0
     AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_aka_agent_email_tracking_sent_confirmed')
     AND to_regprocedure('public.aka_agent_email_tracking_stamp_sent_confirmed()') IS NULL"
seed
"${PSQL[@]}" -c "SELECT public.aka_agent_mark_email_open('22222222-2222-2222-2222-222222222222', 'x')" >/dev/null
check "Gỡ: hành vi cũ (mở 5 giây sau vẫn đã xem)" \
  "SELECT sub_status_id = 2 FROM public.auto_campaign_details WHERE id = 2"

apply_v691
run_cases "V691 lần 2"
echo "OK $PASS khẳng định"

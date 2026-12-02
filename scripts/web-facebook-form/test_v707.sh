#!/usr/bin/env bash
# Kiểm V707 trên PostgreSQL cục bộ (bản 16+): bash scripts/web-facebook-form/test_v707.sh
# Dựng như test_v696.sh, apply V696 rồi V707 (hàm gắn Nhóm data thay bằng bản giả làm đúng các bước V707 dựa vào), chạy các ca, gỡ, apply lại.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DIR="$(mktemp -d)"
PORT="${PGPORT_TEST:-55505}"
cleanup() { "$PGBIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
RUNAS=""
if [ "$(id -u)" = "0" ]; then chown -R postgres "$DIR" 2>/dev/null || true; RUNAS="runuser -u postgres --"; fi
LC_ALL=C $RUNAS "$PGBIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
LC_ALL=C $RUNAS "$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
PSQL="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U postgres -d postgres"
$PSQL <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE aka_agent_desktop; CREATE ROLE aka_agent_chat_api;
CREATE SCHEMA private; CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text primary key, name text, statements text[]);
CREATE TABLE auto_system_settings (key text primary key, value text, description text, is_secret boolean, is_active boolean);
CREATE TABLE org_staff (id bigint primary key, organization_id bigint, is_active boolean, is_admin_akabiz boolean);
CREATE TABLE org_organization_product (id bigserial primary key, organization_id bigint, product_id bigint, is_deleted boolean default false, expiration_date timestamptz);
CREATE TABLE auto_campaign_actions (id text primary key, flatform_type text, is_active boolean default true, is_delete boolean default false, allow_secondary_account boolean default false);
CREATE TABLE auto_accounts (id bigint primary key, flatform_type text, staff_id bigint, organization_id bigint, is_active boolean default true, is_delete boolean default false);
CREATE TABLE auto_account_contacts (id bigserial primary key, account_id bigint, contact_type text, name text, uid text, is_delete boolean default false);
CREATE TABLE auto_campaigns (id bigserial primary key, name text not null, action_id text, account_id bigint, secondary_account_id bigint, status text not null,
  schedule timestamptz, original_schedule timestamptz, content text, schedule_type text, schedule_end_date timestamptz, daily_stop_time time,
  schedule_days text, schedule_week_days text, continue_next_day boolean, refresh_data boolean, extra_settings jsonb, images jsonb, log text,
  is_delete boolean, staff_id bigint, organization_id bigint, data_target_source_mode text not null default 'direct', provisioning_state text not null default 'ready',
  control_idempotency_key text, created_at timestamptz, updated_at timestamptz, note text, completed_at timestamptz,
  runtime_claim_token uuid, runtime_unit_token uuid);
CREATE UNIQUE INDEX uq_ctl ON auto_campaigns (staff_id, control_idempotency_key) WHERE control_idempotency_key IS NOT NULL;
CREATE TABLE auto_campaign_input_data (id bigserial primary key, campaign_id bigint, input_id bigint, name text, phone text, uid text, email text,
  info1 text, info2 text, info3 text, info4 text, info5 text, status text check (status in ('chờ xử lý','tạm dừng','đang chạy','hoàn thành')),
  note text, schedule timestamptz, is_delete boolean, created_at timestamptz, control_append_idempotency_key text, control_append_row_index integer);
CREATE TABLE auto_engine_leases (account_id bigint, lane text default 'main', campaign_id bigint, expires_at timestamptz, primary key (account_id, lane));
CREATE FUNCTION public.aka_agent_lock_campaign_input_serialization(bigint) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
INSERT INTO auto_system_settings VALUES ('web.facebook_campaigns', '{"enabled":true,"organizationIds":[1,2],"facebookOnlyLogin":false}', '', false, true);
CREATE FUNCTION private.aka_agent_web_facebook_campaigns_policy(p_organization_id bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('enabled', ((s.value::jsonb)->>'enabled')::boolean AND ((s.value::jsonb)->'organizationIds') @> to_jsonb(p_organization_id), 'facebookOnlyLogin', false)
  FROM auto_system_settings s WHERE s.key = 'web.facebook_campaigns' $$;
INSERT INTO org_staff VALUES (10, 1, true, false), (11, 1, true, true), (20, 2, true, false), (30, 3, true, false);
INSERT INTO org_organization_product (organization_id, product_id, expiration_date) VALUES (1, 3, now() + interval '30 days'), (2, 10, now() - interval '3 days'), (3, 3, now() + interval '30 days');
INSERT INTO auto_campaign_actions VALUES ('facebook_group_post','facebook',true,false,true), ('facebook_timeline_post','facebook',true,false,false),
 ('facebook_comment_seeding_post','facebook',true,false,false), ('facebook_comment_seeding','facebook',true,false,false), ('facebook_join_group','facebook',true,false,false),
 ('facebook_page_post','facebook',true,false,false), ('zalo_message_phone','zalo',true,false,false);
INSERT INTO auto_accounts VALUES (100,'facebook',10,1,true,false),(101,'facebook',10,1,true,false),(102,'facebook',11,1,true,false),(103,'zalo',10,1,true,false),(104,'facebook',10,1,true,true),(200,'facebook',20,2,true,false);
INSERT INTO auto_account_contacts (account_id, contact_type, name, uid) VALUES (100, 'page', 'Trang Mẫu', '9001');
SQL
$PSQL -f "$ROOT/migrations/migration_v696_web_facebook_campaign_form.sql"
$PSQL <<'SQL'
ALTER TABLE auto_campaigns ADD COLUMN data_group_id bigint;
CREATE TABLE auto_account_contact_groups (id bigint primary key, organization_id bigint, name text, purpose text default 'data_group', is_delete boolean default false);
INSERT INTO auto_account_contact_groups VALUES (500, 1, 'Nhóm group BĐS', 'data_group', false), (501, 2, 'Nhóm tổ chức khác', 'data_group', false);
-- Bản giả của aka_agent_bind_campaign_data_group_source (v484 p2): kiểm như bản thật những điều V707 dựa vào
-- (nhóm cùng tổ chức, trạng thái gắn được, danh sách loại), ghi nguồn rồi chuyển chiến dịch về ready, ghi 2 data từ nhóm.
CREATE FUNCTION public.aka_agent_bind_campaign_data_group_source(p_staff_id bigint, p_organization_id bigint, p_request_id text, p_campaign_id bigint, p_group_id bigint, p_bundle_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_c auto_campaigns%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auto_account_contact_groups g WHERE g.id = p_group_id AND g.organization_id = p_organization_id AND g.purpose = 'data_group' AND NOT g.is_delete) THEN
    RAISE EXCEPTION 'data_group_not_found';
  END IF;
  SELECT * INTO v_c FROM auto_campaigns WHERE id = p_campaign_id AND staff_id = p_staff_id AND organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND OR v_c.is_delete THEN RAISE EXCEPTION 'data_group_campaign_not_found'; END IF;
  IF v_c.status IN ('đang chạy', 'hoàn thành') THEN RAISE EXCEPTION 'data_group_campaign_not_bindable'; END IF;
  IF v_c.action_id NOT IN ('facebook_group_post','facebook_join_group','facebook_comment_seeding','facebook_comment_seeding_post','facebook_message_uid') THEN
    RAISE EXCEPTION 'data_group_campaign_action_incompatible';
  END IF;
  UPDATE auto_campaigns SET data_target_source_mode = 'data_group', data_group_id = p_group_id, provisioning_state = 'staged' WHERE id = p_campaign_id;
  INSERT INTO auto_campaign_input_data (campaign_id, uid, name, status, is_delete, created_at)
  VALUES (p_campaign_id, 'https://www.facebook.com/groups/g1', 'G1', 'chờ xử lý', false, now()),
         (p_campaign_id, 'https://www.facebook.com/groups/g2', 'G2', 'chờ xử lý', false, now());
  UPDATE auto_campaigns SET provisioning_state = 'ready', updated_at = now() WHERE id = p_campaign_id;
  RETURN jsonb_build_object('campaign_id', p_campaign_id, 'group_id', p_group_id, 'status', 'active', 'request_id', p_request_id);
END $$;
INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201014515', 'migration_v696_web_facebook_campaign_form', NULL);
SQL
fail() { echo "FAIL: $1"; exit 1; }
pass=0
check() { local out; out=$($PSQL -tA -c "$2") || fail "$1 (lỗi SQL)"; [ "$out" = "t" ] || fail "$1 (được: $out)"; pass=$((pass+1)); echo "PASS $1"; }
expect_error() { local out; if out=$($PSQL -tA -c "$3" 2>&1); then fail "$1 (không lỗi)"; fi
  echo "$out" | grep -q "$2" || fail "$1 (lỗi khác: $out)"; pass=$((pass+1)); echo "PASS $1"; }
md5() { $PSQL -tA -c "select md5(pg_get_functiondef('public.$1'::regprocedure))"; }
CREATE_SIG='aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)'
UPDATE_SIG='aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamp with time zone,jsonb)'
APPEND_SIG='aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)'
[ "$(md5 "$CREATE_SIG")" = cd2ac5169810952aea5d7c1789d7d5ba ] && [ "$(md5 "$UPDATE_SIG")" = 4370cc7f4b617292a8f4c5c960e47b34 ] \
  && [ "$(md5 "$APPEND_SIG")" = f711695b95cd238578f5806564f006e2 ] || fail "thân V696 cục bộ khác md5 production"
echo "PASS thân V696 cục bộ = production (md5)"; pass=$((pass+1))
$PSQL -c "update auto_system_settings set value = '{\"audience\":\"all\",\"actionIds\":[\"facebook_group_post\",\"facebook_timeline_post\",\"facebook_comment_seeding_post\",\"facebook_comment_seeding\",\"facebook_join_group\"]}' where key='web.facebook_campaign_form'"
# Chiến dịch Nhóm data tạo trước V707 (như Desktop) để kiểm sửa / thêm data.
$PSQL -c "insert into auto_campaigns (id, name, action_id, account_id, status, schedule, extra_settings, images, is_delete, staff_id, organization_id, data_target_source_mode, data_group_id, provisioning_state, updated_at, refresh_data) values (9001,'Desktop nhóm data','facebook_group_post',100,'tạm dừng',now(),'{}','[]',false,10,1,'data_group',500,'ready','2026-12-01T00:00:00Z',false)"
expect_error "trước V707: sửa chiến dịch Nhóm data báo nhầm đang chạy" campaign_running "select public.aka_agent_control_facebook_campaign_update(10,1,9001,'2026-12-01T00:00:00Z','{\"name\":\"x\"}')"

SED_FILE="${MIGRATION_FILE:-$ROOT/migrations/migration_v707_web_facebook_form_data_group.sql}"
if [ -z "${SKIP_POSTFLIGHT:-}" ]; then $PSQL -f "$SED_FILE"; else sed '/^DO \$postflight\$/,/^\$postflight\$;/d' "$SED_FILE" | $PSQL; fi
$PSQL -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261202000000', 'migration_v707_web_facebook_form_data_group', NULL)"
# Sổ production có migration khác mang số gần (v705 / v706 của phiên khác): bản gỡ không được xoá nhầm.
$PSQL -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261202054652', 'migration_v705_zalo_server_release_fly_bound_orgs', NULL), ('20261202062845', 'migration_v706_aka_assistant_sales_today_fixes', NULL)"
echo "md5 create=$(md5 "$CREATE_SIG") update=$(md5 "$UPDATE_SIG") append=$(md5 "$APPEND_SIG")"

G='{"name":"Đăng nhóm data","actionId":"facebook_group_post","accountId":100,"schedule":"2026-12-03T01:00:00Z","scheduleType":"daily","continueNextDay":true,"refreshData":true,"dataGroupId":500,"extraSettings":{"enableComment":false},"images":[],"content":"Xin chào"}'
check "tạo Nhóm data: gắn nguồn trong cùng giao dịch, đếm data từ nhóm" "select (r->>'created')::boolean and (r->>'input_count')::int = 2 and (r->>'data_group_id')::bigint = 500 from (select public.aka_agent_control_facebook_campaign_create(10,1,'g1','$G','[]','chờ xử lý') r) x"
check "tạo Nhóm data: mode/nhóm/ready, refresh_data false, đúng trạng thái" "select data_target_source_mode='data_group' and data_group_id=500 and provisioning_state='ready' and refresh_data=false and status='chờ xử lý' from auto_campaigns where control_idempotency_key='g1'"
check "gửi lại cùng khoá trả chiến dịch cũ, không gắn lần hai" "select (r->>'created')::boolean = false and (select count(*) from auto_campaigns where control_idempotency_key='g1') = 1 from (select public.aka_agent_control_facebook_campaign_create(10,1,'g1','$G','[]') r) x"
expect_error "Nhóm data + data trực tiếp bị từ chối" invalid_control_campaign_payload "select public.aka_agent_control_facebook_campaign_create(10,1,'g2','$G','[{\"uid\":\"x\"}]')"
expect_error "đăng trang cá nhân không chạy bằng Nhóm data" data_group_campaign_action_incompatible "select public.aka_agent_control_facebook_campaign_create(10,1,'g3','$(echo "$G" | sed 's/facebook_group_post/facebook_timeline_post/')','[]')"
expect_error "nhóm của tổ chức khác: lỗi, không còn chiến dịch dở" data_group_not_found "select public.aka_agent_control_facebook_campaign_create(10,1,'g4','$(echo "$G" | sed 's/"dataGroupId":500/"dataGroupId":501/')','[]')"
check "không còn chiến dịch g4" "select count(*)=0 from auto_campaigns where control_idempotency_key='g4'"
expect_error "dataGroupId âm" data_group_campaign_action_incompatible "select public.aka_agent_control_facebook_campaign_create(10,1,'g5','$(echo "$G" | sed 's/"dataGroupId":500/"dataGroupId":-1/')','[]')"
check "tham gia group + comment seeding + comment bài chạy bằng Nhóm data" "select bool_and((public.aka_agent_control_facebook_campaign_create(10,1,'gx'||a,jsonb_set('$G'::jsonb,'{actionId}',to_jsonb(a)),'[]')->>'created')::boolean) from unnest(array['facebook_join_group','facebook_comment_seeding','facebook_comment_seeding_post']) a"
C='{"name":"Trực tiếp","actionId":"facebook_group_post","accountId":100,"schedule":"2026-12-03T01:00:00Z","scheduleType":"daily","refreshData":true,"extraSettings":{},"images":[],"content":"A"}'
check "không có dataGroupId: như V696 (direct, ghi data)" "select (r->>'input_count')::int = 1 and r->>'data_group_id' is null from (select public.aka_agent_control_facebook_campaign_create(10,1,'d1','$C','[{\"uid\":\"https://www.facebook.com/groups/9\"}]') r) x"
check "direct: refresh_data giữ như gửi" "select refresh_data and data_target_source_mode='direct' from auto_campaigns where control_idempotency_key='d1'"

check "sửa chiến dịch Nhóm data Desktop đã tạm dừng" "select (public.aka_agent_control_facebook_campaign_update(10,1,9001,'2026-12-01T00:00:00Z','{\"name\":\"Đổi tên\",\"refreshData\":true,\"extraSettings\":{\"a\":1}}')->>'campaign_id')::bigint = 9001"
check "sửa: refresh_data vẫn false, nguồn giữ nguyên" "select name='Đổi tên' and refresh_data=false and data_target_source_mode='data_group' and data_group_id=500 and extra_settings='{\"a\":1}' from auto_campaigns where id=9001"
UPD=$($PSQL -tA -c "select updated_at from auto_campaigns where id=9001")
expect_error "sửa: không đổi tài khoản của chiến dịch Nhóm data" data_group_account_change_not_allowed "select public.aka_agent_control_facebook_campaign_update(10,1,9001,'$UPD','{\"accountId\":101}')"
expect_error "sửa: không đổi nhóm" data_group_source_change_not_allowed "select public.aka_agent_control_facebook_campaign_update(10,1,9001,'$UPD','{\"dataGroupId\":501}')"
check "sửa: gửi đúng nhóm đang dùng thì được" "select (public.aka_agent_control_facebook_campaign_update(10,1,9001,'$UPD','{\"dataGroupId\":500}')->>'campaign_id') is not null"
$PSQL -c "update auto_campaigns set provisioning_state='staged' where id=9001"
UPD=$($PSQL -tA -c "select updated_at from auto_campaigns where id=9001")
expect_error "sửa: Nhóm data chưa sẵn sàng thì chưa sửa" campaign_running "select public.aka_agent_control_facebook_campaign_update(10,1,9001,'$UPD','{\"name\":\"y\"}')"
$PSQL -c "update auto_campaigns set provisioning_state='ready', runtime_claim_token=gen_random_uuid() where id=9001"
UPD=$($PSQL -tA -c "select updated_at from auto_campaigns where id=9001")
expect_error "sửa: còn claim token thì vẫn chặn" campaign_running "select public.aka_agent_control_facebook_campaign_update(10,1,9001,'$UPD','{\"name\":\"y\"}')"
$PSQL -c "update auto_campaigns set runtime_claim_token=null where id=9001"
check "thêm data vào chiến dịch Nhóm data: reason data_group" "select public.aka_agent_control_facebook_campaign_append(10,1,9001,'a1','[{\"uid\":\"x\"}]')->>'reason' = 'data_group'"
DID=$($PSQL -tA -c "select id from auto_campaigns where control_idempotency_key='d1'")
check "thêm data vào chiến dịch direct: như V696" "select (public.aka_agent_control_facebook_campaign_append(10,1,$DID,'a2','[{\"uid\":\"https://www.facebook.com/groups/10\"}]')->>'inserted')::int = 1"
check "thêm data chiến dịch không có: not_found" "select public.aka_agent_control_facebook_campaign_append(10,1,999999,'a3','[{\"uid\":\"x\"}]')->>'reason' = 'not_found'"
check "quyền: chỉ service_role" "select bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('aka_agent_desktop', p.oid, 'EXECUTE')) from pg_proc p where p.proname in ('aka_agent_control_facebook_campaign_create','aka_agent_control_facebook_campaign_update','aka_agent_control_facebook_campaign_append')"
expect_error "chạy lại V707 bị từ chối" "đã có trong sổ" "$(cat "$SED_FILE")"

# Bản ghi thật của hàm dựng form Web (akaAgentWebApp scripts/facebook-form-fuzz/gen-b.mts: đợt B, có cả chiến dịch Nhóm data), nếu có.
# Mỗi dòng {campaign, inputs}; chiến dịch Nhóm data nhận 2 data từ hàm gắn nhóm giả. DUMP_ROWS=<tệp>: in các hàng vừa tạo, đúng thứ tự,
# cho scripts/web-facebook-form/fuzz-b-runner-check.cjs.
if [ -n "${BUILDER_CASES:-}" ]; then
  n=0
  while IFS= read -r line; do
    n=$((n+1))
    cat > "$DIR/case.sql" <<'CASESQL'
select public.aka_agent_control_facebook_campaign_create(10,1,:'key',(:'item'::jsonb)->'campaign',(:'item'::jsonb)->'inputs','tạm dừng') as r \gset
select (:'r'::jsonb->>'created')::boolean
  and (:'r'::jsonb->>'input_count')::int = case when (:'item'::jsonb)->'campaign' ? 'dataGroupId' and ((:'item'::jsonb)->'campaign'->>'dataGroupId') is not null then 2 else jsonb_array_length((:'item'::jsonb)->'inputs') end
  and c.extra_settings = (:'item'::jsonb)->'campaign'->'extraSettings' and c.action_id = (:'item'::jsonb)->'campaign'->>'actionId'
  and c.content = (:'item'::jsonb)->'campaign'->>'content' and c.images = (:'item'::jsonb)->'campaign'->'images' and c.status = 'tạm dừng'
  and c.schedule_end_date is not distinct from ((:'item'::jsonb)->'campaign'->>'scheduleEndDate')::timestamptz
from auto_campaigns c where c.id = (:'r'::jsonb->>'campaign_id')::bigint;
CASESQL
    out=$($PSQL -tA -v item="$line" -v key="b$n" -f "$DIR/case.sql") || fail "hàm dựng ca $n (lỗi SQL)"
    [ "$out" = "t" ] || fail "hàm dựng ca $n (được: $out)"; pass=$((pass+1))
  done < "$BUILDER_CASES"
  echo "PASS hàm dựng Web: $n chiến dịch qua V696 + V707"
  if [ -n "${DUMP_ROWS:-}" ]; then
    $PSQL -tA -c "select row_to_json(c) from auto_campaigns c where c.control_idempotency_key ~ '^b[0-9]+$' order by c.id" > "$DUMP_ROWS"
  fi
fi

# AFTER_SETUP='<lệnh>': chạy lệnh trên DB đã có V696 + V707 (PG_SOCKET / PG_PORT), ví dụ bộ kiểm form Web qua giao diện
# (akaAgentWebApp scripts/facebook-form-fuzz/round-ui-b.sh).
if [ -n "${AFTER_SETUP:-}" ]; then
  PG_SOCKET="$DIR" PG_PORT="$PORT" bash -c "$AFTER_SETUP" || fail "AFTER_SETUP"
fi

$PSQL -f "$ROOT/migrations/rollback_v707_web_facebook_form_data_group.sql"
[ "$(md5 "$CREATE_SIG")" = cd2ac5169810952aea5d7c1789d7d5ba ] && [ "$(md5 "$UPDATE_SIG")" = 4370cc7f4b617292a8f4c5c960e47b34 ] && [ "$(md5 "$APPEND_SIG")" = f711695b95cd238578f5806564f006e2 ] || fail "gỡ không về V696"
echo "PASS gỡ: về đúng thân V696"; pass=$((pass+1))
check "gỡ: chỉ xoá dòng sổ của v707" "select count(*) = 2 from supabase_migrations.schema_migrations where name in ('migration_v705_zalo_server_release_fly_bound_orgs','migration_v706_aka_assistant_sales_today_fixes') and not exists (select 1 from supabase_migrations.schema_migrations where name like 'migration_v707_%')"
check "gỡ: quyền vẫn chỉ service_role" "select bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')) from pg_proc p where p.proname = 'aka_agent_control_facebook_campaign_create'"
if [ -z "${SKIP_POSTFLIGHT:-}" ]; then $PSQL -f "$SED_FILE" >/dev/null && echo "PASS apply lại sau khi gỡ" && pass=$((pass+1)); fi
echo "ĐẠT $pass"

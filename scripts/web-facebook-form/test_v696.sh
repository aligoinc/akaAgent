#!/usr/bin/env bash
# Kiểm V696 trên PostgreSQL cục bộ (bản 16+): bash scripts/web-facebook-form/test_v696.sh
# Dựng bảng tối thiểu theo cột production (đọc 30/11/2026), apply migration, chạy các ca, gỡ, apply lại.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DIR="$(mktemp -d)"
PORT="${PGPORT_TEST:-55496}"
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
fail() { echo "FAIL: $1"; exit 1; }
pass=0
check() { # check <label> <sql trả boolean>
  local out; out=$($PSQL -tA -c "$2") || fail "$1 (lỗi SQL)"; [ "$out" = "t" ] || fail "$1 (được: $out)"; pass=$((pass+1)); echo "PASS $1"; }
expect_error() { # expect_error <label> <mã lỗi> <sql>
  local out; if out=$($PSQL -tA -c "$3" 2>&1); then fail "$1 (không lỗi)"; fi
  echo "$out" | grep -q "$2" || fail "$1 (lỗi khác: $out)"; pass=$((pass+1)); echo "PASS $1"; }

C='{"name":"Đăng nhóm","actionId":"facebook_group_post","accountId":100,"schedule":"2026-12-01T01:00:00Z","scheduleType":"daily","continueNextDay":true,"extraSettings":{"enableComment":false},"images":[{"name":"a.jpg","cloudUrl":"https://x/a.jpg"}],"content":"Xin chào|Chào bạn"}'
I='[{"uid":"https://www.facebook.com/groups/1","name":"G1"},{"uid":"https://www.facebook.com/groups/2","name":"G2"},{"uid":"  ","name":"rỗng"}]'
check "mặc định tắt" "select (public.aka_agent_control_facebook_form_access(10,1)->>'enabled')::boolean = false"
expect_error "tạo khi tắt" facebook_form_disabled "select public.aka_agent_control_facebook_campaign_create(10,1,'k0','$C','$I')"
$PSQL -c "update auto_system_settings set value = jsonb_set(value::jsonb, '{audience}', '\"admin_akabiz\"')::text where key='web.facebook_campaign_form'"
check "admin_akabiz: nhân viên thường không có" "select (public.aka_agent_control_facebook_form_access(10,1)->>'enabled')::boolean = false"
check "admin_akabiz: admin có" "select (public.aka_agent_control_facebook_form_access(11,1)->>'enabled')::boolean"
$PSQL -c "update auto_system_settings set value = '{\"audience\":\"orgs\",\"organizationIds\":[1],\"actionIds\":[\"facebook_group_post\",\"facebook_timeline_post\",\"facebook_comment_seeding_post\",\"facebook_comment_seeding\",\"facebook_join_group\",\"zalo_message_phone\",\"khong_co\"]}' where key='web.facebook_campaign_form'"
check "orgs: tổ chức 1 có, loại lạ / Zalo bị bỏ" "select public.aka_agent_control_facebook_form_access(10,1)->'actionIds' = '[\"facebook_comment_seeding\",\"facebook_comment_seeding_post\",\"facebook_group_post\",\"facebook_join_group\",\"facebook_timeline_post\"]'::jsonb"
check "orgs: tổ chức 3 không trong danh sách (V476 cũng tắt)" "select (public.aka_agent_control_facebook_form_access(30,3)->>'enabled')::boolean = false"
$PSQL -c "update auto_system_settings set value = jsonb_set(value::jsonb, '{audience}', '\"all\"')::text where key='web.facebook_campaign_form'"
check "all: gói hết hạn thì không có" "select (public.aka_agent_control_facebook_form_access(20,2)->>'enabled')::boolean = false"
$PSQL -c "update auto_system_settings set value = 'không phải json' where key='web.facebook_campaign_form'"
check "cấu hình hỏng thì đóng" "select (public.aka_agent_control_facebook_form_access(10,1)->>'enabled')::boolean = false"
$PSQL -c "update auto_system_settings set value = '{\"audience\":\"all\",\"actionIds\":[\"facebook_group_post\",\"facebook_timeline_post\",\"facebook_comment_seeding_post\",\"facebook_comment_seeding\",\"facebook_join_group\"]}' where key='web.facebook_campaign_form'"

check "tạo: ghi chiến dịch + 2 dòng (bỏ dòng uid rỗng)" "select (r->>'created')::boolean and (r->>'input_count')::int = 2 from (select public.aka_agent_control_facebook_campaign_create(10,1,'k1','$C','$I','chờ xử lý') r) x"
check "tạo: đúng chủ, trạng thái, nguồn, original_schedule" "select staff_id=10 and organization_id=1 and status='chờ xử lý' and provisioning_state='ready' and data_target_source_mode='direct' and original_schedule=schedule and content='Xin chào|Chào bạn' and jsonb_array_length(images)=1 from auto_campaigns where control_idempotency_key='k1'"
check "tạo lặp cùng khoá trả chiến dịch cũ" "select (r->>'created')::boolean = false and (r->>'input_count')::int = 2 from (select public.aka_agent_control_facebook_campaign_create(10,1,'k1','$C','$I') r) x"
check "chỉ 1 chiến dịch cho khoá k1" "select count(*)=1 from auto_campaigns where control_idempotency_key='k1'"
expect_error "tài khoản Zalo bị từ chối" control_account_not_found "select public.aka_agent_control_facebook_campaign_create(10,1,'k2','$(echo "$C" | sed 's/"accountId":100/"accountId":103/')','[]')"
expect_error "tài khoản của nhân viên khác" control_account_not_found "select public.aka_agent_control_facebook_campaign_create(10,1,'k3','$(echo "$C" | sed 's/"accountId":100/"accountId":102/')','[]')"
expect_error "tài khoản đã xoá" control_account_not_found "select public.aka_agent_control_facebook_campaign_create(10,1,'k4','$(echo "$C" | sed 's/"accountId":100/"accountId":104/')','[]')"
expect_error "loại chưa mở (fanpage)" control_action_not_allowed "select public.aka_agent_control_facebook_campaign_create(10,1,'k5','$(echo "$C" | sed 's/facebook_group_post/facebook_page_post/')','[]')"
expect_error "thiếu lịch" invalid_campaign_schedule "select public.aka_agent_control_facebook_campaign_create(10,1,'k6','$(echo "$C" | sed 's/"schedule":"[^"]*",//')','[]')"
expect_error "trạng thái đầu lạ" invalid_control_campaign_initial_status "select public.aka_agent_control_facebook_campaign_create(10,1,'k7','$C','[]','hoàn thành')"
check "tài khoản phụ hợp lệ" "select (public.aka_agent_control_facebook_campaign_create(10,1,'k8','$(echo "$C" | sed 's/"accountId":100/"accountId":100,"secondaryAccountId":101/')','[]','tạm dừng')->>'created')::boolean"
expect_error "tài khoản phụ với loại không cho" secondary_account_not_allowed "select public.aka_agent_control_facebook_campaign_create(10,1,'k9','$(echo "$C" | sed 's/facebook_group_post/facebook_join_group/; s/"accountId":100/"accountId":100,"secondaryAccountId":101/')','[]')"
expect_error "tài khoản phụ trùng chính" secondary_account_invalid "select public.aka_agent_control_facebook_campaign_create(10,1,'k10','$(echo "$C" | sed 's/"accountId":100/"accountId":100,"secondaryAccountId":100/')','[]')"
PAGE='"extraSettings":{"runAsPage":true,"runAsPageUid":"9001","runAsPageName":"Trang Mẫu"}'
check "chạy bằng Page đúng tên" "select (public.aka_agent_control_facebook_campaign_create(10,1,'k11','$(echo "$C" | sed "s/\"extraSettings\":{\"enableComment\":false}/$PAGE/")','[]')->>'created')::boolean"
expect_error "Page sai tên một ký tự" page_identity_not_found "select public.aka_agent_control_facebook_campaign_create(10,1,'k12','$(echo "$C" | sed "s/\"extraSettings\":{\"enableComment\":false}/$(echo "$PAGE" | sed 's/Trang Mẫu/Trang mẫu/')/")','[]')"
expect_error "Page với loại không hỗ trợ" page_identity_not_supported "select public.aka_agent_control_facebook_campaign_create(10,1,'k13','$(echo "$C" | sed "s/facebook_group_post/facebook_timeline_post/; s/\"extraSettings\":{\"enableComment\":false}/$PAGE/")','[]')"
expect_error "Page kèm tài khoản phụ" secondary_account_invalid "select public.aka_agent_control_facebook_campaign_create(10,1,'k14','$(echo "$C" | sed "s/\"accountId\":100/\"accountId\":100,\"secondaryAccountId\":101/; s/\"extraSettings\":{\"enableComment\":false}/$PAGE/")','[]')"

ID=$($PSQL -tA -c "select id from auto_campaigns where control_idempotency_key='k8'")
UP=$($PSQL -tA -c "select updated_at from auto_campaigns where id=$ID")
expect_error "sửa: sai updated_at" campaign_edit_conflict "select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'2000-01-01','{\"name\":\"x\"}')"
expect_error "sửa: đổi loại" campaign_action_change_not_allowed "select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'$UP','{\"actionId\":\"facebook_join_group\"}')"
$PSQL -c "insert into auto_engine_leases values (100,'main',$ID, now() + interval '2 minutes')"
expect_error "sửa: còn lease engine" campaign_running "select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'$UP','{\"name\":\"x\"}')"
$PSQL -c "update auto_engine_leases set expires_at = now() - interval '1 minute'"
check "sửa: đúng điều kiện, giữ cột không gửi" "select (r->>'updated_at')::timestamptz > '$UP' from (select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'$UP','{\"name\":\"Tên mới\",\"content\":\"Mới\",\"extraSettings\":{\"a\":1},\"secondaryAccountId\":null}') r) x"
check "sửa: giá trị mới" "select name='Tên mới' and content='Mới' and extra_settings='{\"a\":1}' and secondary_account_id is null and jsonb_array_length(images)=1 and continue_next_day from auto_campaigns where id=$ID"
UP=$($PSQL -tA -c "select updated_at from auto_campaigns where id=$ID")
$PSQL -c "update auto_campaigns set status='chờ xử lý' where id=$ID"
expect_error "sửa: chưa tạm dừng" campaign_not_paused "select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'$UP','{\"name\":\"x\"}')"
$PSQL -c "update auto_campaigns set status='tạm dừng', runtime_unit_token=gen_random_uuid() where id=$ID"
expect_error "sửa: còn unit token" campaign_running "select public.aka_agent_control_facebook_campaign_update(10,1,$ID,'$UP','{\"name\":\"x\"}')"
expect_error "sửa: nhân viên khác" campaign_not_found "select public.aka_agent_control_facebook_campaign_update(11,1,$ID,'$UP','{\"name\":\"x\"}')"

ID1=$($PSQL -tA -c "select id from auto_campaigns where control_idempotency_key='k1'")
$PSQL -c "update auto_campaigns set status='đang chạy' where id=$ID1"
check "thêm data: đang chạy bị từ chối" "select public.aka_agent_control_facebook_campaign_append(10,1,$ID1,'a1','[{\"uid\":\"g3\"}]')->>'reason' = 'campaign_running'"
$PSQL -c "update auto_campaigns set status='hoàn thành', note='xong', completed_at=now() where id=$ID1"
check "thêm data: mở lại chiến dịch hoàn thành" "select (r->>'inserted')::int=2 and (r->>'reopened')::boolean from (select public.aka_agent_control_facebook_campaign_append(10,1,$ID1,'a1','[{\"uid\":\"g3\"},{\"uid\":\"g4\",\"name\":\"G4\"},{\"uid\":\"\"}]') r) x"
check "thêm data: trạng thái sau mở lại" "select status='chờ xử lý' and note is null and completed_at is null from auto_campaigns where id=$ID1"
check "thêm data: gọi lặp cùng khoá không ghi thêm" "select (r->>'created')::boolean=false and (r->>'inserted')::int=2 from (select public.aka_agent_control_facebook_campaign_append(10,1,$ID1,'a1','[{\"uid\":\"g3\"}]') r) x"
check "thêm data: tổng 4 dòng" "select count(*)=4 from auto_campaign_input_data where campaign_id=$ID1"
check "thêm data: chiến dịch người khác" "select public.aka_agent_control_facebook_campaign_append(11,1,$ID1,'a2','[{\"uid\":\"g3\"}]')->>'reason' = 'not_found'"

check "quyền: anon/desktop không gọi được" "select not has_function_privilege('anon','public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)','EXECUTE') and not has_function_privilege('aka_agent_desktop','public.aka_agent_control_facebook_campaign_update(bigint,bigint,bigint,timestamptz,jsonb)','EXECUTE') and has_function_privilege('service_role','public.aka_agent_control_facebook_campaign_append(bigint,bigint,bigint,text,jsonb)','EXECUTE') and not has_function_privilege('service_role','private.aka_agent_web_facebook_form_access(bigint,bigint)','EXECUTE')"

# Bản ghi thật của hàm dựng form Web (akaAgentWebApp scripts/facebook-form/builder-sql-cases.mts), nếu có.
if [ -n "${BUILDER_CASES:-}" ]; then
  n=0
  while IFS= read -r line; do
    n=$((n+1))
    cat > "$DIR/case.sql" <<'CASESQL'
select public.aka_agent_control_facebook_campaign_create(10,1,:'key',(:'item'::jsonb)->'campaign',(:'item'::jsonb)->'inputs','tạm dừng') as r \gset
select (:'r'::jsonb->>'created')::boolean and (:'r'::jsonb->>'input_count')::int = jsonb_array_length((:'item'::jsonb)->'inputs')
  and c.extra_settings = (:'item'::jsonb)->'campaign'->'extraSettings' and c.action_id = (:'item'::jsonb)->'campaign'->>'actionId'
  and c.content = (:'item'::jsonb)->'campaign'->>'content' and c.images = (:'item'::jsonb)->'campaign'->'images' and c.status = 'tạm dừng'
  and (select count(*) from auto_campaign_input_data d where d.campaign_id = c.id) = jsonb_array_length((:'item'::jsonb)->'inputs')
from auto_campaigns c where c.id = (:'r'::jsonb->>'campaign_id')::bigint;
CASESQL
    out=$($PSQL -tA -v item="$line" -v key="b$n" -f "$DIR/case.sql") || fail "hàm dựng ca $n (lỗi SQL)"
    [ "$out" = "t" ] || fail "hàm dựng ca $n (được: $out)"; pass=$((pass+1)); echo "PASS hàm dựng Web ca $n ($(echo "$line" | python3 -c 'import json,sys; print(json.load(sys.stdin)["campaign"]["actionId"])'))"
  done < "$BUILDER_CASES"
  # DUMP_ROWS=<tệp>: in các hàng auto_campaigns hàm dựng Web vừa tạo (mỗi dòng một JSON) cho
  # scripts/web-facebook-form/runner-parity.cjs --fresh (bộ chạy Desktop thật đọc hàng do Web ghi).
  if [ -n "${DUMP_ROWS:-}" ]; then
    $PSQL -tA -c "select row_to_json(c) from auto_campaigns c where c.control_idempotency_key like 'b%' order by c.id" > "$DUMP_ROWS"
  fi
fi

# AFTER_SETUP='<lệnh>': chạy lệnh trên DB đã có V696 (PG_SOCKET / PG_PORT), ví dụ bài service API thật của WebApp
# (scripts/facebook-form/api-db-contract.mts); lệnh lỗi thì cả bài hỏng.
if [ -n "${AFTER_SETUP:-}" ]; then
  PG_SOCKET="$DIR" PG_PORT="$PORT" bash -c "$AFTER_SETUP" || fail "AFTER_SETUP"
  pass=$((pass+1))
fi

$PSQL -c "insert into supabase_migrations.schema_migrations values ('1','migration_v696_web_facebook_campaign_form', null)"
expect_error "apply lại bị chặn" "đã có trong sổ" "\\i $ROOT/migrations/migration_v696_web_facebook_campaign_form.sql"
$PSQL -f "$ROOT/migrations/rollback_v696_web_facebook_campaign_form.sql"
check "gỡ: hết hàm" "select to_regprocedure('public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)') is null and to_regprocedure('private.aka_agent_web_facebook_form_access(bigint,bigint)') is null"
$PSQL -c "delete from supabase_migrations.schema_migrations"
$PSQL -f "$ROOT/migrations/migration_v696_web_facebook_campaign_form.sql"
check "apply lại sau gỡ" "select to_regprocedure('public.aka_agent_control_facebook_campaign_create(bigint,bigint,text,jsonb,jsonb,text)') is not null"
echo "Đạt $pass/$pass"

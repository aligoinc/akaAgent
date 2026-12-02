#!/usr/bin/env bash
# Kiểm V699 trên PostgreSQL 16 cục bộ: dựng tối thiểu các bảng V699 đọc / ghi, chạy migration, gỡ, kiểm từng ca.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d); PORT=${PORT:-55699}
cleanup() { "$PGBIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
chmod 777 "$DIR"
RUN "LC_ALL=C $PGBIN/initdb -D $DIR/data -U postgres -A trust >/dev/null"
RUN "LC_ALL=C $PGBIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
P="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U postgres -d postgres"
$P <<'SQL'
create schema private; create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
create table public.auto_campaign_detail_zalo_engagement(campaign_detail_id bigint primary key, organization_id bigint, staff_id bigint,
  account_id bigint, account_zalo_uid text, target_zalo_uid text, action_type text, sent_at timestamptz, tracking_until timestamptz,
  responded_at timestamptz, friended_at timestamptz, updated_at timestamptz);
create table public.chat_zalo_account_organization(id bigint primary key, chat_zalo_account_id bigint, organization_id bigint, auto_account_id bigint);
create table public.chat_zalo_account_conversation(id bigint primary key, chat_zalo_account_id bigint, zalo_id text, conversation_type text);
create table public.chat_zalo_conversation(id bigint primary key, organization_id bigint, chat_zalo_account_conversation_id bigint);
create table public.chat_zalo_message(id bigint primary key, organization_id bigint, chat_zalo_conversation_id bigint, zalo_sent_at timestamptz, is_self boolean, message_type text, media_action text);
insert into chat_zalo_account_organization values (1, 100, 7, 10);
insert into chat_zalo_account_conversation values (1,100,'t1','user'),(2,100,'t2','user'),(3,100,'t3','user'),(4,100,'t4','user'),(5,100,'t5','user'),(6,100,'t6','user');
insert into chat_zalo_conversation values (11,7,1),(12,7,2),(13,7,3),(14,7,4),(15,7,5),(16,7,6);
-- t1: thẻ kết bạn rồi không gì -> NULL. t2: thẻ rồi tin thật -> dời giờ. t3: tin thật -> giữ. t4: thu hồi -> NULL.
-- 9: tổ chức không Chat (không sửa).
insert into auto_campaign_detail_zalo_engagement values
 (1,7,1,10,'own','t1','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (2,7,1,10,'own','t2','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (3,7,1,10,'own','t3','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (4,7,1,10,'own','t4','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (5,7,1,10,'own','t5','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (6,7,1,10,'own','t6','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now()),
 (9,8,2,20,'own','t1','message','2026-11-20 01:00Z','2026-11-27 01:00Z','2026-11-20 02:00Z',null,now());
insert into chat_zalo_message values
 (1,7,11,'2026-11-20 02:00Z',false,'chat.ecard'),
 (2,7,12,'2026-11-20 02:00Z',false,'chat.ecard'),(3,7,12,'2026-11-20 05:00Z',false,'webchat'),(30,7,12,'2026-11-20 03:00Z',true,'webchat'),
 (4,7,13,'2026-11-20 02:00Z',false,'webchat'),
 (5,7,14,'2026-11-20 02:00Z',false,'chat.undo'),(6,7,14,'2026-11-28 02:00Z',false,'webchat');
-- t5: chỉ tin hệ thống "Bạn vừa kết bạn với" (webchat, msginfo.actionlist) -> NULL. t6: hai tin hệ thống rồi tin thật -> dời giờ.
insert into chat_zalo_message values
 (7,7,15,'2026-11-20 02:00Z',false,'webchat','msginfo.actionlist'),
 (8,7,16,'2026-11-20 02:00Z',false,'webchat','msginfo.actionlist'),(9,7,16,'2026-11-20 02:00:30Z',false,'webchat','msginfo.actionlist'),(10,7,16,'2026-11-20 06:00Z',false,'webchat',null);
SQL
$P -f migrations/migration_v699_zalo_engagement_reply_backfill.sql 2>&1 | grep -v NOTICE || true
check() { local got; got=$($P -At -c "$1"); [ "$got" = "$2" ] && echo "PASS $3" || { echo "FAIL $3: got [$got] want [$2]"; exit 1; }; }
check "select responded_at is null from auto_campaign_detail_zalo_engagement where campaign_detail_id=1" t "thẻ kết bạn -> bỏ phản hồi"
check "select to_char(responded_at at time zone 'UTC','HH24:MI') from auto_campaign_detail_zalo_engagement where campaign_detail_id=2" "05:00" "thẻ rồi tin thật -> giờ tin thật (bỏ tin tự gửi)"
check "select to_char(responded_at at time zone 'UTC','HH24:MI') from auto_campaign_detail_zalo_engagement where campaign_detail_id=3" "02:00" "tin thật giữ nguyên"
check "select responded_at is null from auto_campaign_detail_zalo_engagement where campaign_detail_id=4" t "thu hồi, tin thật sau hạn theo dõi -> bỏ"
check "select responded_at is not null from auto_campaign_detail_zalo_engagement where campaign_detail_id=9" t "tổ chức không Chat không đổi"
check "select responded_at is null from auto_campaign_detail_zalo_engagement where campaign_detail_id=5" t "tin hệ thống Bạn vừa kết bạn (msginfo.actionlist) -> bỏ phản hồi"
check "select to_char(responded_at at time zone 'UTC','HH24:MI') from auto_campaign_detail_zalo_engagement where campaign_detail_id=6" "06:00" "hai tin hệ thống rồi tin thật -> giờ tin thật"
check "select count(*) from private.auto_zalo_engagement_reply_fix_v699" 5 "bản lưu 5 dòng"
$P -c "insert into supabase_migrations.schema_migrations values ('1','migration_v699_zalo_engagement_reply_backfill',null)"
if $P -f migrations/migration_v699_zalo_engagement_reply_backfill.sql >/dev/null 2>&1; then echo "FAIL chạy lại phải bị chặn"; exit 1; else echo "PASS chạy lại bị chặn"; fi
$P -f migrations/rollback_v699_zalo_engagement_reply_backfill.sql >/dev/null
check "select count(*) from auto_campaign_detail_zalo_engagement where to_char(responded_at at time zone 'UTC','HH24:MI')='02:00'" 7 "gỡ trả đủ giá trị cũ"
echo "V699 smoke: đạt"

#!/usr/bin/env bash
# Kiểm V718 trên PG16 cục bộ: dựng 4 hàm đích đúng bản production (từ file gỡ, md5 phải khớp), apply, so kết quả, gỡ, apply lại.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd); B=${PGBIN:-/usr/lib/postgresql/16/bin}; D=$(mktemp -d /tmp/v718.XXXX); chmod 755 "$D"
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$D"
RUN "$B/initdb -D $D/pg -A trust -E UTF8 --locale=C.UTF-8 >/dev/null && $B/pg_ctl -D $D/pg -o '-k $D -p 5499 -c listen_addresses=' -l $D/log start >/dev/null"
trap 'RUN "$B/pg_ctl -D $D/pg stop -m fast >/dev/null"; rm -rf "$D"' EXIT
P="$B/psql -h $D -p 5499 -U postgres -v ON_ERROR_STOP=1 -q -X -tA"
M=$ROOT/migrations; RB=$M/rollback_v718_name_tokens_runner_guard.sql
$P -f "$ROOT/scripts/name-personalization/v718-fixture.sql"
python3 - "$RB" > "$D/orig.sql" <<'PY'
import sys; s=open(sys.argv[1]).read()
print(s[s.index('CREATE OR REPLACE FUNCTION private.aka_agent_send_exclusion_claim_check'):s.index('DROP FUNCTION IF EXISTS')])
print("""grant execute on function public.aka_agent_desktop_keyword_bot(text,jsonb) to aka_agent_desktop;
grant execute on function public.aka_agent_desktop_event_bot_claim_v1(text,bigint[],integer) to aka_agent_desktop;
grant execute on function public.aka_agent_event_bot_claim_v1(text,text,bigint[],integer) to aka_agent_chat_api;
grant execute on function private.aka_agent_send_exclusion_claim_check(bigint,bigint,text) to aka_agent_chat_api;
revoke all on function public.aka_agent_desktop_keyword_bot(text,jsonb) from public;""")
PY
$P -f "$D/orig.sql"
$P -f "$M/migration_v718_name_tokens_runner_guard.sql"
$P -c "insert into supabase_migrations.schema_migrations values('1','migration_v718_name_tokens_runner_guard',null)"
fail=0; check() { local got; got=$($P -c "$2"); if [ "$got" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: [$got] != [$3]"; fail=1; fi; }
$P -c "insert into auto_accounts values (1,false,false),(2,true,false);
insert into auto_campaigns values (10,'chờ xử lý',null,now(),'Chào #{FIRST_NAME}','{}',null,null),(11,'chờ xử lý',null,now(),'Chào #{FULL_NAME}','{}',null,null),
 (12,'chờ xử lý',null,now(),'x','{\"friendRequestMessage\":\"Hi #{MIDDLE_NAME}\"}',null,null),(13,'chờ xử lý',null,now(),'x','{\"zaloSendExclusionsByAccountId\":{\"1\":{\"needs\":\"1\"}}}',null,null),
 (14,'chờ xử lý',null,now(),'Chào #{ first_name } nhé','{}',null,null),(15,'chờ xử lý',null,now(),'Chào #{FIRST NAME} #{FIRST_NAMES}','{}',null,null)"
check runner2-khong-dung "select coalesce(private.aka_agent_send_exclusion_claim_check(10,1,'2'),'-')" "-"
check runner1-co-ten-tra-ghi-chu "select left(private.aka_agent_send_exclusion_claim_check(10,1,'1'),8)" "akaAgent"
check runner1-co-ten-tam-dung "select status from auto_campaigns where id=10" "tạm dừng"
check runner1-khong-ten "select coalesce(private.aka_agent_send_exclusion_claim_check(11,1,'1'),'-')" "-"
check runner1-ten-trong-extra-server "select left(private.aka_agent_send_exclusion_claim_check(12,2,'1'),18)" "Tên, Họ, Tên đệm c"
check runner1-loai-tru-v666-bo-qua "select coalesce(private.aka_agent_send_exclusion_claim_check(13,1,'1'),'-')" "-"
check runner1-bien-viet-thuong-facebook "select left(private.aka_agent_send_exclusion_claim_check(14,1,'1'),8)" "akaAgent"
check runner1-gan-giong-bien-ten "select coalesce(private.aka_agent_send_exclusion_claim_check(15,1,'1'),'-')" "-"
check bot-ban-cu-giu-bien-viet-thuong "select private.aka_agent_name_tokens_for_old_runner('Chào #{ first_name } #{LAST_NAME} An')" "Chào #{ first_name } An"
check runner0-loai-tru-v666 "select left(private.aka_agent_send_exclusion_claim_check(13,1,null),8)" "akaAgent"
check bot-su-kien-ban-moi "select set_config('request.headers','{\"x-aka-send-exclusion-runner\":\"2\"}',false) is not null and (public.aka_agent_desktop_event_bot_claim_v1('r',array[1],5)->'jobs'->0->>'message') like '%#{FIRST_NAME}%'" "t"
check bot-su-kien-ban-cu "select public.aka_agent_event_bot_claim_v1('server','r',array[1],5)->'jobs'->0->>'message'" "Chúc mừng sinh nhật #{FULL_NAME}!"
check bot-tu-khoa-ban-cu "select public.aka_agent_desktop_keyword_bot('runner_reserve','{}')->'data'->>'replyText'" "Dạ chào #{FULL_NAME} ạ"
check bot-tu-khoa-ban-moi "select set_config('request.headers','{\"x-aka-send-exclusion-runner\":\"2\"}',false) is not null and public.aka_agent_desktop_keyword_bot('runner_reserve','{}')->'data'->>'replyText' = 'Dạ chào #{FIRST_NAME} ạ'" "t"
$P -f "$RB"
check go-v718 "select count(*) from pg_proc where proname='aka_agent_name_tokens_for_old_runner'" "0"
$P -f "$M/migration_v718_name_tokens_runner_guard.sql"; echo "PASS apply-lai-sau-go"
exit $fail

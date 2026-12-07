#!/usr/bin/env bash
# Kiểm V731 trên PostgreSQL cục bộ (mặc định bản 17 như production; PGBIN=/usr/lib/postgresql/16/bin để thử bản 16).
# DB thử dựng từ bản chụp production 07/12/2026 (bảng, hàm, trigger nguyên văn; phần thay thế ghi ở build-fixture.cjs).
# Như Supabase: vai trò postgres KHÔNG phải superuser, là chủ của bảng / hàm và là vai trò apply migration; các ca thêm nhân viên
# còn chạy bằng vai trò aka_agent_chat_api (Chat API) và service_role (API Web). Superuser của cụm thử (pgadmin) chỉ dựng cụm và tạo ca lệch.
# Trình tự: đối chứng trước migration (lỗi phải tái hiện) → apply → kiểm → chạy lại bị từ chối → gỡ → đối chứng lại → apply lại → kiểm
#           → các ca DB khác bản đã đọc (migration phải dừng, không đổi gì) → apply lần cuối.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-/usr/lib/postgresql/17/bin}
HERE=scripts/sms-auto-account-app-access
MIG=migrations/migration_v731_sms_auto_account_app_access.sql
RB=migrations/rollback_v731_sms_auto_account_app_access.sql
SIG='public.ensure_sms_auto_account_for_staff(bigint)'
DIR=$(mktemp -d); PORT=${PORT:-55731}
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
cleanup() { RUN "$PGBIN/pg_ctl -D $DIR/data stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
chmod 777 "$DIR"
RUN "LC_ALL=C $PGBIN/initdb -D $DIR/data -U pgadmin -A trust -E UTF8 >/dev/null"
RUN "LC_ALL=C $PGBIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
PS="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U pgadmin -d postgres"
P="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U postgres -d postgres"
$PS -c "CREATE ROLE postgres LOGIN CREATEROLE NOSUPERUSER" -c "ALTER DATABASE postgres OWNER TO postgres" >/dev/null
FAILS=0; PASSES=0
pass() { PASSES=$((PASSES + 1)); echo "PASS $1"; }
fail() { FAILS=$((FAILS + 1)); echo "FAIL $1"; }
read -r OLD_MD5 NEW_MD5 < <(node -e "const g = require('./scripts/build-v731-sql.cjs'); console.log(g.OLD_MD5, g.NEW_MD5)")
now_md5() { $P -At -c "SELECT md5(pg_get_functiondef('$SIG'::regprocedure))"; }
# Hai tệp migration trong repo phải đúng là bản bộ sinh in ra.
if node -e "const fs = require('fs'); const g = require('./scripts/build-v731-sql.cjs'); process.exit(fs.readFileSync('$MIG', 'utf8') === g.migration && fs.readFileSync('$RB', 'utf8') === g.rollback ? 0 : 1)"
then pass "tệp migration và bản gỡ trùng bản bộ sinh in ra"; else fail "tệp migration / bản gỡ khác bản bộ sinh in ra (chạy lại node scripts/build-v731-sql.cjs)"; fi

node $HERE/build-fixture.cjs > "$DIR/fixture.sql"
$P -f "$DIR/fixture.sql" >/dev/null   # có bước so md5 từng hàm dựng lại với bản chụp
$P -f $HERE/v731-setup.sql >/dev/null
[ "$($P -At -c "SELECT rolsuper FROM pg_roles WHERE rolname = current_user")" = f ] && pass "vai trò apply migration (postgres) không phải superuser, như Supabase" || fail "vai trò postgres của cụm thử là superuser"
echo "PostgreSQL $($P -At -c 'SHOW server_version'); thân hàm $OLD_MD5 -> $NEW_MD5"

N=0
checks() { # $1 = before | after
  N=$((N + 1))
  local out
  out=$($P -At -v phase="$1" -v p="09$N$N" -v old_md5="$OLD_MD5" -v new_md5="$NEW_MD5" -f $HERE/v731-checks.sql 2>&1) || { echo "$out" | tail -5; fail "bộ kiểm pha $1 dừng giữa chừng"; return; }
  echo "$out" | grep -E "PASS|FAIL|ERROR" | sed "s/.*NOTICE:  //" || true
  out=$($PS -At -v phase="$1" -v p="08$N$N" -f $HERE/v731-role-checks.sql 2>&1) || { echo "$out" | tail -5; fail "bộ kiểm theo vai trò, pha $1, dừng giữa chừng"; return; }
  echo "$out" | grep -E "PASS|FAIL|ERROR" | sed "s/.*NOTICE:  //" || true
}
apply() { # $1 = tệp, $2 = nhãn
  local out
  if out=$($P -f "$1" 2>&1); then pass "$2"; else echo "$out" | tail -3; fail "$2"; fi
}
refuse() { # $1 = tệp, $2 = nhãn, $3 = chữ phải có trong câu lỗi, $4 = md5 thân hàm phải giữ nguyên
  local out
  if out=$($P -f "$1" 2>&1); then fail "$2 (migration chạy được, lẽ ra phải dừng)"
  elif ! echo "$out" | grep -qF "$3"; then echo "$out" | tail -3; fail "$2 (dừng nhưng câu lỗi không có \"$3\")"
  elif [ "$(now_md5)" != "$4" ]; then fail "$2 (dừng nhưng thân hàm đã đổi)"
  else pass "$2"; fi
}

echo "== Trước migration (thân production đọc 07/12/2026) =="
checks before
echo "== Apply V731 =="
apply $MIG "apply V731"
checks after
refuse $MIG "chạy lại V731 khi sổ chưa có dòng: dừng ở bước so md5" "khác bản đã đọc" "$NEW_MD5"
$P -c "INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207000000', 'migration_v731_sms_auto_account_app_access')" >/dev/null
refuse $MIG "chạy lại V731 khi sổ đã có dòng: dừng ở bước kiểm sổ" "đã có trong sổ migration" "$NEW_MD5"
$P -c "DELETE FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v731\_%'" >/dev/null
echo "== Gỡ V731 =="
apply $RB "gỡ V731"
[ "$(now_md5)" = "$OLD_MD5" ] && pass "sau khi gỡ, thân hàm về đúng md5 production" || fail "sau khi gỡ, thân hàm không về md5 production"
checks before
refuse $RB "gỡ lần hai: dừng vì không còn là bản V731" "không phải bản V731" "$OLD_MD5"

echo "== DB khác bản đã đọc: migration phải dừng, không đổi gì =="
$PS -c "ALTER FUNCTION $SIG COST 101" >/dev/null
refuse $MIG "thuộc tính hàm bị đổi (COST)" "khác bản đã đọc" "$($P -At -c "SELECT md5(pg_get_functiondef('$SIG'::regprocedure))")"
$PS -c "ALTER FUNCTION $SIG COST 100" >/dev/null
$PS -c "ALTER FUNCTION $SIG STABLE" >/dev/null
refuse $MIG "thuộc tính hàm bị đổi (STABLE)" "khác bản đã đọc" "$($P -At -c "SELECT md5(pg_get_functiondef('$SIG'::regprocedure))")"
$PS -c "ALTER FUNCTION $SIG VOLATILE" >/dev/null
$PS -c "ALTER FUNCTION $SIG OWNER TO authenticated" >/dev/null   # vai trò không có trong quyền gọi, đổi về thì quyền như cũ
refuse $MIG "chủ của hàm bị đổi" "Chủ / thuộc tính / cấu hình" "$OLD_MD5"
$PS -c "ALTER FUNCTION $SIG OWNER TO postgres" >/dev/null
$PS -c "GRANT EXECUTE ON FUNCTION $SIG TO anon" >/dev/null
refuse $MIG "hàm bị cấp cho anon" "đang cho vai trò anon gọi" "$OLD_MD5"
$PS -c "REVOKE EXECUTE ON FUNCTION $SIG FROM anon" >/dev/null
$PS -c "GRANT EXECUTE ON FUNCTION $SIG TO PUBLIC" >/dev/null
refuse $MIG "hàm bị cấp cho PUBLIC" "đang cấp EXECUTE cho PUBLIC" "$OLD_MD5"
$PS -c "REVOKE EXECUTE ON FUNCTION $SIG FROM PUBLIC" >/dev/null
node -e "const g = require('./scripts/build-v731-sql.cjs'); process.stdout.write(g.OLD_DEF.replace('BEGIN\n', 'BEGIN\n  -- bản vá khác\n') + ';')" > "$DIR/drift.sql"
$P -f "$DIR/drift.sql" >/dev/null
refuse $MIG "thân hàm có bản vá khác" "khác bản đã đọc" "$($P -At -c "SELECT md5(pg_get_functiondef('$SIG'::regprocedure))")"
node -e "const g = require('./scripts/build-v731-sql.cjs'); process.stdout.write(g.OLD_DEF + ';')" > "$DIR/restore.sql"
$P -f "$DIR/restore.sql" >/dev/null
[ "$(now_md5)" = "$OLD_MD5" ] && pass "khôi phục thân production sau các ca thử" || fail "không khôi phục được thân production"
$PS -c "ALTER FUNCTION private.app_access_quota(bigint,bigint,text,text,text) COST 101" >/dev/null
refuse $MIG "hàm đếm suất (app_access_quota) bị đổi" "private.app_access_quota(bigint,bigint,text,text,text) khác bản đã đọc" "$OLD_MD5"
$PS -c "ALTER FUNCTION private.app_access_quota(bigint,bigint,text,text,text) COST 100" >/dev/null
$PS -c "ALTER FUNCTION private.app_access_validate_account(public.auto_accounts,public.auto_accounts) COST 101" >/dev/null
refuse $MIG "hàm kiểm quyền (app_access_validate_account) bị đổi" "private.app_access_validate_account(public.auto_accounts,public.auto_accounts) khác bản đã đọc" "$OLD_MD5"
$PS -c "ALTER FUNCTION private.app_access_validate_account(public.auto_accounts,public.auto_accounts) COST 100" >/dev/null
$PS -c "ALTER TABLE public.auto_accounts ALTER COLUMN is_aka_agent_enabled SET DEFAULT false" >/dev/null
refuse $MIG "mặc định của cột is_aka_agent_enabled bị đổi" "không phải boolean NOT NULL mặc định true" "$OLD_MD5"
$PS -c "ALTER TABLE public.auto_accounts ALTER COLUMN is_aka_agent_enabled SET DEFAULT true" >/dev/null

echo "== Apply lại V731 =="
apply $MIG "apply lại V731 sau khi gỡ"
checks after
[ "$(now_md5)" = "$NEW_MD5" ] && pass "kết thúc: thân hàm đúng md5 bản V731" || fail "kết thúc: thân hàm không đúng md5 bản V731"

SQL_FAILS=$($P -At -c "SELECT count(*) FROM t.results WHERE NOT ok")
SQL_PASSES=$($P -At -c "SELECT count(*) FROM t.results WHERE ok")
echo "Tổng: $((PASSES + SQL_PASSES)) đạt, $((FAILS + SQL_FAILS)) hỏng"
[ "$FAILS" = 0 ] && [ "$SQL_FAILS" = 0 ] && echo "V731 smoke: đạt" || { echo "V731 smoke: HỎNG"; exit 1; }

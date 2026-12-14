#!/bin/sh
# V780 test with V791 applied right after V780 and rolled back before the V780 rollback.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
export PATH="${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}:$PATH"
tmp=$(mktemp -d)
trap 'pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
initdb -D "$tmp/data" -U postgres -E UTF8 --no-locale >/dev/null 2>&1
LC_ALL=C pg_ctl -D "$tmp/data" -o "-k $tmp -c listen_addresses=''" -w start >/dev/null
m="$here/../../migrations"
cp "$here/dependencies.sql" "$here/rollback.sql" "$m/migration_v780_old_phone_customers.sql" "$tmp/"
# The test runs inside one transaction: drop the migrations' own BEGIN / COMMIT.
for f in migration_v791_old_phone_batch_custom_plan rollback_v791_old_phone_batch_custom_plan; do
  grep -vE '^(BEGIN|COMMIT);$' "$m/$f.sql" > "$tmp/$f.sql"
done
sed -e 's#^\\ir \.\./\.\./migrations/migration_v780_old_phone_customers\.sql$#\\ir migration_v780_old_phone_customers.sql\n\\ir migration_v791_old_phone_batch_custom_plan.sql#' \
    -e 's#^\\ir rollback\.sql$#\\ir rollback_v791_old_phone_batch_custom_plan.sql\n\\ir rollback.sql#' \
    "$here/test.sql" > "$tmp/test.sql"
grep -q 'migration_v791' "$tmp/test.sql" && grep -q 'rollback_v791' "$tmp/test.sql"
psql -X -q -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -f "$tmp/test.sql" >/dev/null
echo "PASS V780 test with V791 applied, then V791 and V780 rolled back"

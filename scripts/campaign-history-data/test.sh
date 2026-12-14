#!/bin/sh
# Kiểm V786 trên Postgres cục bộ (rỗng). PGBIN=/usr/lib/postgresql/16/bin hoặc Homebrew postgresql@17.
set -eu
cd "$(dirname "$0")"
export PATH="${PGBIN:-/usr/lib/postgresql/16/bin}:$PATH"
tmp=$(mktemp -d)
RUN=""
if [ "$(id -u)" = "0" ]; then chown postgres "$tmp"; RUN="runuser -u postgres --"; fi
trap '$RUN pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
LC_ALL=C $RUN initdb -D "$tmp/data" -U postgres -E UTF8 --no-locale >/dev/null
LC_ALL=C $RUN pg_ctl -D "$tmp/data" -o "-k $tmp -c listen_addresses=''" -w start >/dev/null
psql -X -q -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -f test.sql
# Kiểu cột lệch production (zalo_users.is_fr boolean) thì migration phải từ chối ngay ở bước kiểm trước.
psql -X -q -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -c "ALTER TABLE zalo_users ALTER COLUMN is_fr TYPE boolean USING (is_fr = 1)"
out=$(psql -X -q -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -f ../../migrations/migration_v786_campaign_history_data.sql 2>&1 || true)
case "$out" in
  *"ERROR:  campaign_history_preflight_columns"*) echo "PASS: is_fr boolean: migration dừng ở campaign_history_preflight_columns" ;;
  *) echo "FAIL: is_fr boolean phải bị từ chối: $out"; exit 1 ;;
esac

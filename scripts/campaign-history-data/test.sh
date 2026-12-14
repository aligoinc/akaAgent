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

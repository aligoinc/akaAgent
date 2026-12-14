#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH="${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}:$PATH"
tmp=$(mktemp -d)
trap 'pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
initdb -D "$tmp/data" -U postgres -E UTF8 --no-locale >/dev/null
pg_ctl -D "$tmp/data" -o "-k $tmp -c listen_addresses=''" -w start >/dev/null
psql -X -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -f test.sql

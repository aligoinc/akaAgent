#!/bin/sh
# Fuzz / differential round for V786 (form "Lấy data từ chiến dịch cũ").
#   sh scripts/campaign-history-data/fuzz/round.sh <seed> [<real-sample-dir>]
# Env: PGBIN (default /usr/lib/postgresql/16/bin), PG_MODULE_DIR (dir containing node_modules/pg),
#      CASES (default 600), PG_LOCALE (icu = en-US ICU like production lower(), default | c),
#      FUZZ_OUT (findings json path), SCALE (synthetic dataset size, default 1), MAX_PAGES (cursor walk cap, default 40).
#  Real sample: node real-sample-sql.cjs meta|data <staff> prints read-only SQL (anonymizing) to run on production;
#  save each JSON result as meta.json / data-<staff>.json / errors.json in a directory outside the repo (real-sample-extract.cjs
#  pulls the JSON out of a saved MCP result) and pass that directory as the second argument.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
seed=${1:?seed}
real=${2:-}
export PATH="${PGBIN:-/usr/lib/postgresql/16/bin}:$PATH"
tmp=$(mktemp -d)
RUN=""
if [ "$(id -u)" = "0" ]; then chown postgres "$tmp"; RUN="runuser -u postgres --"; fi
trap '$RUN pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
if [ "${PG_LOCALE:-icu}" = "icu" ]; then
  LC_ALL=C $RUN initdb -D "$tmp/data" -U postgres -E UTF8 --locale-provider=icu --icu-locale=en-US --locale=C >/dev/null
else
  LC_ALL=C $RUN initdb -D "$tmp/data" -U postgres -E UTF8 --no-locale >/dev/null
fi
LC_ALL=C $RUN pg_ctl -D "$tmp/data" -o "-k $tmp -c listen_addresses='' -c timezone=UTC" -w start >/dev/null
psql -X -q -h "$tmp" -U postgres -v ON_ERROR_STOP=1 -f "$here/schema.sql" >/dev/null
PGHOST="$tmp" PGUSER=postgres PGDATABASE=postgres node "$here/fuzz.cjs" "$seed" "$real"

#!/usr/bin/env bash
# Kiểm V700 trên PostgreSQL 16 cục bộ: dựng tối thiểu các bảng V700 đọc / ghi, chạy migration + chỉ mục, kiểm từng phần.
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d); PORT=${PORT:-55700}
cleanup() { RUN "$PGBIN/pg_ctl -D $DIR/data stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
trap cleanup EXIT
chmod 777 "$DIR"
RUN "LC_ALL=C $PGBIN/initdb -D $DIR/data -U postgres -A trust -E UTF8 >/dev/null"
RUN "LC_ALL=C $PGBIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
P="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U postgres -d postgres"
$P -f scripts/assistant-sales-today/v700-fixture.sql >/dev/null
$P -f migrations/migration_v700_aka_assistant_sales_today.sql 2>&1 | grep -v NOTICE || true
$P -c "CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_campaign_engagement_responded_v700 ON public.auto_campaign_detail_zalo_engagement (organization_id, staff_id, responded_at DESC) WHERE responded_at IS NOT NULL" >/dev/null
$P -c "CREATE INDEX CONCURRENTLY IF NOT EXISTS auto_campaign_engagement_friended_v700 ON public.auto_campaign_detail_zalo_engagement (organization_id, staff_id, friended_at DESC) WHERE friended_at IS NOT NULL" >/dev/null
$P -At -f scripts/assistant-sales-today/v700-checks.sql 2>&1 | grep -E "PASS|FAIL|ERROR" | sed "s/.*NOTICE:  //"
[ "${PIPESTATUS[0]:-0}" = 0 ] && echo "V700 smoke: đạt"

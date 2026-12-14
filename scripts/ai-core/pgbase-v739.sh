#!/usr/bin/env bash
# Nền thử V739: nền Trợ lý aka chủ động (pgbase.sh: thông báo + V621/V622 + V624 + V697) + V700 + V701 + hai bản vá 06/12/2026
# (A6, email ngay) + V728, cộng các cột / bảng production mà nền cũ thiếu và V739 đọc.
# Dùng: source scripts/ai-core/pgbase-v739.sh; base_v739
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55739}"
source "$(dirname "${BASH_SOURCE[0]}")/../assistant-proactive/pgbase.sh"
base_v739() {
  local DIR="$ROOT/scripts/assistant-sales-today" SNAP="$ROOT/migrations/snapshots/assistant-proactive-email-20261206"
  base
  psql_ -f "$ROOT/migrations/migration_v697_aka_assistant_proactive.sql" >/dev/null
  psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201002011', 'migration_v697_aka_assistant_proactive', '{}')" >/dev/null
  psql_ -f "$DIR/v701-fixture.sql" >/dev/null
  psql_ -f "$ROOT/migrations/migration_v700_aka_assistant_sales_today.sql" >/dev/null
  psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201110654', 'migration_v700_aka_assistant_sales_today', '{}')" >/dev/null
  grep -E '^CREATE INDEX' -A2 "$ROOT/migrations/migration_v700_aka_assistant_sales_today_index.sql" | grep -v '^--$' | paste -sd' ' | sed 's/; /;\n/g' \
    | while IFS= read -r stmt; do [ -n "$stmt" ] && psql_ -c "$stmt" >/dev/null; done
  psql_ -f "$ROOT/migrations/migration_v701_aka_assistant_reply_waiting.sql" >/dev/null
  psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261201110730', 'migration_v701_aka_assistant_reply_waiting', '{}')" >/dev/null
  psql_ >/dev/null <<'SQL'
ALTER TABLE public.org_staff ADD COLUMN IF NOT EXISTS phone text;  -- production có cột này (V739 tìm khách theo SĐT)
CREATE TABLE IF NOT EXISTS public.aka_email_loi (
  email text PRIMARY KEY, is_email_loi boolean NOT NULL DEFAULT true, loai_loi text NOT NULL, chan_den timestamptz, ma_loi text,
  smtp_code integer, chi_tiet text, tieu_de_thu text, so_lan_loi integer NOT NULL DEFAULT 1, lan_dau_at timestamptz NOT NULL DEFAULT now(),
  lan_cuoi_at timestamptz NOT NULL DEFAULT now(), nguon text NOT NULL DEFAULT 'bounce', go_co_at timestamptz, go_co_boi text,
  updated_at timestamptz NOT NULL DEFAULT now());
SQL
  psql_ -f "$SNAP/migration_proactive_email_new.sql" >/dev/null
  psql_ -f "$SNAP/migration_proactive_email_loi.sql" >/dev/null
  psql_ -f "$ROOT/migrations/migration_v728_notification_events.sql" >/dev/null
  psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261206093108', 'migration_v728_notification_events', '{}')" >/dev/null
}

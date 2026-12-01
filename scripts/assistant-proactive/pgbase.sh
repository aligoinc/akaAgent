#!/usr/bin/env bash
# Nền thử V697: nền thông báo (pgenv.sh) + V621 + V622 + nền Trợ lý aka (fixture_assistant.sql) + V624, ràng buộc loại thông báo
# như production 30/11/2026, cộng các cột production mà nền cũ thiếu (auto_campaigns, auto_staff_device_presence).
# Dùng: source scripts/assistant-proactive/pgbase.sh; base
export NOTIFY_PG_PORT="${NOTIFY_PG_PORT:-55696}"
source "$(dirname "${BASH_SOURCE[0]}")/../notification-daily-reports/pgenv.sh"
base() {
  fresh
  psql_ -f "$ROOT/scripts/notification-daily-reports/v621_fixture.sql" >/dev/null 2>&1
  psql_ -f "$ROOT/migrations/migration_v621_notification_daily_reports.sql" >/dev/null
  psql_ -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('20261122004939', 'migration_v621_notification_daily_reports', '{}') ON CONFLICT DO NOTHING" >/dev/null
  psql_ -f "$ROOT/migrations/migration_v622_notification_morning_totals.sql" >/dev/null
  psql_ -f "$ROOT/scripts/notification-assistant-inbox/fixture_assistant.sql" >/dev/null
  psql_ >/dev/null <<'SQL'
ALTER TABLE public.auto_notifications DROP CONSTRAINT auto_notifications_event_type_check;
ALTER TABLE public.auto_notifications ADD CONSTRAINT auto_notifications_event_type_check CHECK (event_type = ANY (ARRAY['campaign.status_changed'::text,
  'account.status_changed'::text, 'report.scheduled'::text, 'data_group.membership_changed'::text, 'system.test'::text, 'system.verify_email'::text,
  'package.expiring'::text, 'assistant.result'::text, 'report.morning'::text]));
SQL
  psql_ -f "$ROOT/migrations/migration_v624_notification_assistant_inbox.sql" >/dev/null
  psql_ >/dev/null <<'SQL'
ALTER TABLE public.auto_campaigns ADD COLUMN IF NOT EXISTS schedule timestamptz, ADD COLUMN IF NOT EXISTS refresh_data boolean,
  ADD COLUMN IF NOT EXISTS extra_settings jsonb, ADD COLUMN IF NOT EXISTS data_target_source_mode text, ADD COLUMN IF NOT EXISTS schedule_type text;
CREATE INDEX IF NOT EXISTS auto_campaigns_staff_id_idx ON public.auto_campaigns (staff_id);
ALTER TABLE public.auto_staff_device_presence ADD COLUMN IF NOT EXISTS organization_id bigint, ADD COLUMN IF NOT EXISTS started_at timestamptz;
UPDATE public.auto_system_settings SET value = '{"audience":"all"}' WHERE key = 'notifications.assistant_inbox';
SQL
  # Trigger capture chiến dịch / tài khoản và hàm lọc "khách tự tạm dừng" đúng bản production 30/11/2026.
  psql_ -f "$ROOT/scripts/assistant-proactive/live_capture_20261130.sql" >/dev/null
}

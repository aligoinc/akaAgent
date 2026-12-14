-- Gỡ V755 (nguồn data tìm được trên Facebook). Xoá luôn mọi nguồn và bộ nhớ bài đã ghi.
-- Desktop / Web gặp RPC thiếu thì bỏ qua phần nguồn (không lỗi chạy chiến dịch).

BEGIN;

SET LOCAL lock_timeout = '3s';

DO $cron$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aka-agent-find-data-seen-cleanup') THEN
      PERFORM cron.unschedule('aka-agent-find-data-seen-cleanup');
    END IF;
  END IF;
END
$cron$;

DROP FUNCTION IF EXISTS public.aka_agent_find_data_sources(text, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_control_find_data_sources(bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_find_data_sources_core(bigint, bigint, text, jsonb, boolean);
DROP FUNCTION IF EXISTS private.aka_agent_find_data_seen_cleanup();
DROP FUNCTION IF EXISTS private.aka_agent_find_data_source_json(private.auto_find_data_sources, text, boolean);
DROP FUNCTION IF EXISTS private.aka_agent_find_data_contact_value(text, text, text, text);
DROP FUNCTION IF EXISTS private.aka_agent_find_data_value_key(text, text);
DROP FUNCTION IF EXISTS private.aka_agent_find_data_link_key(text);
DROP TABLE IF EXISTS private.auto_find_data_value_sources;
DROP TABLE IF EXISTS private.auto_find_data_seen_posts;
DROP TABLE IF EXISTS private.auto_find_data_sources;

DELETE FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v755\_%';

COMMIT;

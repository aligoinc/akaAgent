-- Gỡ V786. Chỉ xoá 3 hàm mới của V786, không đụng dữ liệu. Làm PostgREST nạp lại schema: chạy ngoài giờ làm việc.
BEGIN;
DROP FUNCTION IF EXISTS public.aka_agent_campaign_history_v1(bigint,bigint,jsonb);
DROP FUNCTION IF EXISTS private.campaign_history_read_v1(bigint,bigint,jsonb);
DROP FUNCTION IF EXISTS private.campaign_history_rows_v1(bigint[]);
DROP FUNCTION IF EXISTS private.campaign_history_text_v1(text);
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v786_campaign_history_data';
COMMIT;

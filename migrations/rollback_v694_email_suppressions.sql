-- Gỡ V694: bỏ trigger, RPC, hàm phụ và bảng danh sách email không nhận được thư (danh sách mất theo).
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TRIGGER IF EXISTS trg_aka_agent_capture_email_suppression ON public.auto_campaign_details;
DROP FUNCTION IF EXISTS public.aka_agent_email_suppressions(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_capture_email_suppression();
DROP FUNCTION IF EXISTS private.aka_agent_email_suppression_reason(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_email_suppression_address(text);
DROP TABLE IF EXISTS public.auto_email_suppressions;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v694_email_suppressions';
COMMIT;

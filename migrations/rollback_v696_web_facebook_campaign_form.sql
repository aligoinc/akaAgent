-- Gỡ v696 (form Facebook trên Web). Chiến dịch đã tạo vẫn còn và vẫn chạy trên Desktop.
-- Gỡ nhanh không cần DDL: đặt 'web.facebook_campaign_form' audience = off.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS public.aka_agent_control_facebook_campaign_append(bigint, bigint, bigint, text, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_control_facebook_campaign_update(bigint, bigint, bigint, timestamp with time zone, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_control_facebook_campaign_create(bigint, bigint, text, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS private.aka_agent_web_facebook_validate_campaign(bigint, bigint, text, bigint, bigint, jsonb);
DROP FUNCTION IF EXISTS public.aka_agent_control_facebook_form_access(bigint, bigint);
DROP FUNCTION IF EXISTS private.aka_agent_web_facebook_form_access(bigint, bigint);
DELETE FROM public.auto_system_settings WHERE key = 'web.facebook_campaign_form';
COMMIT;

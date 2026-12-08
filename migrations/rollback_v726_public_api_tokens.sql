-- Gỡ V726 (khoá API riêng cho Public API akaAgent). Xoá luôn mọi khoá khách đã tạo: chạy lại V726 thì khách phải tạo
-- khoá mới. Trước khi gỡ, đưa API Web về bản không đọc khoá (bản API mới thiếu V726 từ chối mọi request có khoá).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP FUNCTION IF EXISTS public.aka_agent_public_api_consume_rows(bigint, integer, integer);
DROP FUNCTION IF EXISTS public.aka_agent_public_api_authenticate(text, text, text, integer, integer);
DROP FUNCTION IF EXISTS public.aka_agent_control_public_api_tokens(bigint, bigint, text, jsonb);
DROP TABLE IF EXISTS public.auto_public_api_organization_usage;
DROP TABLE IF EXISTS public.auto_public_api_tokens;
DELETE FROM public.auto_system_settings
WHERE key IN ('public_api.limits', 'public_api.legacy_username_organizations');

COMMIT;

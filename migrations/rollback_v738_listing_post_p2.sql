-- V738 LISTING POST P2. SINH TỪ scripts/build-v738-sql.cjs, không sửa tay.
-- Gỡ V738 p2: xoá tin gốc, nháp, bộ trường, RPC, công tắc, mã thao tác, loại chiến dịch, cấu hình AI.
-- Từ chối khi đã có chiến dịch web_post_* (xoá / chuyển các chiến dịch đó trước).
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaigns WHERE action_id LIKE 'web\_post\_%') THEN
    RAISE EXCEPTION 'Còn chiến dịch web_post_*: xử lý trước khi gỡ';
  END IF;
END $pre$;
DELETE FROM public.ai_form_configs WHERE desktop_section_id LIKE 'listing.post.%' AND code LIKE 'app\_listing\_post\_%';
DELETE FROM public.auto_campaign_actions WHERE id LIKE 'web\_post\_%';
DELETE FROM public.auto_account_actions WHERE code LIKE 'web\_post\_%';
DELETE FROM public.auto_system_settings WHERE key = 'web_post.campaigns';
DROP FUNCTION IF EXISTS public.aka_agent_listing_post_v1(text, jsonb);
DROP FUNCTION IF EXISTS private.aka_agent_listing_review_json(private.auto_listing_post_reviews);
DROP FUNCTION IF EXISTS private.aka_agent_listing_review_next(integer, timestamptz, text);
DROP TABLE IF EXISTS private.auto_listing_post_reviews;
DROP TABLE IF EXISTS private.auto_listing_post_drafts;
DROP TABLE IF EXISTS private.auto_listing_site_specs;
DROP TABLE IF EXISTS private.auto_listing_posts;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v738_listing_post_p2';
COMMIT;

-- rollback_v805_tiktok_search_p2 · Sinh bằng scripts/build-v805-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_search' AND NOT is_active) THEN
    RAISE EXCEPTION 'V805 p2 chưa chạy hoặc chiến dịch đã được bật';
  END IF;
  IF EXISTS (SELECT FROM public.auto_campaigns WHERE action_id = 'tiktok_search') THEN RAISE EXCEPTION 'Không gỡ V805 khi đã có chiến dịch'; END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_search_suggest' AND is_builtin) IS DISTINCT FROM '3ef60c0966e6b9f26d9e894898eb35c8'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'tiktok_search_nav' AND is_builtin) IS DISTINCT FROM 'bcefbe7be48fe7aaf3896c8163ef95a3'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'tiktok_search_input' AND is_builtin) IS DISTINCT FROM '091917e366dd9708ec200f4eb0ba6e71'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'tiktok_search_suggestion_box' AND is_builtin) IS DISTINCT FROM '5f9d33c17c231e151afb4bce57af922a' THEN RAISE EXCEPTION 'Không gỡ block / element đã thay đổi'; END IF;
END $pre$;
DELETE FROM public.ai_form_configs WHERE code = 'app_tiktok_search_keywords';
DELETE FROM public.auto_outcome_policies WHERE source = 'v805' AND campaign_action_id = 'tiktok_search';
DELETE FROM public.auto_elements WHERE name IN ('tiktok_search_nav', 'tiktok_search_input', 'tiktok_search_suggestion_box');
DELETE FROM public.auto_blocks WHERE name IN ('[engine] tiktok_search_suggest');
DELETE FROM public.auto_campaign_action_data_types WHERE campaign_action_id = 'tiktok_search';
DELETE FROM public.auto_campaign_actions WHERE id = 'tiktok_search';
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v805_tiktok_search_p2';
  END IF;
END $ledger$;
COMMIT;

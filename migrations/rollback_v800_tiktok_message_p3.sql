-- rollback_v800_tiktok_message_p3 · Sinh bằng scripts/build-v800-sql.cjs. DDL chỉ chạy ngoài giờ.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT FROM public.auto_campaign_actions WHERE id = 'tiktok_message' AND NOT is_active) THEN
    RAISE EXCEPTION 'V800 p3 chưa chạy hoặc đã thay đổi';
  END IF;
  IF EXISTS (SELECT FROM public.auto_campaigns WHERE action_id = 'tiktok_message') OR EXISTS (SELECT FROM private.auto_tiktok_messaged_users) THEN
    RAISE EXCEPTION 'Không gỡ V800 khi đã có chiến dịch hoặc người nhận';
  END IF;
  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_resolve' AND is_builtin) IS DISTINCT FROM '2d97d6bfbeb33870edac156252578cbf'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_open' AND is_builtin) IS DISTINCT FROM '74b2f43763d7aa65de06421e79fd4e4f'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_type' AND is_builtin) IS DISTINCT FROM '5db6cd9903e98ad80f8f313c6170879d'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_submit' AND is_builtin) IS DISTINCT FROM '2560bf9f933e5bd614f8986490786e69'
     OR (SELECT md5(code) FROM public.auto_blocks WHERE name = '[engine] tiktok_dm_images' AND is_builtin) IS DISTINCT FROM 'fe859ed8bb3fed1a1fef864552244d9e'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmChallengeTitle' AND is_builtin) IS DISTINCT FROM 'e44a349fbef7a03fe07a545946cdf9e0'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmErrorPage' AND is_builtin) IS DISTINCT FROM '9537a584c355e3adaeb9d2eb60a4c2f5'
     OR (SELECT md5(xpath) FROM public.auto_elements WHERE name = 'TiktokDmRateLimitedNotice' AND is_builtin) IS DISTINCT FROM '79505dd4d7bcde338ac5ba08ee991d7f' THEN RAISE EXCEPTION 'Không gỡ block / element đã thay đổi'; END IF;
END $pre$;
DELETE FROM public.auto_outcome_policies WHERE source = 'v800' AND error_code IN ('err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked', 'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_rate_limited', 'err_tiktok_message_partial', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_message_self', 'err_tiktok_message_duplicate', 'err_tiktok_page_error');
DELETE FROM public.auto_error WHERE error_code IN ('err_tiktok_message_not_allowed', 'err_tiktok_message_recipient_suspended', 'err_tiktok_message_blocked', 'err_tiktok_message_unknown', 'err_tiktok_message_box_not_found', 'err_tiktok_message_rate_limited', 'err_tiktok_message_partial', 'err_tiktok_message_partial_rate_limited', 'err_tiktok_message_self', 'err_tiktok_message_duplicate');
DELETE FROM public.auto_elements WHERE name IN ('TiktokDmChallengeTitle', 'TiktokDmErrorPage', 'TiktokDmRateLimitedNotice');
DELETE FROM public.auto_blocks WHERE name IN ('[engine] tiktok_dm_resolve', '[engine] tiktok_dm_open', '[engine] tiktok_dm_type', '[engine] tiktok_dm_submit', '[engine] tiktok_dm_images');
DELETE FROM public.auto_campaign_action_data_types WHERE campaign_action_id = 'tiktok_message';
DELETE FROM public.auto_campaign_actions WHERE id = 'tiktok_message';
DELETE FROM public.auto_account_actions WHERE code = 'tiktok_message';
DELETE FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_message';
DELETE FROM public.auto_system_settings WHERE key = 'tiktok.message_max_chars';
DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v800_tiktok_message_p3';
  END IF;
END $ledger$;
COMMIT;

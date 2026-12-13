-- Gỡ V758 p3: xoá dữ liệu TikTok. SINH TỪ scripts/build-v758-sql.cjs.
-- Còn chiến dịch / tài khoản TikTok thì không xoá được loại chiến dịch: khi đó chỉ tắt setting (tiktok.campaigns = {"organizationIds": []}).
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auto_campaigns WHERE action_id = 'tiktok_comment_seeding') THEN
    RAISE EXCEPTION 'Gỡ V758 p3: còn chiến dịch TikTok, chỉ tắt setting tiktok.campaigns';
  END IF;
END $pre$;
DELETE FROM public.auto_outcome_policies WHERE source = 'v758';
DELETE FROM public.auto_account_action_status WHERE action_code IN ('tiktok_comment', 'tiktok_like')
   OR disabled_error_code IN ('err_tiktok_challenge', 'err_tiktok_logged_out', 'err_tiktok_comment_rate_limited', 'err_tiktok_target_not_found', 'err_tiktok_comment_restricted', 'err_tiktok_comment_box_not_found', 'err_tiktok_comment_unknown', 'err_tiktok_comment_rejected', 'err_tiktok_page_error', 'err_tiktok_no_video', 'err_tiktok_like_failed', 'err_tiktok_like_unknown');
DELETE FROM public.auto_error WHERE error_code IN ('err_tiktok_challenge', 'err_tiktok_logged_out', 'err_tiktok_comment_rate_limited', 'err_tiktok_target_not_found', 'err_tiktok_comment_restricted', 'err_tiktok_comment_box_not_found', 'err_tiktok_comment_unknown', 'err_tiktok_comment_rejected', 'err_tiktok_page_error', 'err_tiktok_no_video', 'err_tiktok_like_failed', 'err_tiktok_like_unknown');
DELETE FROM public.auto_elements WHERE name IN ('tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item', 'tiktok_search_video_item', 'tiktok_like_icon', 'tiktok_search_user_results');
DELETE FROM public.auto_blocks WHERE name IN ('[engine] tiktok_profile_videos', '[engine] tiktok_search_videos', '[engine] tiktok_like_video', '[engine] tiktok_search_accounts', '[engine] tiktok_open_video', '[engine] tiktok_comment_type', '[engine] tiktok_comment_submit');
DELETE FROM public.auto_campaign_actions WHERE id = 'tiktok_comment_seeding';
DELETE FROM public.category_item ci USING public.category_type t
WHERE t.id = ci.category_type_id AND t.namespace = 'common' AND t.code = 'data_type' AND ci.code IN ('tiktok_person', 'tiktok_video_url')
  AND NOT EXISTS (SELECT 1 FROM public.auto_account_contact_groups g WHERE g.data_type_category_item_id = ci.id);
DELETE FROM public.auto_account_actions WHERE code IN ('tiktok_comment', 'tiktok_like');
DELETE FROM public.aka_crm_status WHERE type = 'content_type' AND name = 'tiktok_comment';
DELETE FROM public.auto_system_settings WHERE key IN ('tiktok.campaigns', 'tiktok.max_comments', 'tiktok.comment_max_chars');
COMMIT;

-- Gỡ migration_v784_engine_facebook_group_post_frequency_rest: trả dòng chính sách FB02 × fb_post_group (nguồn v736) về bản V736 (data về hàng đợi, tạm dừng chiến dịch, không nghỉ).
-- Chỉ chạy khi dòng đang đúng bản V784 (đã ai sửa sau V784 thì dừng, không ghi đè). Sinh bằng scripts/build-v784-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE error_code = 'err_group_post_frequency_limit' AND action_code = 'fb_post_group' AND source = 'v736' AND is_active AND NOT is_delete AND target_effect = 'requeue'
                   AND campaign_effect = 'hold' AND streak_threshold = 1 AND campaign_hold_minutes = 360) THEN
    RAISE EXCEPTION 'Gỡ V784: dòng chính sách FB02 × fb_post_group khác bản V784';
  END IF;
END $pre$;

CREATE TEMP TABLE IF NOT EXISTS v784_snap (k text PRIMARY KEY, v text) ON COMMIT DROP;
INSERT INTO v784_snap
SELECT 'policies', md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p WHERE NOT (p.error_code = 'err_group_post_frequency_limit' AND p.action_code = 'fb_post_group' AND p.source = 'v736')
UNION ALL SELECT 'lint', count(*)::text FROM public.aka_agent_engine_policy_lint
UNION ALL SELECT 'others', md5(string_agg(public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', st, a, ca, 'desktop', ph)::text, '|' ORDER BY a, ca, ph, st))
  FROM (VALUES ('fb_add_friend', 'facebook_add_friend'), ('fb_comment', 'facebook_group_post'), ('fb_post_page', 'facebook_page_post'),
               ('fb_post_my_profile', 'facebook_timeline_post'), ('fb_join_group', 'facebook_join_group')) x(a, ca)
  CROSS JOIN unnest(ARRAY['before_send', 'in_flight', 'after_send']) ph CROSS JOIN unnest(ARRAY[NULL, 21, 22]::bigint[]) st
UNION ALL SELECT 'report', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure))
UNION ALL SELECT 'wait', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));

UPDATE public.auto_outcome_policies SET campaign_effect = NULL, streak_threshold = NULL, campaign_hold_minutes = NULL,
       description = '[anh chốt 08/12, câu 42392] FB02 đăng nhóm: block 2871 thấy Facebook từ chối cả lần đăng (hộp còn mở, nút Đăng bấm được, không còn "Đang đăng") thì báo chưa gửi; data về hàng đợi (nhóm chia sẻ kèm cũng về hàng đợi). Tạm dừng chiến dịch, không tính lượt như cũ. Lượt "không rõ đã gửi" vẫn đóng data (no_requeue_after_delivery).', revision = revision + 1, updated_at = now()
 WHERE error_code = 'err_group_post_frequency_limit' AND action_code = 'fb_post_group' AND source = 'v736' AND is_active AND NOT is_delete AND campaign_effect = 'hold' AND streak_threshold = 1 AND campaign_hold_minutes = 360;

DO $post$
BEGIN
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (before_send|null) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (before_send|21) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (before_send|22) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (in_flight|null) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (in_flight|21) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (in_flight|22) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (after_send|null) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":21,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (after_send|21) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 21, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_effect":"requeue","target_streak_effect":"increment"}'::jsonb THEN
    RAISE EXCEPTION 'Gỡ V784: chính sách gộp FB02 ở đăng nhóm (after_send|22) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;
  IF EXISTS (SELECT 1 FROM v784_snap s WHERE s.v IS DISTINCT FROM CASE s.k
      WHEN 'policies' THEN (SELECT md5(string_agg((to_jsonb(p) - 'updated_at')::text, '|' ORDER BY p.id)) FROM public.auto_outcome_policies p WHERE NOT (p.error_code = 'err_group_post_frequency_limit' AND p.action_code = 'fb_post_group' AND p.source = 'v736'))
      WHEN 'lint' THEN (SELECT count(*)::text FROM public.aka_agent_engine_policy_lint)
      WHEN 'others' THEN (SELECT md5(string_agg(public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', st, a, ca, 'desktop', ph)::text, '|' ORDER BY a, ca, ph, st))
        FROM (VALUES ('fb_add_friend', 'facebook_add_friend'), ('fb_comment', 'facebook_group_post'), ('fb_post_page', 'facebook_page_post'),
                     ('fb_post_my_profile', 'facebook_timeline_post'), ('fb_join_group', 'facebook_join_group')) x(a, ca)
        CROSS JOIN unnest(ARRAY['before_send', 'in_flight', 'after_send']) ph CROSS JOIN unnest(ARRAY[NULL, 21, 22]::bigint[]) st)
      WHEN 'report' THEN md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure))
      WHEN 'wait' THEN md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) END) THEN
    RAISE EXCEPTION 'Gỡ V784: có dòng chính sách khác, mã / thao tác khác, danh sách lint hoặc hàm bị đổi';
  END IF;
END $post$;

COMMIT;

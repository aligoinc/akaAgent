-- Gỡ migration_v736_engine_facebook_group_post_frequency_requeue: trả block 2871 và danh mục bước 4 về bản trước V736 (bản V703); tắt dòng chính sách nguồn v736 (không xoá).
-- Chỉ chạy khi block đang đúng bản V736 (đã ai sửa sau V736 thì dừng, không ghi đè). Sinh bằng scripts/build-v736-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '264638246d3ada878627b1d8be7140a4') THEN
    RAISE EXCEPTION 'Gỡ V736: block 2871 khác bản V736 (md5 264638246d3ada878627b1d8be7140a4)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v736$    helpers.log(message);
    // Hộp Tạo bài viết còn mở, nút Đăng bấm được, không còn "Đang đăng": Facebook đã từ chối cả lần đăng (ảnh + DOM yêu cầu 44 / 45 / 90), bài
    // chưa lên nhóm này lẫn nhóm chia sẻ kèm. Báo chưa đăng để data và nhóm chia sẻ kèm về hàng đợi. Không chắc như vậy thì báo như cũ.
    if (await hasVisibleElement('(' + submitButton + ")[not(@aria-disabled='true')]") && !await hasVisibleElement(postingNotice)) {
      return {
        ok: false, posted: false, submitClosed: false, publishTimeoutMs, waitMs: Date.now() - publishStarted, reason: 'frequency_limit', message,
        actionResult: { actionCode: 'fb_post_group', statusCode: 'campaign_detail_error', errorCode: 'err_group_post_frequency_limit', operationState: 'not_committed' }
      };
    }
    throw new Error(message);
  }
  const waitedMs = Date.now() - publishStarted;
$v736$, $v736$    helpers.log(message);
    throw new Error(message);
  }
  const waitedMs = Date.now() - publishStarted;
$v736$), updated_at = now()
 WHERE id = 2871;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '9345a22bb8817271980987dbc9225aaf', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '264638246d3ada878627b1d8be7140a4';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v736' AND is_active;

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '9345a22bb8817271980987dbc9225aaf')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '9345a22bb8817271980987dbc9225aaf')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v736' AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V736: dữ liệu chưa về bản trước V736';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'Gỡ V736: chính sách gộp FB02 ở đăng nhóm (before_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'Gỡ V736: chính sách gộp FB02 ở đăng nhóm (in_flight) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'Gỡ V736: chính sách gộp FB02 ở đăng nhóm (after_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send');
  END IF;
END $post$;

COMMIT;

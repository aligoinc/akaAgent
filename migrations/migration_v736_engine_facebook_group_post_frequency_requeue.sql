-- migration_v736_engine_facebook_group_post_frequency_requeue: đăng nhóm, Facebook ghi "giới hạn tần suất bạn đăng bài" (FB02) và từ chối cả lần đăng (câu 42392 của hộp thư lỗi, anh chốt
-- 08/12/2026; docs/ENGINE_V2_FACEBOOK_GROUP_POST_FREQUENCY_REQUEUE_V736.md). Sinh bằng scripts/build-v736-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v736-live-20261208.json), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của block chờ form đăng nhóm đóng (2871; bộ cũ 2624 không đổi), nhánh dò sớm chữ đỏ giới hạn tần suất: nút Đăng còn bấm
--     được và không còn "Đang đăng" thì trả kết quả "chưa gửi" (FB02, not_committed) thay vì ném lỗi ⇒ data chính và nhóm chia sẻ kèm không bị đóng
--     "không rõ đã gửi". Trường hợp khác ném lỗi như cũ.
--   * Một dòng chính sách FB02 × fb_post_group: data về hàng đợi. Tạm dừng chiến dịch, không tính lượt, câu ghi chú giữ như cũ.
-- Gỡ: rollback_v736_engine_facebook_group_post_frequency_requeue.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v736_%') THEN
      RAISE EXCEPTION 'V736: sổ migration đã có migration_v736_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND name = '[engine] fb_verify_group_post_form_closed' AND md5(code) = '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'V736: block 2871 khác bản đã đọc (md5 9345a22bb8817271980987dbc9225aaf), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2871;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V736: block 2871 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 4 AND block_id = 2871 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '9345a22bb8817271980987dbc9225aaf') THEN
    RAISE EXCEPTION 'V736: dòng danh mục bước 4 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_elements WHERE name IN ('GroupPostSubmitButtonAfterClick', 'GroupPostPostingNotice', 'GroupPostFrequencyLimitNotice');
  IF v_n <> 3 THEN RAISE EXCEPTION 'V736: thiếu element block 2871 dùng (có %)', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_group_post_frequency_limit' AND public_code = 'FB02' AND error_class = 'account_restricted'
                   AND customer_title = 'Facebook báo tài khoản đăng bài vào nhóm quá nhanh' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V736: mã FB02 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 22 AND code = 'campaign_detail_error' AND status_value = 'lỗi') THEN
    RAISE EXCEPTION 'V736: trạng thái 22 không phải "lỗi"';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v736'
                OR (error_code = 'err_group_post_frequency_limit' AND action_code = 'fb_post_group' AND is_active AND NOT is_delete)) THEN
    RAISE EXCEPTION 'V736: đã có chính sách nguồn v736 hoặc chính sách FB02 riêng cho đăng nhóm';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'V736: chính sách gộp FB02 ở đăng nhóm (before_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'V736: chính sách gộp FB02 ở đăng nhóm (in_flight) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send'))->>'target_effect' IS DISTINCT FROM 'complete' THEN
    RAISE EXCEPTION 'V736: chính sách gộp FB02 ở đăng nhóm (after_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send');
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v736$    helpers.log(message);
    throw new Error(message);
  }
  const waitedMs = Date.now() - publishStarted;
$v736$, $v736$    helpers.log(message);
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
$v736$), updated_at = now()
 WHERE id = 2871 AND strpos(code, $v736$    helpers.log(message);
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
$v736$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '264638246d3ada878627b1d8be7140a4', updated_at = now()
 WHERE id = 4 AND block_id = 2871 AND reviewed_code_md5 = '9345a22bb8817271980987dbc9225aaf';

INSERT INTO public.auto_outcome_policies (error_code, action_code, target_effect, description, source) VALUES
  ('err_group_post_frequency_limit', 'fb_post_group', 'requeue', '[anh chốt 08/12, câu 42392] FB02 đăng nhóm: block 2871 thấy Facebook từ chối cả lần đăng (hộp còn mở, nút Đăng bấm được, không còn "Đang đăng") thì báo chưa gửi; data về hàng đợi (nhóm chia sẻ kèm cũng về hàng đợi). Tạm dừng chiến dịch, không tính lượt như cũ. Lượt "không rõ đã gửi" vẫn đóng data (no_requeue_after_delivery).', 'v736');

DO $post$
DECLARE v_id bigint; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2871 AND md5(code) = '264638246d3ada878627b1d8be7140a4') THEN
    RAISE EXCEPTION 'V736 postflight: code block 2871 không ra đúng bản mong đợi (md5 264638246d3ada878627b1d8be7140a4)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2624 AND md5(code) = 'e433ac1a58ac08535c53010fdc5e9ba7') THEN
    RAISE EXCEPTION 'V736 postflight: block bộ cũ 2624 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2871 AND reviewed_code_md5 IS DISTINCT FROM '264638246d3ada878627b1d8be7140a4') THEN
    RAISE EXCEPTION 'V736 postflight: danh mục bước của block 2871 chưa ghi md5 mới';
  END IF;
  SELECT count(*), max(id) INTO v_n, v_id FROM public.auto_outcome_policies WHERE source = 'v736' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V736 postflight: % dòng chính sách mới', v_n; END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send'))->>'target_effect' IS DISTINCT FROM 'requeue' THEN
    RAISE EXCEPTION 'V736 postflight: chính sách gộp FB02 ở đăng nhóm (before_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight'))->>'target_effect' IS DISTINCT FROM 'requeue' THEN
    RAISE EXCEPTION 'V736 postflight: chính sách gộp FB02 ở đăng nhóm (in_flight) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions' - 'target_effect') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"pause","campaign_note_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.","detail_mode":"inherit","detail_status_id":22,"error_class":"account_restricted","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Facebook báo tài khoản đăng bài vào nhóm quá nhanh","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","requeue_after_minutes":30,"run_effect":"end_unit","target_streak_effect":"increment"}'::jsonb
     OR (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send'))->>'target_effect' IS DISTINCT FROM 'requeue' THEN
    RAISE EXCEPTION 'V736 postflight: chính sách gộp FB02 ở đăng nhóm (after_send) ra %', public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send');
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_add_friend', 'facebook_add_friend', 'desktop', 'after_send')->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V736 postflight: dòng chính sách mới áp nhầm cho fb_add_friend';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_comment', 'facebook_group_post', 'desktop', 'after_send')->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V736 postflight: dòng chính sách mới áp nhầm cho fb_comment';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send')->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V736 postflight: dòng chính sách mới áp nhầm cho fb_post_page';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_group_post_frequency_limit', 22, 'fb_post_my_profile', 'facebook_timeline_post', 'desktop', 'after_send')->'policy_ids') @> to_jsonb(v_id) THEN
    RAISE EXCEPTION 'V736 postflight: dòng chính sách mới áp nhầm cho fb_post_my_profile';
  END IF;
END $post$;

COMMIT;

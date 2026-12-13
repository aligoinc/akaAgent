-- migration_v762_engine_facebook_group_post_composer_dialog: đăng nhóm, bấm được ô đăng bài mà ô viết bài không hiện thì báo mã riêng FB59 "Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau" thay cho FB40
-- (docs/ENGINE_V2_FACEBOOK_GROUP_POST_COMPOSER_DIALOG_V762.md). Sinh bằng scripts/build-v762-sql.cjs (nguồn kiểm
-- scripts/fixtures/engine-v2-facebook/v762-live-20261212.json), không sửa tay. Thay hai thân hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.
--   * Bản "[engine]" của block mở ô đăng bài (2844; bộ cũ 27 không đổi): riêng đăng nhóm ở stage composer_dialog trả câu mới và ok: false (engine
--     chụp ảnh + DOM lỗi). Nhóm không có ô đăng bài (stage composer_button) và đăng trang cá nhân giữ nguyên kết quả.
--   * Một dấu hiệu ở facebook.error_signs đổi câu đó ra FB59. Dấu hiệu trên trang FB11 / FB14 vẫn được xét trước như hôm nay. Lượt đang mở lúc apply còn
--     giữ danh sách dấu hiệu cũ nên vẫn ra FB40 tới khi mở lượt mới.
--   * FB59: data về hàng đợi, không tính lượt, cộng chuỗi; 4 data liền thì tài khoản nghỉ đăng nhóm 3 giờ rồi tự thử lại, không dừng chiến dịch.
--   * aka_agent_engine_report_v1 (md5 b480c9e46e7717ad72a3e757cac40e05 → f20f38a64ad542dfdbb8fd7fe45000c3): đủ ngưỡng mà chính sách khai hold kèm số phút thì khoá thao tác
--     của tài khoản và kết thúc lượt, như NET01.
--   * aka_agent_engine_wait_note (md5 17e1824c9f1bdf6adddb432e0a60d484 → 1393f406f10470d6be3ed2e5ca0af6ba): câu nghỉ riêng của FB59; mã khác giữ nguyên.
-- Gỡ: rollback_v762_engine_facebook_group_post_composer_dialog.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v762_%') THEN
      RAISE EXCEPTION 'V762: sổ migration đã có migration_v762_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND name = '[engine] fb_open_composer' AND md5(code) = '046052b2cba1559bdd0020f52e306af4') THEN
    RAISE EXCEPTION 'V762: block 2844 khác bản đã đọc (md5 046052b2cba1559bdd0020f52e306af4), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2844;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762: block 2844 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 1 AND block_id = 2844 AND commit_level = 1
                   AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '046052b2cba1559bdd0020f52e306af4') THEN
    RAISE EXCEPTION 'V762: dòng danh mục bước 1 khác bản đã đọc';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '232a73c1ec0ae61329c945fe7f297ba0' THEN
    RAISE EXCEPTION 'V762: dòng facebook.error_signs đã đổi, đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_error WHERE is_active AND NOT is_delete AND (error_code, public_code, error_class) IN (
        ('err_fb_group_composer_editor_not_found', 'FB40', 'target_permanent'), ('err_fb_group_page_not_opened', 'FB57', 'transient'))) <> 2 THEN
    RAISE EXCEPTION 'V762: mã FB40 / FB57 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_composer_dialog_not_opened' OR public_code = 'FB59') THEN
    RAISE EXCEPTION 'V762: đã có mã FB59';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v762' OR error_code = 'err_fb_group_composer_dialog_not_opened') THEN
    RAISE EXCEPTION 'V762: đã có chính sách nguồn v762 hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed' AND status_value = 'thất bại') THEN
    RAISE EXCEPTION 'V762: trạng thái 21 không phải "thất bại"';
  END IF;
  -- Nghĩa mới của campaign_hold_minutes đi với ngưỡng: lúc đọc production chưa dòng nào dùng.
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE is_active AND NOT is_delete AND campaign_effect = 'hold' AND streak_threshold IS NOT NULL
               AND coalesce(campaign_hold_minutes, 0) > 0) THEN
    RAISE EXCEPTION 'V762: đã có chính sách khác dùng hold kèm ngưỡng và số phút';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'b480c9e46e7717ad72a3e757cac40e05' THEN
    RAISE EXCEPTION 'V762: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = true
                   AND provolatile = 'v' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}') THEN
    RAISE EXCEPTION 'V762: chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '17e1824c9f1bdf6adddb432e0a60d484' THEN
    RAISE EXCEPTION 'V762: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = false
                   AND provolatile = 's' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION 'V762: chủ / quyền / cấu hình của public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản đã đọc';
  END IF;
END $pre$;

CREATE TEMP TABLE v762_wait_before ON COMMIT DROP AS
SELECT e.error_code, u.t AS until, public.aka_agent_engine_wait_note(e.error_code, u.t) AS note FROM public.auto_error e
 CROSS JOIN (VALUES (NULL::timestamptz), (timestamptz '2026-12-12 18:30:00+07'), (timestamptz '2026-12-13 00:00:00+07')) u(t) WHERE e.error_code <> 'err_fb_group_composer_dialog_not_opened';

DO $patch$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  v_def := replace(v_def, '  v_thr_source text;
',
    '  v_thr_source text;
  v_thr_action text;
  v_rest_until timestamptz;
');
  v_def := replace(v_def, '        v_thr_source := v_contrib->>''errorCode'';
',
    '        v_thr_source := v_contrib->>''errorCode'';
        v_thr_action := v_contrib->>''actionCode'';
');
  v_def := replace(v_def, '    IF v_run_open AND v_thr_effect <> ''none'' AND v_streak = ''increment'' AND v_streak_count >= v_thr_threshold
',
    '    -- V762 (anh chốt 12/12/2026): chính sách khai ngưỡng kèm campaign_effect = ''hold'' và campaign_hold_minutes (FB59) thì đủ ngưỡng KHÔNG dừng chiến
    -- dịch mà tài khoản nghỉ thao tác vừa hỏng trong số phút đó: khoá thao tác rồi kết thúc lượt, như NET01. Bước nhận lượt ghi câu chờ
    -- (aka_agent_engine_wait_note) và tự chạy tiếp khi hết khoá; chuỗi chỉ về 0 khi có data thành công nên lần thử lại đầu tiên vẫn hỏng thì nghỉ tiếp.
    IF v_run_open AND v_thr_effect = ''hold'' AND coalesce(v_thr_hold, 0) > 0 AND v_thr_action IS NOT NULL AND v_streak = ''increment''
       AND v_streak_count >= v_thr_threshold AND v_camp_effect = ''none'' THEN
      v_rest_until := v_now + make_interval(mins => v_thr_hold);
      v_run_rank := greatest(v_run_rank, 2);
      IF NOT p_dry_run THEN
        INSERT INTO public.auto_account_action_status AS s (account_id, action_code, is_disable, date_enable, disabled_error_code, disabled_reason, disabled_at)
        VALUES (r.account_id, v_thr_action, true, v_rest_until, v_thr_source,
          regexp_replace(public.aka_agent_engine_wait_note(v_thr_source, v_rest_until), ''^⏳ '', ''''), v_now)
        ON CONFLICT (account_id, action_code) DO UPDATE SET is_disable = true, date_enable = EXCLUDED.date_enable,
          disabled_error_code = EXCLUDED.disabled_error_code, disabled_reason = EXCLUDED.disabled_reason, disabled_at = EXCLUDED.disabled_at, updated_at = v_now
        -- Như V671: khoá đang có còn hiệu lực và dài hơn (kể cả không thời hạn) thì giữ nguyên.
        WHERE NOT coalesce(s.is_disable AND (s.date_enable IS NULL OR (s.date_enable > v_now AND s.date_enable > EXCLUDED.date_enable)), false);
      END IF;
    ELSIF v_run_open AND v_thr_effect <> ''none'' AND v_streak = ''increment'' AND v_streak_count >= v_thr_threshold
');
  EXECUTE v_def;
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN
    RAISE EXCEPTION 'V762: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) sau khi thay không như bản sinh (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
END $patch$;

DO $patch$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure);
BEGIN
  v_def := replace(v_def, 'coalesce(e.customer_title, e.error_name, ''Tạm chờ'')',
    'coalesce(CASE WHEN p_error_code = ''err_fb_group_composer_dialog_not_opened'' THEN e.noti_campaign END, e.customer_title, e.error_name, ''Tạm chờ'')');
  v_def := replace(v_def, '    CASE WHEN e.public_code IS NOT NULL THEN '' ('' || e.public_code || '')'' ELSE '''' END
',
    '    CASE WHEN e.public_code IS NOT NULL THEN '' ('' || e.public_code || '')'' ELSE '''' END ||
    -- V762 (anh duyệt 12/12/2026): tài khoản nghỉ vì FB59 thì câu nghỉ nói lỗi từ đâu (noti_campaign) và kèm bước tiếp theo.
    CASE WHEN p_error_code = ''err_fb_group_composer_dialog_not_opened'' THEN coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''') ELSE '''' END
');
  EXECUTE v_def;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '1393f406f10470d6be3ed2e5ca0af6ba' THEN
    RAISE EXCEPTION 'V762: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) sau khi thay không như bản sinh (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
END $patch$;

UPDATE public.auto_blocks SET code = replace(code, $v762$    const actionResult = {
$v762$, $v762$    if (stage === 'composer_dialog' && actionCode === 'fb_post_group') {
      // Đăng nhóm: đã bấm ô đăng bài mà ô viết bài không hiện. Khác với nhóm không có ô đăng bài (kết quả bên dưới): hay gặp ở mọi nhóm của cùng một
      // tài khoản. Câu này được dấu hiệu ở facebook.error_signs đổi ra mã riêng; dấu hiệu trên trang (chưa vào nhóm, không xem được nội dung) vẫn
      // được xét trước. ok: false để engine chụp ảnh + DOM lỗi; trang đã rời trang nhóm thì không, để trang xác minh / đăng nhập ra mã của trang đó.
      const message = 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau';
      return {
        ...(isGroupPage(page.getURL()) ? { ok: false, error: message } : {}),
        opened: false,
        actionResult: { actionCode, statusCode: 'campaign_detail_error', errorCode: 'err_fb_group_composer_editor_not_found',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message,
          data: { error: raw, selector, stage, source: 'fb_open_composer' } }
      };
    }
    const actionResult = {
$v762$), updated_at = now()
 WHERE id = 2844 AND strpos(code, $v762$    if (stage === 'composer_dialog' && actionCode === 'fb_post_group') {
      // Đăng nhóm: đã bấm ô đăng bài mà ô viết bài không hiện. Khác với nhóm không có ô đăng bài (kết quả bên dưới): hay gặp ở mọi nhóm của cùng một
      // tài khoản. Câu này được dấu hiệu ở facebook.error_signs đổi ra mã riêng; dấu hiệu trên trang (chưa vào nhóm, không xem được nội dung) vẫn
      // được xét trước. ok: false để engine chụp ảnh + DOM lỗi; trang đã rời trang nhóm thì không, để trang xác minh / đăng nhập ra mã của trang đó.
      const message = 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau';
      return {
        ...(isGroupPage(page.getURL()) ? { ok: false, error: message } : {}),
        opened: false,
        actionResult: { actionCode, statusCode: 'campaign_detail_error', errorCode: 'err_fb_group_composer_editor_not_found',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message,
          data: { error: raw, selector, stage, source: 'fb_open_composer' } }
      };
    }
    const actionResult = {
$v762$) = 0;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '648b0eca923d33117a2dbf35c191ec82', updated_at = now()
 WHERE id = 1 AND block_id = 2844 AND reviewed_code_md5 = '046052b2cba1559bdd0020f52e306af4';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES
  ('engine v2', 'err_fb_group_composer_dialog_not_opened', 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau', 'V762 (engine v2): Đăng nhóm: đã bấm ô đăng bài của nhóm mà ô viết bài không hiện (nhóm không có ô đăng bài vẫn là FB40).', NULL, 'Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài. Tạm nghỉ đăng nhóm', '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB59', 'transient', 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau', 'Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài.');

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, campaign_hold_minutes, account_effect, login_effect, description, source) VALUES
  ('err_fb_group_composer_dialog_not_opened', 'fb_post_group', NULL, 21, 'write', '{message}', NULL, 'no_count', 'increment', 4, 'requeue', 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'hold', 180, 'none', 'none', 'FB59 đăng nhóm: bấm ô đăng bài mà ô viết bài không hiện; data về hàng đợi, không tính lượt, cộng chuỗi; 4 data liền thì tài khoản nghỉ đăng nhóm 180 phút rồi tự thử lại, không dừng chiến dịch (V762).', 'v762');

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]},{"code":"err_fb_post_not_confirmed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Chưa xác nhận được bài đã đăng"]},{"code":"err_fb_feature_blocked","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang tạm chặn tính năng này của tài khoản"]},{"code":"err_fb_group_composer_dialog_not_opened","source":"message","actions":["fb_post_group"],"phases":["before_send"],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = '232a73c1ec0ae61329c945fe7f297ba0';

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '648b0eca923d33117a2dbf35c191ec82') THEN
    RAISE EXCEPTION 'V762 postflight: code block 2844 không ra đúng bản mong đợi (md5 648b0eca923d33117a2dbf35c191ec82)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 27 AND md5(code) = '62b842acb7b45fdf4aad976775db3c56') THEN
    RAISE EXCEPTION 'V762 postflight: block bộ cũ 27 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2844 AND reviewed_code_md5 IS DISTINCT FROM '648b0eca923d33117a2dbf35c191ec82') THEN
    RAISE EXCEPTION 'V762 postflight: danh mục bước của block 2844 chưa ghi md5 mới';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'ef02da449f25993892db25ee4086319f' THEN
    RAISE EXCEPTION 'V762 postflight: dòng facebook.error_signs';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v762' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762 postflight: % dòng chính sách mới', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code = 'err_fb_group_composer_dialog_not_opened' AND public_code = 'FB59'
    AND error_class = 'transient' AND customer_title = 'Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau' AND customer_help IS NOT DISTINCT FROM 'Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài.';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V762 postflight: % mã mới đúng câu', v_n; END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN
    RAISE EXCEPTION 'V762 postflight: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = true
                   AND provolatile = 'v' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}') THEN
    RAISE EXCEPTION 'V762 postflight: chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '1393f406f10470d6be3ed2e5ca0af6ba' THEN
    RAISE EXCEPTION 'V762 postflight: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = false
                   AND provolatile = 's' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION 'V762 postflight: chủ / quyền / cấu hình của public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản đã đọc';
  END IF;
  v_text := public.aka_agent_engine_wait_note('err_fb_group_composer_dialog_not_opened', timestamptz '2026-12-12 18:30:00+07');
  IF v_text IS DISTINCT FROM '⏳ Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài. Tạm nghỉ đăng nhóm, chạy tiếp lúc 18:30 12/12 (FB59). Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài.' THEN RAISE EXCEPTION 'V762 postflight: câu nghỉ của FB59: %', v_text; END IF;
  SELECT count(*) INTO v_n FROM v762_wait_before b WHERE public.aka_agent_engine_wait_note(b.error_code, b.until) IS DISTINCT FROM b.note;
  IF v_n <> 0 THEN RAISE EXCEPTION 'V762 postflight: % câu chờ của mã khác bị đổi', v_n; END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_composer_dialog_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') || '{"campaign_effect":"hold","streak_threshold":4,"campaign_hold_minutes":180}'::jsonb) THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB59 (%) ra % (FB57: %)', 'before_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_fb_group_composer_editor_not_found', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'before_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"none","campaign_note_template":"Không thấy ô đăng bài trong nhóm","detail_mode":"write","detail_status_id":51,"error_class":"target_permanent","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Không thấy ô đăng bài trong nhóm","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","run_effect":"continue","target_effect":"complete","target_streak_effect":"ignore"}'::jsonb THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB40 (%) bị đổi', 'before_send';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_composer_dialog_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') || '{"campaign_effect":"hold","streak_threshold":4,"campaign_hold_minutes":180}'::jsonb) THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB59 (%) ra % (FB57: %)', 'in_flight', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_fb_group_composer_editor_not_found', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'in_flight') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"none","campaign_note_template":"Không thấy ô đăng bài trong nhóm","detail_mode":"write","detail_status_id":51,"error_class":"target_permanent","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Không thấy ô đăng bài trong nhóm","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","run_effect":"continue","target_effect":"complete","target_streak_effect":"ignore"}'::jsonb THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB40 (%) bị đổi', 'in_flight';
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_group_composer_dialog_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  IF v_p IS DISTINCT FROM ((public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') || '{"campaign_effect":"hold","streak_threshold":4,"campaign_hold_minutes":180}'::jsonb) THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB59 (%) ra % (FB57: %)', 'after_send', v_p, public.aka_agent_engine_resolve_policy('err_fb_group_page_not_opened', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions';
  END IF;
  IF (public.aka_agent_engine_resolve_policy('err_fb_group_composer_editor_not_found', NULL, 'fb_post_group', 'facebook_group_post', 'desktop', 'after_send') - 'policy_ids' - 'revisions') IS DISTINCT FROM '{"account_effect":"none","campaign_effect":"none","campaign_note_template":"Không thấy ô đăng bài trong nhóm","detail_mode":"write","detail_status_id":51,"error_class":"target_permanent","lock_action_codes":[],"lock_mode":"fixed_minutes","log_template":"Không thấy ô đăng bài trong nhóm","login_effect":"none","pace_mode":"full","quota_effect":"no_count","remaining_steps":"continue","run_effect":"continue","target_effect":"complete","target_streak_effect":"ignore"}'::jsonb THEN
    RAISE EXCEPTION 'V762 postflight: chính sách FB40 (%) bị đổi', 'after_send';
  END IF;

  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_group', 'before_send', '{"kind":"block","code":"err_fb_group_composer_dialog_not_opened","errorCode":"err_fb_group_composer_dialog_not_opened","message":"Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_group_composer_dialog_not_opened' THEN RAISE EXCEPTION 'V762 postflight: tín hiệu FB59 ra %', v_text; END IF;
END $post$;

COMMIT;

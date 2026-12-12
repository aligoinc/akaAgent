-- Gỡ migration_v762_engine_facebook_group_post_composer_dialog: trả block 2844, danh mục bước 1 và dòng facebook.error_signs về bản trước V762; hai thân hàm về bản
-- trước (PostgREST nạp lại schema, chạy ngoài giờ làm việc); tắt mã FB59 và dòng chính sách nguồn v762 (không xoá: auto_engine_outcomes có thể
-- đã giữ mã). Tài khoản đang nghỉ vì FB59 vẫn nghỉ tới hết giờ (tối đa 3 giờ). Chỉ chạy khi block và dòng dấu hiệu đang đúng bản V762 (đã ai sửa sau V762
-- thì dừng, không ghi đè). Sinh bằng scripts/build-v762-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '648b0eca923d33117a2dbf35c191ec82') THEN
    RAISE EXCEPTION 'Gỡ V762: block 2844 khác bản V762 (md5 648b0eca923d33117a2dbf35c191ec82)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM 'ef02da449f25993892db25ee4086319f' THEN
    RAISE EXCEPTION 'Gỡ V762: dòng facebook.error_signs khác bản V762';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'f20f38a64ad542dfdbb8fd7fe45000c3' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = true
                   AND provolatile = 'v' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}') THEN
    RAISE EXCEPTION 'Gỡ V762: chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '1393f406f10470d6be3ed2e5ca0af6ba' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = false
                   AND provolatile = 's' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION 'Gỡ V762: chủ / quyền / cấu hình của public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản đã đọc';
  END IF;
END $pre$;

CREATE TEMP TABLE v762_rollback_wait ON COMMIT DROP AS
SELECT e.error_code, u.t AS until, public.aka_agent_engine_wait_note(e.error_code, u.t) AS note FROM public.auto_error e
 CROSS JOIN (VALUES (NULL::timestamptz), (timestamptz '2026-12-12 18:30:00+07'), (timestamptz '2026-12-13 00:00:00+07')) u(t) WHERE e.error_code <> 'err_fb_group_composer_dialog_not_opened';

DO $patch$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure);
BEGIN
  v_def := replace(v_def, '    -- V762 (anh chốt 12/12/2026): chính sách khai ngưỡng kèm campaign_effect = ''hold'' và campaign_hold_minutes (FB59) thì đủ ngưỡng KHÔNG dừng chiến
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
',
    '    IF v_run_open AND v_thr_effect <> ''none'' AND v_streak = ''increment'' AND v_streak_count >= v_thr_threshold
');
  v_def := replace(v_def, '        v_thr_source := v_contrib->>''errorCode'';
        v_thr_action := v_contrib->>''actionCode'';
',
    '        v_thr_source := v_contrib->>''errorCode'';
');
  v_def := replace(v_def, '  v_thr_source text;
  v_thr_action text;
  v_rest_until timestamptz;
',
    '  v_thr_source text;
');
  EXECUTE v_def;
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'b480c9e46e7717ad72a3e757cac40e05' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) sau khi thay không như bản sinh (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
END $patch$;

DO $patch$
DECLARE v_def text := pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure);
BEGIN
  v_def := replace(v_def, '    CASE WHEN e.public_code IS NOT NULL THEN '' ('' || e.public_code || '')'' ELSE '''' END ||
    -- V762 (anh duyệt 12/12/2026): tài khoản nghỉ vì FB59 thì câu nghỉ nói lỗi từ đâu (noti_campaign) và kèm bước tiếp theo.
    CASE WHEN p_error_code = ''err_fb_group_composer_dialog_not_opened'' THEN coalesce(''. '' || nullif(btrim(e.customer_help), ''''), '''') ELSE '''' END
',
    '    CASE WHEN e.public_code IS NOT NULL THEN '' ('' || e.public_code || '')'' ELSE '''' END
');
  v_def := replace(v_def, 'coalesce(CASE WHEN p_error_code = ''err_fb_group_composer_dialog_not_opened'' THEN e.noti_campaign END, e.customer_title, e.error_name, ''Tạm chờ'')',
    'coalesce(e.customer_title, e.error_name, ''Tạm chờ'')');
  EXECUTE v_def;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '17e1824c9f1bdf6adddb432e0a60d484' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) sau khi thay không như bản sinh (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
END $patch$;

UPDATE public.auto_system_settings SET value = '[{"code":"err_fb_page_inbox_customer_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy khách hàng trong inbox page"]},{"code":"err_fb_page_inbox_wrong_conversation","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":[],"texts":["Không tìm thấy đúng khách hàng trong inbox page"]},{"code":"err_fb_upload_form_changed","source":"message","actions":[],"phases":["before_send"],"replaces":[],"texts":["Cần đúng 1 input file trong form đăng bài, tìm thấy 0","Input trong form không nhận ảnh/video"]},{"code":"err_fb_group_cannot_post_unavailable","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Bạn hiện không xem được nội dung này","This content isn''t available right now"]},{"code":"err_fb_group_cannot_post_not_member","source":"page","actions":["fb_post_group"],"phases":[],"replaces":["err_fb_group_composer_editor_not_found"],"texts":["Tham gia nhóm","Join group"]},{"code":"err_fb_comment_box_not_found","source":"message","actions":["fb_comment"],"phases":[],"replaces":[],"texts":["waitForSelector timeout"]},{"code":"err_fb_page_inbox_identity_required","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Facebook yêu cầu xác nhận danh tính trước khi Page gửi tin"]},{"code":"err_fb_page_inbox_cannot_reply_blocked_by_user","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Page không gửi được tin cho người này nữa"]},{"code":"err_fb_page_inbox_message_box_not_found","source":"message","actions":["fb_message_page_inbox_customer"],"phases":[],"replaces":["err_undefined"],"texts":["Không tìm thấy ô để nhập tin nhắn"]},{"code":"err_fb_group_post_request_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook báo gặp sự cố khi đăng bài"]},{"code":"err_fb_group_post_upload_failed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh hoặc video lên"]},{"code":"err_fb_account_access_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang giới hạn quyền truy cập của tài khoản"]},{"code":"err_fb_messenger_recipient_cannot_access_chat","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Người này chưa đăng nhập Messenger nên chưa nhận được tin"]},{"code":"err_fb_messenger_unavailable_target_not_messageable","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Facebook chỉ cho nhắn tin khi đã kết bạn với người này"]},{"code":"err_fb_ai_filter_unavailable","source":"message","actions":[],"phases":[],"replaces":[],"texts":["AI lọc bài tạm thời không dùng được"]},{"code":"err_fb_group_member_post_limited","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Quản trị viên nhóm đang hạn chế tài khoản đăng bài vào nhóm này"]},{"code":"err_fb_messenger_old_chat_not_opened","source":"message","actions":["fb_message_friend","fb_message_stranger"],"phases":[],"replaces":[],"texts":["Không mở được đoạn chat cũ để gửi tin cho người này"]},{"code":"err_fb_group_post_upload_failed_while_posting","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook không tải được ảnh lên khi đang đăng, bài có thể đã lên nhóm"]},{"code":"err_fb_post_not_confirmed","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Chưa xác nhận được bài đã đăng"]},{"code":"err_fb_feature_blocked","source":"message","actions":["fb_post_group"],"phases":[],"replaces":[],"texts":["Facebook đang tạm chặn tính năng này của tài khoản"]}]', updated_at = now()
 WHERE key = 'facebook.error_signs' AND md5(value) = 'ef02da449f25993892db25ee4086319f';
UPDATE public.auto_blocks SET code = replace(code, $v762$    if (stage === 'composer_dialog' && actionCode === 'fb_post_group') {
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
$v762$, $v762$    const actionResult = {
$v762$), updated_at = now()
 WHERE id = 2844;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '046052b2cba1559bdd0020f52e306af4', updated_at = now()
 WHERE id = 1 AND block_id = 2844 AND reviewed_code_md5 = '648b0eca923d33117a2dbf35c191ec82';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v762' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_group_composer_dialog_not_opened';

DO $post$
DECLARE v_n integer;
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure)) IS DISTINCT FROM 'b480c9e46e7717ad72a3e757cac40e05' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = true
                   AND provolatile = 'v' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres,aka_agent_chat_api=X/postgres,aka_agent_desktop=X/postgres}') THEN
    RAISE EXCEPTION 'Gỡ V762: chủ / quyền / cấu hình của public.aka_agent_engine_report_v1(bigint,uuid,jsonb,boolean,boolean) khác bản đã đọc';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure)) IS DISTINCT FROM '17e1824c9f1bdf6adddb432e0a60d484' THEN
    RAISE EXCEPTION 'Gỡ V762: thân public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản cần (md5 %)', md5(pg_get_functiondef('public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.aka_agent_engine_wait_note(text, timestamp with time zone)'::regprocedure AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef = false
                   AND provolatile = 's' AND proconfig = ARRAY['search_path=""']::text[] AND proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION 'Gỡ V762: chủ / quyền / cấu hình của public.aka_agent_engine_wait_note(text, timestamp with time zone) khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM v762_rollback_wait b WHERE public.aka_agent_engine_wait_note(b.error_code, b.until) IS DISTINCT FROM b.note;
  IF v_n <> 0 THEN RAISE EXCEPTION 'Gỡ V762: % câu chờ của mã khác bị đổi', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2844 AND md5(code) = '046052b2cba1559bdd0020f52e306af4')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2844 AND reviewed_code_md5 IS DISTINCT FROM '046052b2cba1559bdd0020f52e306af4')
     OR (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '232a73c1ec0ae61329c945fe7f297ba0'
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v762' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_group_composer_dialog_not_opened' AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V762: dữ liệu chưa về bản trước V762';
  END IF;
END $post$;

COMMIT;

-- migration_v797_facebook_page_inbox_search_reload: hộp thư Page, ô tìm kiếm không hiện gì (trang trên máy kẹt) thì tải lại hộp thư rồi tìm lại; vẫn không hiện thì mã mới FB62
-- (khách về hàng đợi, 4 khách liền thì tạm dừng chiến dịch) thay FB23 đóng khách. Anh chốt 15/12/2026 qua hộp chọn
-- (docs/ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_RELOAD_V797.md). Sinh bằng scripts/build-v797-sql.cjs (khối dựng từ scripts/build-v795-sql.cjs),
-- không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Bản "[engine]" của khối gửi tin hộp thư Page (2885; bộ cũ 2679 không đổi): md5 6d8d4815553de21bb222ac009328b96e -> e8614bb1674ffece15dc8355acdd72f0.
--   * Mã mới FB62 "Hộp thư Page trên máy không tìm được khách", câu bước tiếp theo "Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục."
--   * Chính sách hộp thư Page: khách về hàng đợi hẹn 30 phút, không ghi dòng lịch sử, không tính lượt, cộng chuỗi; 4 khách liền thì tạm
--     dừng chiến dịch; chạy tiếp khách sau, không nghỉ.
--   * Thêm FB62 vào engine.error_watch.knownCodes như FB61 (bộ kiểm lỗi không mở ca "mã chưa có kết luận").
-- Gỡ: rollback_v797_facebook_page_inbox_search_reload.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v797\_%') THEN
      RAISE EXCEPTION 'V797: sổ migration đã có migration_v797_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
      JOIN public.auto_blocks orig ON orig.id = c.source_block_id
      WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND md5(b.code) = '6d8d4815553de21bb222ac009328b96e'
        AND orig.id = 2679 AND md5(orig.code) = '86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c) THEN
    RAISE EXCEPTION 'V797: khối 2885 khác bản V795 đã đọc (md5 6d8d4815553de21bb222ac009328b96e), đọc lại và sinh lại';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2885;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V797: khối 2885 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 20 AND block_id = 2885 AND action_code = 'fb_message_page_inbox_customer'
                   AND commit_level = 1 AND reviewed_code_md5 = '6d8d4815553de21bb222ac009328b96e' FOR UPDATE) THEN
    RAISE EXCEPTION 'V797: dòng danh mục bước 20 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_search_not_responding' OR public_code = 'FB62') THEN
    RAISE EXCEPTION 'V797: đã có mã FB62';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v797') THEN
    RAISE EXCEPTION 'V797: đã có dòng chính sách nguồn v797';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb->'knownCodes') = 'array') THEN
    RAISE EXCEPTION 'V797: dòng engine.error_watch không có knownCodes';
  END IF;
END $pre$;

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help)
VALUES ('engine v2', 'err_fb_page_inbox_search_not_responding', 'Hộp thư Page trên máy không tìm được khách', 'V797 (engine v2): Hộp thư Page trên máy không tìm được khách', NULL, NULL, '{}', false, false, 'fixed_minutes',
  '{}', '{}', true, false, 'FB62', 'transient', 'Hộp thư Page trên máy không tìm được khách', 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.');

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_page_inbox_search_not_responding', 'fb_message_page_inbox_customer', NULL, NULL, 'suppress', 'Hộp thư Page trên máy không tìm được khách', 'Hộp thư Page trên máy không tìm được khách (FB62).', 'no_count', 'increment', 4, 'requeue_after', 30, 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'none', 'pause', 'none', 'none', '[anh chốt 15/12] FB62 hộp thư Page: ô tìm kiếm không hiện gì kể cả sau khi tải lại hộp thư; khách về hàng đợi 30 phút, không tính lượt, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch.', 'v797');

UPDATE public.auto_blocks SET updated_at = now(), code = replace(code,
$v797$    retry.ms = Date.now() - retryStarted
  }
  if (!searchResult || searchResult.found !== true) {$v797$,
$v797$    retry.ms = Date.now() - retryStarted
  }
  // Ô tìm kiếm vẫn không hiện gì sau lần tìm lại (không người nào, không có câu "Không tìm thấy kết quả"): trang hộp thư trên máy thường đã kẹt
  // (chiến dịch 77118 ngày 15/12). Tải lại hộp thư một lần rồi tìm lại. Vẫn không hiện gì thì không báo "không tìm thấy khách" (đóng khách) mà trả
  // mã FB62 thẳng để khách về hàng đợi. Tới đây chưa bấm, chưa nhập hay gửi gì.
  if (searchExtra.searchRetry && searchResult && searchResult.found !== true && (Number(searchResult.count) || 0) === 0
      && searchResult.noResultText !== true && searchResult.ambiguous !== true) {
    const reloadText = searchExtra.searchRetry.kind === 'short' ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName
    const reload = { result: 'stuck', reads: 0, count: 0, noResultText: false, ms: 0 }
    searchExtra.searchReload = reload
    const reloadStarted = Date.now()
    try {
      if (!/^\d+$/.test(inboxPageUid)) throw new Error('Thiếu Page ID hợp lệ để khôi phục Business Inbox')
      const inboxBaseUrl = String(vars.pageInboxUrl || input.pageInboxUrl || 'https://business.facebook.com/latest/inbox/all').trim()
      helpers.log('Ô tìm kiếm inbox page không hiện kết quả; đang tải lại hộp thư')
      throwIfCancelled()
      await page.navigate(inboxBaseUrl + '?asset_id=' + encodeURIComponent(inboxPageUid))
      await helpers.sleep(stepMs + 5000, signal)
      await prepareInboxSearch()
      await dom('setSearchText', { selector: searchInputXpath, text: reloadText })
      await helpers.sleep(stepMs + 3000, signal)
      for (let read = 0; read < 3; read++) {
        if (read > 0) await helpers.sleep(2000, signal)
        throwIfCancelled()
        const typed = await dom('searchTextMatches', { selector: searchInputXpath, text: reloadText })
        if (!typed || typed.ok !== true) break
        const again = await dom('clickExactSearchResult', { ...searchQuery, unique: true })
        reload.reads++
        if (!again) continue
        searchResult = again
        reload.count = Number(again.count) || 0
        reload.noResultText = again.noResultText === true
        if (again.found === true) { reload.result = 'found'; break }
        if (reload.count > 0 || reload.noResultText || again.ambiguous === true) { reload.result = 'answered'; break }
      }
    } catch (error) {
      throwIfCancelled()
      // Lỗi mạng khi mở trang giữ đường cũ (luật lỗi mạng của engine), không đổi thành FB62.
      if (/ERR_[A-Z_]+ \(-\d+\)/.test(String((error && error.message) || error))) throw error
      reload.failed = true
    }
    reload.ms = Date.now() - reloadStarted
    if (reload.result === 'stuck') {
      if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
      throwIfCancelled()
      // Ảnh phải thấy ô tìm kiếm lúc lỗi. Lượt sau tự xóa ô này trước khi tìm.
      searchNeedsCleanup = false
      const stuckMessage = 'Hộp thư Page trên máy không tìm được khách'
      return {
        ...evidenceSample(), error: stuckMessage, reason: 'search_not_responding', customerName, customerPsid, ...searchExtra,
        actionResult: {
          actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_search_not_responding',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: stuckMessage,
          data: { source: 'fb_send_page_inbox_message', reason: 'search_not_responding', searchRetry: searchExtra.searchRetry, searchReload: reload }
        }
      }
    }
  }
  if (!searchResult || searchResult.found !== true) {$v797$)
 WHERE id = 2885 AND md5(code) = '6d8d4815553de21bb222ac009328b96e';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'e8614bb1674ffece15dc8355acdd72f0', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = '6d8d4815553de21bb222ac009328b96e';

UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') || jsonb_build_array('err_fb_page_inbox_search_not_responding'::text))::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND NOT ((value::jsonb->'knownCodes') ? 'err_fb_page_inbox_search_not_responding');

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id = s.block_id
      WHERE b.id = 2885 AND s.id = 20 AND md5(b.code) = 'e8614bb1674ffece15dc8355acdd72f0' AND s.reviewed_code_md5 = md5(b.code)) THEN
    RAISE EXCEPTION 'V797 postflight: khối hoặc bước không ra đúng bản mong đợi (md5 e8614bb1674ffece15dc8355acdd72f0)';
  END IF;
  IF (SELECT md5(value) FROM public.auto_system_settings WHERE key = 'facebook.error_signs') IS DISTINCT FROM '819aaddca8f24b6b4e7aab08f927f4ac' THEN
    RAISE EXCEPTION 'V797 postflight: dòng facebook.error_signs đã đổi';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v797' AND is_active AND NOT is_delete;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V797 postflight: % dòng chính sách mới', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND public_code = 'FB62' AND is_active AND NOT is_delete
                   AND customer_title = 'Hộp thư Page trên máy không tìm được khách' AND customer_help = 'Vui lòng mở tab Trình duyệt của tài khoản, vào hộp thư Page và thử tìm tên một khách; tìm được thì tắt hẳn app, mở lại rồi bấm Tiếp tục.' AND error_class = 'transient') THEN
    RAISE EXCEPTION 'V797 postflight: mã FB62';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_search_not_responding') THEN
    RAISE EXCEPTION 'V797 postflight: knownCodes chưa có FB62';
  END IF;

  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_search_not_responding', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after'
     OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '30'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '4'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'pace_mode' IS DISTINCT FROM 'none'
     OR v_p->>'log_template' IS DISTINCT FROM 'Hộp thư Page trên máy không tìm được khách' THEN
    RAISE EXCEPTION 'V797 postflight: chính sách FB62 (%) ra %', 'before_send', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_search_not_responding', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after'
     OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '30'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '4'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'pace_mode' IS DISTINCT FROM 'none'
     OR v_p->>'log_template' IS DISTINCT FROM 'Hộp thư Page trên máy không tìm được khách' THEN
    RAISE EXCEPTION 'V797 postflight: chính sách FB62 (%) ra %', 'in_flight', v_p;
  END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_inbox_search_not_responding', NULL, 'fb_message_page_inbox_customer', 'facebook_page_to_message', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after'
     OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '30'
     OR v_p->>'target_streak_effect' IS DISTINCT FROM 'increment'
     OR v_p->>'streak_threshold' IS DISTINCT FROM '4'
     OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause'
     OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count'
     OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress'
     OR v_p->>'run_effect' IS DISTINCT FROM 'continue'
     OR v_p->>'remaining_steps' IS DISTINCT FROM 'skip'
     OR v_p->>'pace_mode' IS DISTINCT FROM 'none'
     OR v_p->>'log_template' IS DISTINCT FROM 'Hộp thư Page trên máy không tìm được khách' THEN
    RAISE EXCEPTION 'V797 postflight: chính sách FB62 (%) ra %', 'after_send', v_p;
  END IF;
  SELECT c.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_message_page_inbox_customer', 'before_send',
    '{"kind":"block","code":"err_fb_page_inbox_search_not_responding","errorCode":"err_fb_page_inbox_search_not_responding","message":"Hộp thư Page trên máy không tìm được khách"}'::jsonb) c;
  IF v_text IS DISTINCT FROM 'err_fb_page_inbox_search_not_responding' THEN RAISE EXCEPTION 'V797 postflight: tín hiệu FB62 ra %', v_text; END IF;
END $post$;

COMMIT;

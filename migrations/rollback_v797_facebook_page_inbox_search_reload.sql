-- Gỡ migration_v797_facebook_page_inbox_search_reload: trả khối 2885 và danh mục bước 20 về bản V795; tắt FB62 và dòng chính sách nguồn v797 (không xoá:
-- auto_engine_outcomes có thể đã giữ mã); bỏ FB62 khỏi engine.error_watch.knownCodes. Chỉ chạy khi khối đang đúng bản V797 (đã ai sửa sau
-- V797 thì dừng, không ghi đè). Khách đang về hàng đợi vì FB62 giữ nguyên, tới hẹn thì chạy như thường. Sinh bằng scripts/build-v797-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'e8614bb1674ffece15dc8355acdd72f0' FOR UPDATE)
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'e8614bb1674ffece15dc8355acdd72f0' FOR UPDATE) THEN
    RAISE EXCEPTION 'Gỡ V797: khối hoặc bước khác bản V797 (md5 e8614bb1674ffece15dc8355acdd72f0)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(code,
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
  if (!searchResult || searchResult.found !== true) {$v797$,
$v797$    retry.ms = Date.now() - retryStarted
  }
  if (!searchResult || searchResult.found !== true) {$v797$)
 WHERE id = 2885 AND md5(code) = 'e8614bb1674ffece15dc8355acdd72f0';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '6d8d4815553de21bb222ac009328b96e', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'e8614bb1674ffece15dc8355acdd72f0';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v797' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_page_inbox_search_not_responding';
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - 'err_fb_page_inbox_search_not_responding')::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_search_not_responding';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = '6d8d4815553de21bb222ac009328b96e')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM '6d8d4815553de21bb222ac009328b96e')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v797' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_search_not_responding' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_search_not_responding') THEN
    RAISE EXCEPTION 'Gỡ V797: dữ liệu chưa về bản V795';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v797_facebook_page_inbox_search_reload';
  END IF;
END $post$;

COMMIT;

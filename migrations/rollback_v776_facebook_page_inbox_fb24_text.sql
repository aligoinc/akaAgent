-- Gỡ migration_v776_facebook_page_inbox_fb24_text: trả khối 2885 và danh mục bước 20 về bản V775; tắt FB61 và hai dòng chính sách nguồn v776 (không xoá: auto_engine_outcomes
-- có thể đã giữ mã); trả câu mã FB24; bỏ FB61 khỏi engine.error_watch.knownCodes. Chỉ chạy khi khối đang đúng bản V776 (đã ai sửa sau V776 thì
-- dừng, không ghi đè). Dòng lịch sử đã ghi giữ nguyên. Sinh bằng scripts/build-v776-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'e43d2545c61d468f104ba5a1c5cb3a53') THEN
    RAISE EXCEPTION 'Gỡ V776: khối 2885 khác bản V776 (md5 e43d2545c61d468f104ba5a1c5cb3a53)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v776$  rowPick.waitMs = Date.now() - pickStarted
  // Page có từ 2 cuộc trò chuyện đúng y tên khách: không biết người nào là khách nên không bấm, không đọc tên khung chat (khung có thể đang là
  // khách trước cùng tên), không gửi. Trả mã thẳng, không qua dấu hiệu lỗi. Chưa nhập hay gửi gì.
  if (!picked && rowPick.matches >= 2) {
    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    return {
      error: duplicateMessage, reason: 'duplicate_name', customerName, customerPsid, ...searchExtra,
      actionResult: {
        actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_inbox_duplicate_name',
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: duplicateMessage,
        data: { source: 'fb_send_page_inbox_message', reason: 'duplicate_name', rowPick }
      }
    }
  }
  if (picked) {
$v776$, $v776$  rowPick.waitMs = Date.now() - pickStarted
  if (picked) {
$v776$), updated_at = now()
 WHERE id = 2885;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'cba7b3598aae099d2dabecb79f74c91a', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = 'e43d2545c61d468f104ba5a1c5cb3a53';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v776' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code = 'err_fb_page_inbox_duplicate_name';
UPDATE public.auto_error SET customer_title = 'Chưa xác minh được người nhận trên Page', noti_campaign = 'Chưa xác minh được đúng hội thoại khách trên Page', noti_running_process = 'Chưa xác minh được đúng hội thoại khách trên Page',
  updated_at = now()
 WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND customer_title = 'Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi';
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb->'knownCodes') - 'err_fb_page_inbox_duplicate_name')::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_duplicate_name';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2885 AND md5(code) = 'cba7b3598aae099d2dabecb79f74c91a')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2885 AND reviewed_code_md5 IS DISTINCT FROM 'cba7b3598aae099d2dabecb79f74c91a')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v776' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_duplicate_name' AND is_active)
     OR NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_fb_page_inbox_wrong_conversation' AND customer_title = 'Chưa xác minh được người nhận trên Page' AND noti_campaign = 'Chưa xác minh được đúng hội thoại khách trên Page')
     OR EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'engine.error_watch' AND (value::jsonb->'knownCodes') ? 'err_fb_page_inbox_duplicate_name') THEN
    RAISE EXCEPTION 'Gỡ V776: dữ liệu chưa về bản V775';
  END IF;
END $post$;

COMMIT;

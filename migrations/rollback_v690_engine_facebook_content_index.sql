-- Gỡ V690: bỏ 11 luật, trả code block 2885 và md5 bước 20 về bản trước. Chỉ dữ liệu. Sinh bằng scripts/build-v690-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $undo$
DECLARE n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'Gỡ V690: block 2885 không đúng bản cần (md5 060031f3fb3c622b00db614169865a56)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'Gỡ V690: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'Gỡ V690: block bộ cũ 2679 khác bản đã đọc';
  END IF;
  DELETE FROM public.auto_outcome_signal_rules WHERE source = 'v690' AND pattern = '%aka_agent_engine_take_content_index_v_: %fetch failed%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 11 THEN RAISE EXCEPTION 'Xoá % luật, cần 11: không phải DB sau V690', n; END IF;
END $undo$;
UPDATE public.auto_blocks SET code = replace(code, $v690$    let prepared
    try {
      prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
    } catch (error) {
      // Không lấy được câu nội dung từ máy chủ vì mạng: chưa gõ, chưa gửi gì nên báo lỗi mạng kèm "chưa gửi" để data về hàng đợi.
      const failure = String(error && error.message ? error.message : error)
      if ((signal && signal.aborted) || !/aka_agent_engine_take_content_index_v\d+: .*fetch failed/.test(failure)) throw error
      const failureMessage = 'Lỗi nhắn tin khách inbox page đến ' + customerName + ': ' + failure
      return {
        error: failureMessage, customerName, customerPsid,
        actionResult: {
          actionCode: 'fb_message_page_inbox_customer', statusCode: 'campaign_detail_error', errorCode: 'err_network_offline',
          inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message: failureMessage,
          data: { source: 'fb_send_page_inbox_message', reason: 'content_index_unavailable' }
        }
      }
    }
$v690$, $v690$    const prepared = await helpers.prepareCampaignContent({ rewriteCode: __aiRewriteUsingCode, recipientName: customerName })
$v690$), updated_at = now()
 WHERE id = 2885 AND md5(code) = '060031f3fb3c622b00db614169865a56';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'd7657b8e27bd1ea4fa2671a99c08101d', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = '060031f3fb3c622b00db614169865a56';
DO $done$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = 'd7657b8e27bd1ea4fa2671a99c08101d') THEN
    RAISE EXCEPTION 'Gỡ V690 xong: block 2885 không đúng bản cần (md5 d7657b8e27bd1ea4fa2671a99c08101d)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = 'd7657b8e27bd1ea4fa2671a99c08101d') THEN
    RAISE EXCEPTION 'Gỡ V690 xong: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'Gỡ V690 xong: block bộ cũ 2679 khác bản đã đọc';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v690_engine_facebook_content_index';
  END IF;
END $done$;
COMMIT;

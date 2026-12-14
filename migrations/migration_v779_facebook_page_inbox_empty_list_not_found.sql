-- V779. Sinh bằng scripts/build-v779-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v779\_%') THEN
      RAISE EXCEPTION 'V779 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='0f83af6ee4520a7012111c25ca70f26d'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='0f83af6ee4520a7012111c25ca70f26d' FOR UPDATE)
    THEN RAISE EXCEPTION 'V779: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(code,
$v779$  if (picked) {
    await helpers.sleep(3000, signal)
    rowPick.opened = await openedState(picked)$v779$,
$v779$  // Tìm ra người mà bấm vào thì danh sách không có cuộc trò chuyện nào: Page không còn cuộc trò chuyện với người này. Báo như không tìm thấy khách
  // (FB23, trạng thái "Không tồn tại"). Ảnh phải thấy tên khách trong ô tìm kiếm cạnh danh sách trống: giữ ô tìm kiếm, lượt sau tự xoá trước khi tìm.
  // Chưa nhập hay gửi gì. Danh sách có dòng mà không dòng nào đúng tên khách thì đi tiếp như cũ.
  if (!picked && rowPick.rows === 0) {
    if (canCapture) await helpers.captureInboxSearchMiss().catch(() => null)
    throwIfCancelled()
    searchNeedsCleanup = false
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', emptyList: true, customerName, customerPsid, ...searchExtra, ...evidenceSample() }
  }
  if (picked) {
    await helpers.sleep(3000, signal)
    rowPick.opened = await openedState(picked)$v779$)
    WHERE id=2885 AND md5(code)='0f83af6ee4520a7012111c25ca70f26d';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='b9306b92d1e9460b5d68b4b5ccdf73e5'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='0f83af6ee4520a7012111c25ca70f26d';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='b9306b92d1e9460b5d68b4b5ccdf73e5' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V779: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;

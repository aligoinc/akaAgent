-- V777. Sinh bằng scripts/build-v777-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v777\_%') THEN
      RAISE EXCEPTION 'V777 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='e43d2545c61d468f104ba5a1c5cb3a53'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='e43d2545c61d468f104ba5a1c5cb3a53' FOR UPDATE)
    THEN RAISE EXCEPTION 'V777: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(replace(replace(replace(replace(code,
$v777$// Desktop mới tự chụp. Desktop 11.8.0 chỉ chụp khi thấy ok:false: lấy mẫu có hạn, mã lỗi và chính sách không đổi.
const canCapture = typeof helpers.captureInboxSearchMiss === 'function'
const evidenceSample = every => !canCapture && Date.now() < 1797267600000 && Number(vars.inputDataId) % every === 0
  ? { ok: false, evidenceSample: true } : {}
$v777$,
$v777$// Mọi lượt không gửi được (FB23, FB24, FB61) trả ok:false để app chụp ảnh sau khi khối kết thúc, khách bấm "Xem" ở tab Lịch sử chạy.
// ok:false không đổi mã, trạng thái, lịch sử, chuỗi lỗi.
const canCapture = typeof helpers.captureInboxSearchMiss === 'function'
const evidenceSample = () => ({ ok: false, evidenceSample: true })
$v777$),
$v777$    const sample = evidenceSample(shortName ? 10 : 3)
$v777$,
$v777$    const sample = evidenceSample()
$v777$),
$v777$    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    return {
      error: duplicateMessage,$v777$,
$v777$    const duplicateMessage = 'Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người'
    // Ảnh phải thấy các dòng trùng tên: giữ ô tìm kiếm. Lượt sau tự xoá ô này trước khi tìm.
    searchNeedsCleanup = false
    return {
      ...evidenceSample(), error: duplicateMessage,$v777$),
$v777$      ...(!changed ? evidenceSample(3) : {})
$v777$,
$v777$      ...evidenceSample()
$v777$),
$v777$  // Lượt lấy mẫu FB24 ở Desktop 11.8.0 (chụp sau khi khối kết thúc): gõ lại đúng chữ$v777$,
$v777$  // Lượt FB24 (app chụp sau khi khối kết thúc): gõ lại đúng chữ$v777$)
    WHERE id=2885 AND md5(code)='e43d2545c61d468f104ba5a1c5cb3a53';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='0f83af6ee4520a7012111c25ca70f26d'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='e43d2545c61d468f104ba5a1c5cb3a53';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='0f83af6ee4520a7012111c25ca70f26d' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V777: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;

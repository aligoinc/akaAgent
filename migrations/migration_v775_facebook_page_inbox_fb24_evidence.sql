-- V775. Sinh bằng scripts/build-v775-sql.cjs. Chỉ dữ liệu, không đổi RPC hoặc tải lại schema.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $patch$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v775\_%') THEN
      RAISE EXCEPTION 'V775 đã có trong sổ';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id=b.id
      JOIN public.auto_blocks orig ON orig.id=c.source_block_id
      WHERE b.id=2885 AND b.name='[engine] fb_send_page_inbox_message' AND md5(b.code)='d8aae106be2ab1f2cddf924567fd773f'
        AND orig.id=2679 AND md5(orig.code)='86217720edd3c1c04495c7c061d26bea' FOR UPDATE OF b, orig, c)
    OR (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id=2885) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id=2885 AND id=20
      AND action_code='fb_message_page_inbox_customer' AND commit_level=1 AND reviewed_code_md5='d8aae106be2ab1f2cddf924567fd773f' FOR UPDATE)
    THEN RAISE EXCEPTION 'V775: block hoặc bước đã thay đổi'; END IF;

  UPDATE public.auto_blocks SET updated_at=now(), code=replace(code,
$v775$  if (!verified) return stopUnverified()
$v775$,
$v775$  // Lượt lấy mẫu FB24 ở Desktop 11.8.0 (chụp sau khi khối kết thúc): gõ lại đúng chữ đã tìm và bấm lại kết quả tìm kiếm để ảnh thấy danh sách
  // đang lọc như lúc chọn dòng (khối đã xoá ô tìm kiếm trước bước xác minh tên). Kết quả đã chốt là FB24: không bấm dòng, không nhập, không gửi gì
  // thêm; lỗi ở bước này bỏ qua. Lượt sau tự xoá ô tìm kiếm trước khi tìm.
  async function refilterForEvidence() {
    try {
      const text = searchExtra.searchRetry && searchExtra.searchRetry.kind === 'short'
        ? nameWords[0] + ' ' + nameWords[nameWords.length - 1] : customerName
      const typed = await dom('setSearchText', { selector: searchInputXpath, text })
      if (!typed || typed.found !== true) return
      await helpers.sleep(stepMs + 3000, signal)
      await dom('clickExactSearchResult', { ...searchQuery, unique: !!searchExtra.searchRetry })
      await helpers.sleep(stepMs + 6000, signal)
    } catch (error) {}
  }
  if (!verified) {
    const unverified = stopUnverified()
    if (unverified.evidenceSample) await refilterForEvidence()
    return unverified
  }
$v775$)
    WHERE id=2885 AND md5(code)='d8aae106be2ab1f2cddf924567fd773f';
  UPDATE public.auto_engine_block_steps SET updated_at=now(), reviewed_code_md5='cba7b3598aae099d2dabecb79f74c91a'
    WHERE id=20 AND block_id=2885 AND reviewed_code_md5='d8aae106be2ab1f2cddf924567fd773f';
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_steps s ON b.id=s.block_id
      WHERE b.id=2885 AND s.id=20 AND md5(b.code)='cba7b3598aae099d2dabecb79f74c91a' AND s.reviewed_code_md5=md5(b.code))
    THEN RAISE EXCEPTION 'V775: hậu kiểm block hoặc bước không khớp'; END IF;
END $patch$;
COMMIT;

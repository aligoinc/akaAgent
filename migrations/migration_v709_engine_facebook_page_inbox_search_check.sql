-- V709 (03/12/2026): engine v2 Facebook, block "[engine] fb_send_page_inbox_message" (2885), nhánh không tìm thấy khách trong hộp thư Page (FB23): ghi số kết
-- quả tìm kiếm vào kết quả bước (chỉ số đếm, không tên) và lấy mẫu 1/10 lượt để app chụp ảnh + DOM đúng lúc còn kết quả tìm. Chỉ để điều tra câu
-- 26488: mã lỗi, câu cho khách, chính sách giữ nguyên. Chỉ dữ liệu: code block 2885 và md5 đã duyệt của bước 20; bộ cũ (block 2679) không đổi.
-- Không DDL (PostgREST không nạp lại schema), có hiệu lực ngay ở mọi bản app chạy engine.
-- Sinh bằng: node scripts/build-v709-sql.cjs   Kiểm: scripts/engine-v2-facebook/v709-smoke.cjs   Gỡ: migrations/rollback_v709_engine_facebook_page_inbox_search_check.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $pre$
BEGIN
  -- Hai IF lồng: một biểu thức AND vẫn phân tích bảng sổ cả khi to_regclass trả NULL (DB không có sổ).
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v709\_%') THEN
      RAISE EXCEPTION 'V709 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'V709: block 2885 không đúng bản cần (md5 060031f3fb3c622b00db614169865a56)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = '060031f3fb3c622b00db614169865a56') THEN
    RAISE EXCEPTION 'V709: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'V709: block bộ cũ 2679 khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(
    replace(
    code,
    $v709$    if (action === 'clickExactSearchResult') {
$v709$,
    $v709$    if (action === 'searchStats') {
      const looseText = text => {
        let out = '';
        for (const ch of String(text || '').normalize('NFD').toLocaleLowerCase()) {
          const code = ch.codePointAt(0);
          if (code >= 0x300 && code <= 0x36f) continue;
          if (ch === 'đ') { out += 'd'; continue; }
          if ((ch >= '0' && ch <= '9') || ch.toLocaleUpperCase() !== ch.toLocaleLowerCase()) out += ch;
          else if (out && out[out.length - 1] !== ' ') out += ' ';
        }
        return out.trim();
      };
      const shown = el => !!el && el.isConnected && typeof el.getClientRects === 'function' && el.getClientRects().length > 0;
      const wanted = normalizeText(payload.name || '');
      const loose = looseText(payload.name || '');
      const items = all(payload.selector);
      const texts = items.map(el => String(el.innerText || el.textContent || ''));
      const looseItems = texts.map(looseText);
      return {
        count: items.length,
        visible: items.filter(shown).length,
        exact: texts.filter(text => normalizeText(text) === wanted).length,
        looseMatch: loose ? looseItems.filter(text => text === loose).length : 0,
        contains: loose ? looseItems.filter(text => text.length >= 3 && text !== loose && (text.includes(loose) || loose.includes(text))).length : 0,
        progressbars: all("//*[@role='progressbar']").filter(shown).length
      };
    }

    if (action === 'clickExactSearchResult') {
$v709$),
    $v709$  if (!searchResult || searchResult.found !== true) {
    return { error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid }
  }
$v709$,
    $v709$  if (!searchResult || searchResult.found !== true) {
    // Không thấy khách: ghi số kết quả tìm kiếm ngay lúc đó và 2 giây sau (chỉ số đếm, không ghi tên ai); không bấm gì thêm, vẫn báo không tìm thấy.
    const statsOf = stats => stats && typeof stats === 'object' ? { count: stats.count, visible: stats.visible, exact: stats.exact,
      looseMatch: stats.looseMatch, contains: stats.contains, progressbars: stats.progressbars } : null
    const searchCheck = { waitMs: stepMs + 3000,
      genericName: /^(người dùng facebook|facebook user)$/.test(normalizeInboxName(customerName).normalize('NFC').toLocaleLowerCase()) }
    searchCheck.now = statsOf(await dom('searchStats', { selector: searchResultXpath, name: customerName }).catch(() => null))
    try {
      await helpers.sleep(2000, signal)
      searchCheck.late = statsOf(await dom('searchStats', { selector: searchResultXpath, name: customerName }).catch(() => null))
    } catch (error) {
      if (!(signal && signal.aborted)) throw error
    }
    // Lấy mẫu theo mã data: báo bước lỗi để app chụp ảnh + DOM, và để nguyên ô tìm kiếm cho ảnh thấy kết quả tìm (lượt data sau tự xoá).
    const evidenceSample = Number(vars.inputDataId) % 10 === 0
    if (evidenceSample) searchNeedsCleanup = false
    return { ...(evidenceSample ? { ok: false, evidenceSample: true } : {}),
      error: 'Không tìm thấy khách hàng trong inbox page', reason: 'not_found', customerName, customerPsid, searchCheck }
  }
$v709$)
 WHERE id = 2885 AND md5(code) = '060031f3fb3c622b00db614169865a56';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '5ac23fa6ab126fd5a3aa651255a73a44', updated_at = now()
 WHERE id = 20 AND block_id = 2885 AND reviewed_code_md5 = '060031f3fb3c622b00db614169865a56';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2885 AND b.name = '[engine] fb_send_page_inbox_message' AND c.source_block_id = 2679 AND md5(b.code) = '5ac23fa6ab126fd5a3aa651255a73a44') THEN
    RAISE EXCEPTION 'V709 sau khi sửa: block 2885 không đúng bản cần (md5 5ac23fa6ab126fd5a3aa651255a73a44)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_steps WHERE block_id = 2885) <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps
       WHERE id = 20 AND block_id = 2885 AND commit_level = 1 AND reviewed_code_md5 = '5ac23fa6ab126fd5a3aa651255a73a44') THEN
    RAISE EXCEPTION 'V709 sau khi sửa: dòng danh mục bước của block 2885 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2679 AND md5(code) = '86217720edd3c1c04495c7c061d26bea') THEN
    RAISE EXCEPTION 'V709 sau khi sửa: block bộ cũ 2679 khác bản đã đọc';
  END IF;
END $post$;
COMMIT;

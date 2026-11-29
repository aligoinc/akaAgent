-- migration_v686_engine_facebook_paste_click_fuzz_fixes: sửa 4 chỗ block 2845 (dán nội dung) / 2847 (bấm Đăng) và nhánh nút "Gửi" của 2 element, tìm ra bằng kiểm thử lặp V684 + V685
-- (scripts/engine-v2-facebook/v684-v685-fuzz.cjs: DOM lỗi thật + nội dung bài thật + mô phỏng Facebook, có dữ liệu sai cố ý). Sinh bằng
-- scripts/build-v686-sql.cjs từ scripts/engine-v2-facebook/v686-fix.cjs, không sửa tay. Chỉ dữ liệu, không DDL. Bộ cũ 28 / 30 không đổi.
--   * Block 2845: đọc ô soạn đang hiện; khoá so nội dung không phụ thuộc NFD / NFC; nội dung chỉ có emoji vẫn so được; ô có sẵn bản nháp cùng nội
--     dung thì đếm số lần. Bản V684 dán lần hai (nội dung lặp đôi) ở cả 4 ca dù Facebook đã nhận lần đầu.
--   * Block 2847: chữ số đổi trong hộp không tính là Facebook nhận cú bấm (bản V685 không bấm lại khi hộp có bộ đếm % chạy).
--   * fb_post_button / GroupPostSubmitButtonAfterClick: nút "Gửi" chỉ trong hộp có công tắc "Đăng ẩn danh" (bản V685: hộp có công tắc bất kỳ).
-- Gỡ: rollback_v686_engine_facebook_paste_click_fuzz_fixes.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v686_%') THEN
      RAISE EXCEPTION 'V686: sổ migration đã có migration_v686_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND name = '[engine] fb_type_post_content' AND md5(code) = 'cddbe17babe1a5cc3b63d346f6469246') THEN
    RAISE EXCEPTION 'V686: block 2845 khác bản đã đọc (md5 cddbe17babe1a5cc3b63d346f6469246), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 28 AND md5(code) = 'd6c5e9a59ac466b0ba8101bf3f74d4a2') THEN
    RAISE EXCEPTION 'V686: block bộ cũ 28 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND name = '[engine] fb_click_post_button' AND md5(code) = '0394ac6695215fee0b03f55fec958a9f') THEN
    RAISE EXCEPTION 'V686: block 2847 khác bản đã đọc (md5 0394ac6695215fee0b03f55fec958a9f), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 30 AND md5(code) = '4389c339487296b488aa010edb3ddcef') THEN
    RAISE EXCEPTION 'V686: block bộ cũ 30 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND md5(xpath) = '563a21b3f31824e14cf1a0ba32673640') THEN
    RAISE EXCEPTION 'V686: element fb_post_button khác bản V685';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND md5(xpath) = '39f5c603ca657d8ac95ac9246c398d22') THEN
    RAISE EXCEPTION 'V686: element GroupPostSubmitButtonAfterClick khác bản V685';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps
   WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0394ac6695215fee0b03f55fec958a9f';
  IF v_n <> 2 THEN RAISE EXCEPTION 'V686: dòng danh mục bước 2 / 3 khác bản đã đọc'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id IN (2847, 2845);
  IF v_n <> 2 THEN RAISE EXCEPTION 'V686: số dòng danh mục bước của block 2847 / 2845 khác bản đã đọc'; END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v686$  const contentKey = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
$v686$, $v686$  const letterKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const symbolKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[\s\p{M}\p{Cf}]+/gu, '')
  let contentKey = letterKey
$v686$), updated_at = now()
 WHERE id = 2845 AND strpos(code, $v686$  const letterKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const symbolKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[\s\p{M}\p{Cf}]+/gu, '')
  let contentKey = letterKey
$v686$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v686$    const found = document.evaluate(__args[0], document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return found ? String(found.innerText || found.textContent || '') : '';$v686$, $v686$    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    let found = null;
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      if (!el || el.nodeType !== 1) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) { found = el; break; }
    }
    return found ? String(found.innerText || found.textContent || '') : '';$v686$), updated_at = now()
 WHERE id = 2845 AND strpos(code, $v686$    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    let found = null;
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      if (!el || el.nodeType !== 1) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) { found = el; break; }
    }
    return found ? String(found.innerText || found.textContent || '') : '';$v686$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v686$  const expectedKey = contentKey(await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text))$v686$, $v686$  const expectedText = await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text)
  if (!letterKey(expectedText)) contentKey = symbolKey
  const expectedKey = contentKey(expectedText)$v686$), updated_at = now()
 WHERE id = 2845 AND strpos(code, $v686$  const expectedText = await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text)
  if (!letterKey(expectedText)) contentKey = symbolKey
  const expectedKey = contentKey(expectedText)$v686$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v686$  const keyBeforePaste = contentKey(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe || keyBeforePaste.includes(pasteProbe)) return false
    const startedAt = Date.now()
    while (true) {
      if (contentKey(await composerText(dialog)).includes(pasteProbe)) return true$v686$, $v686$  const probeCount = value => pasteProbe ? contentKey(value).split(pasteProbe).length - 1 : 0
  const countBeforePaste = probeCount(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe) return false
    const startedAt = Date.now()
    while (true) {
      if (probeCount(await composerText(dialog)) > countBeforePaste) return true$v686$), updated_at = now()
 WHERE id = 2845 AND strpos(code, $v686$  const probeCount = value => pasteProbe ? contentKey(value).split(pasteProbe).length - 1 : 0
  const countBeforePaste = probeCount(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe) return false
    const startedAt = Date.now()
    while (true) {
      if (probeCount(await composerText(dialog)) > countBeforePaste) return true$v686$) = 0;
UPDATE public.auto_blocks SET code = replace(code, $v686$    if (!postState.visible || postState.disabled || postState.busy || postState.text !== textBeforeClick) {
$v686$, $v686$    if (!postState.visible || postState.disabled || postState.busy || postState.text.replace(/\d+/g, '#') !== textBeforeClick.replace(/\d+/g, '#')) {
$v686$), updated_at = now()
 WHERE id = 2847 AND strpos(code, $v686$    if (!postState.visible || postState.disabled || postState.busy || postState.text.replace(/\d+/g, '#') !== textBeforeClick.replace(/\d+/g, '#')) {
$v686$) = 0;
UPDATE public.auto_elements SET xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'' and @aria-labelledby=//*[normalize-space(.)=''Đăng ẩn danh'' or normalize-space(.)=''Post anonymously'']/@id]]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]' WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'']]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]';
UPDATE public.auto_elements SET xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'' and @aria-labelledby=//*[normalize-space(.)=''Đăng ẩn danh'' or normalize-space(.)=''Post anonymously'']/@id]]//*[@role=''button'' and .=''Gửi'']' WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'']]//*[@role=''button'' and .=''Gửi'']';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '115315d194b0a4700076fef6f98d8a5e', updated_at = now()
 WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0394ac6695215fee0b03f55fec958a9f';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND md5(code) = 'a4567f7f8ab5afc92a6eb739fb5d5ab1') THEN
    RAISE EXCEPTION 'V686 postflight: block 2845 không ra đúng bản mong đợi (md5 a4567f7f8ab5afc92a6eb739fb5d5ab1)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 28 AND md5(code) = 'd6c5e9a59ac466b0ba8101bf3f74d4a2') THEN
    RAISE EXCEPTION 'V686 postflight: block bộ cũ 28 bị đổi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '115315d194b0a4700076fef6f98d8a5e') THEN
    RAISE EXCEPTION 'V686 postflight: block 2847 không ra đúng bản mong đợi (md5 115315d194b0a4700076fef6f98d8a5e)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 30 AND md5(code) = '4389c339487296b488aa010edb3ddcef') THEN
    RAISE EXCEPTION 'V686 postflight: block bộ cũ 30 bị đổi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND md5(xpath) = '3ad72e600cb7a356d2c9d252c9665242') THEN
    RAISE EXCEPTION 'V686 postflight: element fb_post_button không ra đúng bản mong đợi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND md5(xpath) = '54f9161b12ab5f64ff9f8e41c08da813') THEN
    RAISE EXCEPTION 'V686 postflight: element GroupPostSubmitButtonAfterClick không ra đúng bản mong đợi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2847 AND reviewed_code_md5 IS DISTINCT FROM '115315d194b0a4700076fef6f98d8a5e') THEN
    RAISE EXCEPTION 'V686 postflight: danh mục bước của block 2847 chưa ghi md5 mới';
  END IF;
END $post$;

COMMIT;

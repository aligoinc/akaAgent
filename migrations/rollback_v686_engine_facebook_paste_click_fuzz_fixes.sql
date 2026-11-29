-- Gỡ migration_v686_engine_facebook_paste_click_fuzz_fixes: trả block 2845 / 2847, 2 element và dòng danh mục bước 2 / 3 về bản V684 / V685. Chỉ chạy khi
-- đang đúng bản V686 (đã ai sửa sau V686 thì dừng). Sinh bằng scripts/build-v686-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND md5(code) = 'a4567f7f8ab5afc92a6eb739fb5d5ab1') THEN
    RAISE EXCEPTION 'Gỡ V686: block 2845 khác bản V686';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '115315d194b0a4700076fef6f98d8a5e') THEN
    RAISE EXCEPTION 'Gỡ V686: block 2847 khác bản V686';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND md5(xpath) = '3ad72e600cb7a356d2c9d252c9665242') THEN
    RAISE EXCEPTION 'Gỡ V686: element fb_post_button khác bản V686';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND md5(xpath) = '54f9161b12ab5f64ff9f8e41c08da813') THEN
    RAISE EXCEPTION 'Gỡ V686: element GroupPostSubmitButtonAfterClick khác bản V686';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v686$  const probeCount = value => pasteProbe ? contentKey(value).split(pasteProbe).length - 1 : 0
  const countBeforePaste = probeCount(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe) return false
    const startedAt = Date.now()
    while (true) {
      if (probeCount(await composerText(dialog)) > countBeforePaste) return true$v686$, $v686$  const keyBeforePaste = contentKey(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe || keyBeforePaste.includes(pasteProbe)) return false
    const startedAt = Date.now()
    while (true) {
      if (contentKey(await composerText(dialog)).includes(pasteProbe)) return true$v686$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v686$  const expectedText = await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text)
  if (!letterKey(expectedText)) contentKey = symbolKey
  const expectedKey = contentKey(expectedText)$v686$, $v686$  const expectedKey = contentKey(await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text))$v686$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v686$    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    let found = null;
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      if (!el || el.nodeType !== 1) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) { found = el; break; }
    }
    return found ? String(found.innerText || found.textContent || '') : '';$v686$, $v686$    const found = document.evaluate(__args[0], document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return found ? String(found.innerText || found.textContent || '') : '';$v686$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v686$  const letterKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const symbolKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[\s\p{M}\p{Cf}]+/gu, '')
  let contentKey = letterKey
$v686$, $v686$  const contentKey = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
$v686$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v686$    if (!postState.visible || postState.disabled || postState.busy || postState.text.replace(/\d+/g, '#') !== textBeforeClick.replace(/\d+/g, '#')) {
$v686$, $v686$    if (!postState.visible || postState.disabled || postState.busy || postState.text !== textBeforeClick) {
$v686$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_elements SET xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'']]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]' WHERE name = 'fb_post_button' AND xpath = '//*[@role=''dialog'']//*[(@aria-label=''Đăng'' or @aria-label=''Post'') and @role=''button''] | //*[@role=''dialog''][.//input[@role=''switch'' and @aria-labelledby=//*[normalize-space(.)=''Đăng ẩn danh'' or normalize-space(.)=''Post anonymously'']/@id]]//*[@aria-label=''Gửi'' and @role=''button''] | //*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')]';
UPDATE public.auto_elements SET xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'']]//*[@role=''button'' and .=''Gửi'']' WHERE name = 'GroupPostSubmitButtonAfterClick' AND xpath = '//*[not(@aria-hidden)]/form//*[@role=''button'' and (contains(.,''Post'') or .=''Đăng'')] | //*[not(@aria-hidden)]/form[.//input[@role=''switch'' and @aria-labelledby=//*[normalize-space(.)=''Đăng ẩn danh'' or normalize-space(.)=''Post anonymously'']/@id]]//*[@role=''button'' and .=''Gửi'']';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '0394ac6695215fee0b03f55fec958a9f', updated_at = now()
 WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '115315d194b0a4700076fef6f98d8a5e';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND md5(code) = 'cddbe17babe1a5cc3b63d346f6469246')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '0394ac6695215fee0b03f55fec958a9f')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'fb_post_button' AND md5(xpath) = '563a21b3f31824e14cf1a0ba32673640')
     OR NOT EXISTS (SELECT 1 FROM public.auto_elements WHERE name = 'GroupPostSubmitButtonAfterClick' AND md5(xpath) = '39f5c603ca657d8ac95ac9246c398d22')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2847 AND reviewed_code_md5 IS DISTINCT FROM '0394ac6695215fee0b03f55fec958a9f') THEN
    RAISE EXCEPTION 'Gỡ V686: dữ liệu chưa về bản trước V686';
  END IF;
END $post$;

COMMIT;

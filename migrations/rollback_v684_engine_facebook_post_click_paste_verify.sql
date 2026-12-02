-- Gỡ migration_v684_engine_facebook_post_click_paste_verify: trả block 2845 / 2847 và dòng danh mục bước 2 / 3 về bản trước V684. Chỉ chạy khi cả hai
-- block đang đúng bản V684 (đã ai sửa sau V684 thì dừng, không ghi đè). Sinh bằng scripts/build-v684-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND md5(code) = 'cddbe17babe1a5cc3b63d346f6469246') THEN
    RAISE EXCEPTION 'Gỡ V684: block 2845 khác bản V684 (md5 cddbe17babe1a5cc3b63d346f6469246)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '0d5615795ce6239de2634c4c287971de') THEN
    RAISE EXCEPTION 'Gỡ V684: block 2847 khác bản V684 (md5 0d5615795ce6239de2634c4c287971de)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = replace(code, $v684$return { typed: true, content: text, rewrittenContent: shouldRewriteContentEachRun, pasteCheck: vars.facebookPasteCheck || null }
$v684$, $v684$return { typed: true, content: text, rewrittenContent: shouldRewriteContentEachRun }
$v684$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v684$  // Ảnh + DOM yêu cầu 23 / 24 (2 tổ chức): lần dán đầu bị báo "không nhận" vì Facebook đưa nội dung vào ô chậm hơn 750 ms, block dán lần hai
  // nên ô có nội dung lặp đôi mà lượt vẫn báo lỗi. Trước khi dán lại và trước khi báo lỗi, chờ xem nội dung đã vào ô chưa.
  // Ghi vào kết quả bước (auto_run_steps.output) để đếm sau khi apply: null = lần dán đầu được nhận ngay.
  vars.facebookPasteCheck = null
  const contentKey = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const composerText = async selector => await page.evaluate(`
    const found = document.evaluate(__args[0], document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return found ? String(found.innerText || found.textContent || '') : '';
  `, selector)
  const expectedKey = contentKey(await page.evaluate(`
    const template = document.createElement('template');
    template.innerHTML = String(__args[0] || '');
    return String(template.content.textContent || '');
  `, text))
  const pasteProbe = expectedKey.slice(0, 40)
  const keyBeforePaste = contentKey(await composerText(dialog))
  const pastedTextArrived = async timeoutMs => {
    if (!pasteProbe || keyBeforePaste.includes(pasteProbe)) return false
    const startedAt = Date.now()
    while (true) {
      if (contentKey(await composerText(dialog)).includes(pasteProbe)) return true
      if (Date.now() - startedAt >= timeoutMs) return false
      await helpers.sleep(250, signal)
    }
  }
  try {
    await page.paste(dialog, text, { mimeType: 'text/html' })
  } catch (e) {
    if (signal && signal.aborted) throw e
    if (await pastedTextArrived(8000)) {
      vars.facebookPasteCheck = 'arrived_late'
      helpers.log('Nội dung đã vào ô soạn bài, không dán lại')
    } else {
      vars.facebookPasteCheck = 'pasted_twice'
      try {
        await page.paste(dialog, text, { mimeType: 'text/html' })
      } catch (e2) {
        if (signal && signal.aborted) throw e2
        if (!(await pastedTextArrived(8000))) throw e2
        vars.facebookPasteCheck = 'pasted_twice_arrived_late'
        helpers.log('Nội dung đã vào ô soạn bài sau lần dán thứ hai')
      }
    }
  }
$v684$, $v684$  try {
    await page.paste(dialog, text, { mimeType: 'text/html' })
  } catch (e) {
    if (signal && signal.aborted) throw e
    await page.paste(dialog, text, { mimeType: 'text/html' })
  }
$v684$), updated_at = now()
 WHERE id = 2845;
UPDATE public.auto_blocks SET code = replace(code, $v684$return { posted: true, postClicks }
$v684$, $v684$return { posted: true }
$v684$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_blocks SET code = replace(code, $v684$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs, postClicks }
$v684$, $v684$      return { ok: true, posted: true, submitClosed: true, publishTimeoutMs }
$v684$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_blocks SET code = replace(code, $v684$const btn = await helpers.element('fb_post_button')
// Bảng "Cài đặt bài viết" sau nút Tiếp có lúc tải quá 12 giây (ảnh + DOM yêu cầu 47 ngày 28/11: bảng còn khung xám lúc hết giờ chờ nút Đăng).
await page.waitForSelector(btn, { timeout: nextClicked ? 45000 : 10000 })

// Trạng thái nút Đăng đang hiện và hộp chứa nó: đọc trước khi bấm và sau mỗi cú bấm.
async function postButtonState(selector) {
  return await page.evaluate(`
    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) continue;
      const box = el.closest('[role="dialog"]') || el.closest('form');
      return {
        visible: true,
        disabled: el.getAttribute('aria-disabled') === 'true' || !!(el.parentElement && el.parentElement.closest('[aria-disabled="true"]')),
        busy: !!(box && box.querySelector('[role="progressbar"], [aria-busy="true"]')),
        text: box ? String(box.innerText || '').replace(/\\s+/g, ' ').trim() : ''
      };
    }
    return { visible: false, disabled: false, busy: false, text: '' };
  `, selector)
}

// Chưa bấm khi nút Đăng còn bị khoá hoặc hộp đang tải ảnh / video lên; quá trần thì vẫn bấm như trước.
const postReadyLimitMs = publishHasVideo ? 120000 : Math.min(60000, 15000 + publishMedia.length * 3000)
let postState = await postButtonState(btn)
const postReadyStartedAt = Date.now()
while (postState.visible && (postState.disabled || postState.busy) && Date.now() - postReadyStartedAt < postReadyLimitMs) {
  await helpers.sleep(500, signal)
  postState = await postButtonState(btn)
}
if (postState.visible && (postState.disabled || postState.busy)) {
  helpers.log('Nút Đăng chưa bấm được sau ' + Math.round(postReadyLimitMs / 1000) + ' giây, vẫn bấm')
}

// Ảnh + DOM yêu cầu 46 (28/11, 4 lượt): 60 / 180 giây sau cú bấm, hộp Tạo bài viết còn nguyên nội dung và ảnh, nút Đăng bấm được, không có
// chữ nào của Facebook, không có "Đang đăng": Facebook không nhận cú bấm. Facebook nhận thì trong vài giây hộp phải đổi (đóng, khoá nút, hiện
// "Đang đăng", chữ trong hộp đổi). Không thấy gì đổi thì bấm lại, tối đa 3 lần bấm.
const postClickCheckMs = 8000
const postMaxClicks = 3
let postClicks = 0
while (true) {
  const textBeforeClick = postState.text
  await page.click(btn)
  postClicks++
  vars.facebookPostPublishStartedAt = Date.now()
  if (postClicks >= postMaxClicks) break
  let reacted = false
  const clickedAt = Date.now()
  while (Date.now() - clickedAt < postClickCheckMs) {
    await helpers.sleep(500, signal)
    postState = await postButtonState(btn)
    if (!postState.visible || postState.disabled || postState.busy || postState.text !== textBeforeClick) {
      reacted = true
      break
    }
  }
  if (reacted) break
  helpers.log('Facebook chưa nhận cú bấm Đăng, bấm lại lần ' + (postClicks + 1))
}
vars.facebookPostClickCount = postClicks
$v684$, $v684$const btn = await helpers.element('fb_post_button')
await page.waitForSelector(btn, { timeout: 10000 })
await page.click(btn)
vars.facebookPostPublishStartedAt = Date.now()
$v684$), updated_at = now()
 WHERE id = 2847;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '4389c339487296b488aa010edb3ddcef', updated_at = now()
 WHERE id IN (2, 3) AND block_id = 2847 AND reviewed_code_md5 = '0d5615795ce6239de2634c4c287971de';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2845 AND md5(code) = 'd6c5e9a59ac466b0ba8101bf3f74d4a2')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2847 AND md5(code) = '4389c339487296b488aa010edb3ddcef')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2847 AND reviewed_code_md5 IS DISTINCT FROM '4389c339487296b488aa010edb3ddcef') THEN
    RAISE EXCEPTION 'Gỡ V684: dữ liệu chưa về bản trước V684';
  END IF;
END $post$;

COMMIT;

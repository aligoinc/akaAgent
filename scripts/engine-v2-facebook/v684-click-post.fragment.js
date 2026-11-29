const btn = await helpers.element('fb_post_button')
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

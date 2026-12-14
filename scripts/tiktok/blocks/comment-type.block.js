// Gõ nội dung comment vào video đang mở (chưa bấm Đăng). Gõ bằng bàn phím của trình duyệt (page.insertText) sau khi focus ô nhập:
// document.execCommand / page.type làm sập khung comment của TikTok (đợt 0, 11/12/2026). input: text (một dòng), waitMs.
const text = String(input.text || '').replace(/\s+/g, ' ').trim();
if (!text) throw new Error('Thiếu nội dung comment');
const waitMs = Number(input.waitMs) || 20000;
const sel = await tiktokSelectors();
sel.tiktok_comment_panel_error = await helpers.element('tiktok_comment_panel_error');
// TikTok có lúc tự tải lại trang video ngay sau khi mở (đo 11/12/2026: "Execution context was destroyed" lúc đọc lại ô nhập): làm lại từ
// bước mở khung comment, tối đa một lần. Lần làm lại thấy ô đã có đúng nội dung (trang không tải lại chữ) thì không gõ thêm.
const navigationError = error => /Execution context was destroyed|Cannot find context|context.*destroyed|navigat/i.test(String((error && error.message) || error));
async function typeOnce(retry) {
  const opened = await evaluateReady(__PAGE_SCRIPT__, waitMs, sel);
  const alreadyTyped = retry && opened.state === 'ok' && opened.reason === 'not_empty' && opened.text === text.slice(0, 200);
  if (!alreadyTyped) {
    if (opened.state !== 'ok' || opened.ready !== true) return Object.assign({ ready: false }, opened);
    await page.insertText(text);
  }
  let read = {};
  for (let i = 0; i < 6; i++) {
    await helpers.sleep(400, signal);
    read = await page.evaluate(__PAGE_READ__, sel);
    if (read.found && read.text === text) break;
  }
  // Chữ không vào ô (ô vẫn trống, gặp 11/12/2026 khi trang vừa dựng lại khung comment): mở lại khung, gõ thêm một lần.
  if (!alreadyTyped && read.found && !read.text) {
    const again = await evaluateReady(__PAGE_SCRIPT__, waitMs, sel);
    if (again.state === 'ok' && again.ready === true) {
      await page.insertText(text);
      for (let i = 0; i < 6; i++) {
        await helpers.sleep(400, signal);
        read = await page.evaluate(__PAGE_READ__, sel);
        if (read.found && read.text === text) break;
      }
    }
  }
  if (!read.found) return { ready: false, reason: 'no_editor' };
  if (read.text !== text) return { ready: false, reason: 'typed_mismatch', typed: String(read.text || '').slice(0, 200) };
  if (!read.postEnabled) return { ready: false, reason: 'post_disabled' };
  return { ready: true, typed: read.text.length };
}
async function typeWithRetry() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await typeOnce(attempt > 0);
    } catch (error) {
      if (attempt >= 1 || !navigationError(error)) throw error;
      await helpers.sleep(1500, signal);
    }
  }
}
// Khung comment báo lỗi (comment-open trả panel_error tới hết hạn): mở lại video bằng link /video/<mã> (bài ảnh cũng vậy: trang /photo/
// không có dữ liệu nhúng) rồi làm lại một lần. Vẫn lỗi thì báo như không thấy ô bình luận (TT07), chưa gõ gì nên không gửi trùng.
const first = await typeWithRetry();
if (first.ready === true || first.reason !== 'panel_error') return first;
const path = await page.evaluate('return location.pathname;');
const match = String(path || '').match(/^\/@([^/]+)\/(?:video|photo)\/(\d+)/);
if (!match) return { ready: false, reason: 'no_editor', panelError: true, panelRetry: 'no_url' };
await page.open('https://www.tiktok.com/@' + match[1] + '/video/' + match[2], waitMs);
await helpers.sleep(1500, signal);
const second = await typeWithRetry();
if (second.ready === true) return Object.assign({}, second, { panelRetry: 'recovered' });
if (second.reason === 'panel_error') return { ready: false, reason: 'no_editor', panelError: true, panelRetry: 'failed' };
return Object.assign({}, second, { panelRetry: 'other' });

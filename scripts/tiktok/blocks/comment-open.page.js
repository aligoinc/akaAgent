// Mở khung comment của video đang xem và đặt con trỏ vào ô nhập (Draft.js). Khung comment ẩn sau nút comment cạnh video; trang có sẵn video
// kế tiếp bên dưới nên chọn nút đang nằm trong màn hình. Trả { pending } khi chưa thấy nút / ô nhập.
if (isChallenge()) return { state: 'challenge' };
const data = scope();
const self = loggedInUser(data);
if (self === '') return { state: 'login_required' };
const disabledText = () => {
  const text = norm((document.querySelector('[class*="CommentList"], [class*="comment-list"], main') || document.body).innerText).slice(0, 6000);
  return /Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting|Chỉ bạn bè mới có thể bình luận|Only friends can comment/i.test(text);
};
// Khung comment của TikTok báo "Đã xảy ra lỗi. Vui lòng thử lại sau" thay cho danh sách comment (gặp 14/12/2026 ở bài ảnh, 7 phút sau cùng
// bài comment được): báo riêng để block mở lại video, không bấm nút comment (bấm có thể đóng khung).
const panelError = () => findAll(SEL.tiktok_comment_panel_error).some(el => visible(el) && /Đã xảy ra lỗi|Something went wrong|Có lỗi xảy ra/i.test(norm(el.innerText)));
let editor = findAll(SEL.tiktok_comment_editor).find(visible);
if (!editor) {
  if (disabledText()) return { state: 'disabled' };
  if (panelError()) return { pending: true, reason: 'panel_error' };
  const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);
  if (!icon) return { pending: true, reason: 'no_button' };
  if (!window.__akaTtOpenedAt || Date.now() - window.__akaTtOpenedAt > 4000) {
    window.__akaTtOpenedAt = Date.now();
    const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);
    button.click();
  }
  return { pending: true, reason: 'no_editor' };
}
if (norm(editor.innerText)) return { state: 'ok', ready: false, reason: 'not_empty', text: norm(editor.innerText).slice(0, 200) };
const focused = () => document.activeElement === editor || editor.contains(document.activeElement);
editor.focus();
if (!focused()) { editor.click(); editor.focus(); }
// Khung comment vừa mở thì Draft.js còn dựng lại ô nhập vài trăm mili giây: chưa nhận con trỏ thì thử lại ở lượt sau.
if (!focused()) return { pending: true, reason: 'not_focused' };
return { state: 'ok', ready: true, self };

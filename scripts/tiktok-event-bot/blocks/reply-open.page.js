// Bot sự kiện TikTok: mở khung comment của video đang xem (không đặt con trỏ vào ô comment mới). Trả { pending } khi chưa thấy nút / danh sách.
if (isChallenge()) return { state: 'challenge' };
const data = scope();
const self = loggedInUser(data);
if (self === '') return { state: 'login_required' };
if (isErrorPage()) return { state: 'error_page' };
const level1 = findAll('[data-e2e="comment-level-1"]').filter(visible);
const store = window.__akaTeb || { lists: [] };
if (level1.length || store.lists.length) return { state: 'ok', self, items: level1.length, pages: store.lists.length };
const text = norm((document.querySelector('[class*="CommentList"], [class*="comment-list"], main') || document.body).innerText).slice(0, 6000);
if (/Bình luận (?:đã bị|bị) tắt|đã tắt bình luận|Comments are turned off|turned off commenting/i.test(text)) return { state: 'disabled' };
if (/Chưa có bình luận|Be the first to comment|Hãy là người đầu tiên/i.test(text)) return { state: 'ok', self, items: 0, pages: 0, empty: true };
const icon = findAll(SEL.tiktok_comment_icon).find(inViewport);
if (!icon) return { pending: true, reason: 'no_button' };
if (!window.__akaTebOpenedAt || Date.now() - window.__akaTebOpenedAt > 4000) {
  window.__akaTebOpenedAt = Date.now();
  const button = icon.tagName === 'BUTTON' ? icon : (icon.querySelector('button') || icon);
  button.click();
}
return { pending: true, reason: 'no_list' };

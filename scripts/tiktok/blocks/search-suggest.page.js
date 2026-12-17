// Ô tìm kiếm của TikTok (đo 17/12/2026 trên Chrome thật): nút data-e2e="nav-search" ở thanh bên mở khung tìm kiếm có ô nhập
// data-e2e="search-user-input" (bản hiện); gõ từ khoá thì khung data-e2e="sug-container" hiện 8 dòng gợi ý data-e2e="content-sug-item" và dòng
// data-e2e="sug-more" "Xem tất cả kết quả dành cho "<từ khoá>"" (dùng để biết gợi ý đúng từ khoá vừa gõ). Trang có bản ẩn của cả ô lẫn khung:
// chỉ đọc bản đang hiện. Chỉ đọc, không bấm gì.
if (isChallenge()) return { state: 'challenge' };
const data = scope();
const self = loggedInUser(data);
const nav = findAll(SEL.tiktok_search_nav).find(visible) || null;
const input = findAll(SEL.tiktok_search_input).find(visible) || null;
const box = findAll(SEL.tiktok_search_suggestion_box).find(visible) || null;
const items = box ? Array.from(box.querySelectorAll('[data-e2e="content-sug-item"]')).map(item => norm(item.innerText)).filter(Boolean) : [];
const more = box ? box.querySelector('[data-e2e="sug-more"]') : null;
if (!nav && !input) {
  if (isErrorPage()) return { state: 'error_page', self };
  return { pending: true, self };
}
return {
  state: 'ok', self,
  navReady: !!nav,
  inputVisible: !!input,
  inputFocused: !!input && document.activeElement === input,
  inputValue: input ? String(input.value || '') : '',
  suggestions: items.slice(0, 20),
  moreText: more ? norm(more.innerText) : ''
};

// Bot sự kiện TikTok: tìm comment cần trả lời trong các trang /api/comment/list/ đã ghi, đối chiếu với DOM theo thứ tự, bấm "Trả lời".
// __args[1]: mã comment; __args[2]: tên người dùng của tài khoản (bỏ @). Trả:
//   { state: 'clicked', index } | { state: 'more' } (chưa tải tới, cần cuộn) | { state: 'gone' } | { state: 'already_replied' }
//   | { state: 'mismatch', … } (DOM không khớp danh sách: không bấm gì).
const target = String(__args[1] || '');
const selfName = String(__args[2] || '').toLowerCase();
const store = window.__akaTeb || { lists: [] };
// Danh sách đã hiện mà chưa ghi được trang nào (trang tải trước lúc cài bộ ghi): không đoán, báo để mở lại trang.
if (!store.lists.length) return { state: 'no_data', dom: findAll('[data-e2e="comment-level-1"]').length };
const all = [];
let hasMore = false;
for (const page of store.lists) {
  const comments = page.json && Array.isArray(page.json.comments) ? page.json.comments : [];
  for (const c of comments) if (c && c.cid && !all.some(x => x.cid === String(c.cid))) all.push({ cid: String(c.cid), text: String(c.text || ''), raw: c });
  hasMore = !!(page.json && Number(page.json.has_more) === 1);
}
const index = all.findIndex(c => c.cid === target);
if (index < 0) return hasMore ? { state: 'more', loaded: all.length } : { state: 'gone', loaded: all.length };
const hit = all[index].raw;
const replies = Array.isArray(hit.reply_comment) ? hit.reply_comment : [];
if (selfName && replies.some(r => r && r.user && String(r.user.unique_id || '').toLowerCase() === selfName)) return { state: 'already_replied' };
const rows = findAll('[data-e2e="comment-level-1"]');
if (rows.length <= index) return { state: 'more', loaded: all.length, dom: rows.length };
const row = rows[index];
const want = norm(all[index].text);
const got = norm(row.innerText);
if (!want || got !== want) return { state: 'mismatch', index, want: want.slice(0, 80), got: got.slice(0, 80) };
// Khối của đúng comment này: lên từ dòng chữ tới khi có nút trả lời, khối không được chứa comment cấp 1 khác.
let box = row;
while (box && !box.querySelector('[data-e2e^="comment-reply"]')) box = box.parentElement;
if (!box || findAll('[data-e2e="comment-level-1"]', box).length !== 1) return { state: 'mismatch', index, reason: 'no_box' };
const button = box.querySelector('[data-e2e^="comment-reply"]');
box.scrollIntoView({ block: 'center' });
window.__akaTebBox = box;
window.__akaTebRow = row;
button.click();
return { state: 'clicked', index, replies: Number(hit.reply_comment_total) || 0 };

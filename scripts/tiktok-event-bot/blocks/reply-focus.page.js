// Bot sự kiện TikTok: đặt con trỏ vào ô trả lời vừa mở dưới đúng comment. Đo thật 14/12/2026: ô trả lời
// [data-e2e="comment-reply-input"] nằm trong khối DivCommentObjectWrapper của comment (khối chỉ chứa đúng một comment cấp 1), không nằm trong
// khối có nút Trả lời. Lên từ dòng chữ comment tới khối đầu tiên có ô nhập; khối đó phải chỉ có một comment cấp 1 (không lấy nhầm ô bình luận
// chung ở cuối khung).
const row = window.__akaTebRow;
if (!row || !document.contains(row)) return { state: 'lost' };
const editorIn = node => Array.from(node.querySelectorAll('[data-e2e="comment-reply-input"] [contenteditable="true"], [contenteditable="true"]')).find(visible);
let item = row;
while (item && item !== document.body && !editorIn(item)) item = item.parentElement;
if (!item || item === document.body) return { pending: true, reason: 'no_editor' };
if (findAll('[data-e2e="comment-level-1"]', item).length !== 1) return { pending: true, reason: 'no_editor_in_item' };
const editor = editorIn(item);
window.__akaTebItem = item;
window.__akaTebEditor = editor;
const focused = () => document.activeElement === editor || editor.contains(document.activeElement);
editor.focus();
if (!focused()) { editor.click(); editor.focus(); }
if (!focused()) return { pending: true, reason: 'not_focused' };
return { state: 'ok', text: norm(editor.innerText).slice(0, 200) };

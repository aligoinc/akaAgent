// Bot sự kiện TikTok: đọc lại chữ trong ô trả lời và nút gửi của ô đó (đo thật 14/12/2026: button[data-e2e="comment-reply-post"], khoá tới khi
// có chữ). Chỉ tìm trong khối của đúng comment (window.__akaTebItem).
const editor = window.__akaTebEditor;
const item = window.__akaTebItem;
if (!editor || !item || !document.contains(editor)) return { found: false };
const post = Array.from(item.querySelectorAll('[data-e2e="comment-reply-post"], [data-e2e="comment-post"]')).find(visible) || null;
window.__akaTebPost = post;
return { found: true, text: norm(editor.innerText), postEnabled: !!post && !post.disabled && post.getAttribute('aria-disabled') !== 'true' };

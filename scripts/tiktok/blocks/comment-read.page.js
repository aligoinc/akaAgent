// Đọc lại chữ trong ô nhập comment sau khi gõ (Draft.js giữ đúng chữ đã chèn).
const editor = findAll(SEL.tiktok_comment_editor).find(visible);
if (!editor) return { found: false };
const post = findAll(SEL.tiktok_comment_post).find(visible);
return { found: true, text: norm(editor.innerText), postEnabled: !!post && !post.disabled && post.getAttribute('aria-disabled') !== 'true' };

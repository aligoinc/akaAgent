// Bot sự kiện TikTok: mở chốt cho đúng một lệnh trả lời rồi bấm Đăng. Chốt chỉ cho đi lệnh publish có reply_id = mã comment của việc.
const post = window.__akaTebPost;
const store = window.__akaTeb;
if (!store || !post || !document.contains(post)) return { clicked: false, reason: 'no_post_button' };
if (post.disabled || post.getAttribute('aria-disabled') === 'true') return { clicked: false, reason: 'post_disabled' };
store.armed = true;
store.publish = [];
store.blocked = [];
post.click();
return { clicked: true };

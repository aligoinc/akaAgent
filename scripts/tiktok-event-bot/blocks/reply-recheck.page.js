// Bot sự kiện TikTok: đọc lại trạng thái câu trả lời của bot (TikTok trả "đang xét" status 7 lúc đăng). Đo thật 14/12/2026: trong
// /api/comment/list/, comment gốc có mảng reply_comment chứa câu trả lời mới kèm status cuối (1 công khai, 2 bị giữ) và update_reason.
// __args[1]: mã comment gốc; __args[2]: mã câu trả lời. Trả { state: 'found', status, reason } | { state: 'more' } (cần cuộn) | { state: 'none' }.
const parent = String(__args[1] || '');
const reply = String(__args[2] || '');
const store = window.__akaTeb || { lists: [], replies: [] };
if (!store.lists.length) return { pending: true, reason: 'no_list' };
let hasMore = false;
for (const page of store.lists.concat(store.replies || [])) {
  const comments = page.json && Array.isArray(page.json.comments) ? page.json.comments : [];
  for (const c of comments) {
    const pool = String(c.cid) === reply ? [c] : (String(c.cid) === parent && Array.isArray(c.reply_comment) ? c.reply_comment : []);
    const hit = pool.find(r => r && String(r.cid) === reply);
    if (hit) return { state: 'found', status: hit.status == null ? null : Number(hit.status), reason: String(hit.update_reason || '').slice(0, 60) };
  }
}
for (const page of store.lists) hasMore = !!(page.json && Number(page.json.has_more) === 1);
const parentSeen = store.lists.some(page => (page.json && Array.isArray(page.json.comments) ? page.json.comments : []).some(c => String(c.cid) === parent));
return parentSeen || !hasMore ? { state: 'none', parentSeen } : { state: 'more' };

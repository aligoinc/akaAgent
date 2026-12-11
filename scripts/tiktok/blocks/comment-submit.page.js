// Bấm Đăng comment và ghi phản hồi /api/comment/publish/ của chính trang (trang gọi bằng window.fetch lúc bấm, thử 11/12/2026; móc cả XHR
// phòng khi TikTok đổi). Chỉ ghi các trường cần, không giữ cả thân phản hồi.
if (isChallenge()) return { notClicked: true, state: 'challenge' };
const post = findAll(SEL.tiktok_comment_post).find(visible);
if (!post) return { notClicked: true, reason: 'no_post_button' };
if (post.disabled || post.getAttribute('aria-disabled') === 'true') return { notClicked: true, reason: 'post_disabled' };
const store = window.__akaTtPublish = { results: [], clickedAt: Date.now() };
const pick = (text, via, status) => {
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  const comment = json && json.comment || {};
  store.results.push({ via, http: status, parsed: !!json, statusCode: json ? Number(json.status_code) : null,
    statusMsg: json ? String(json.status_msg || '').slice(0, 300) : String(text || '').slice(0, 300),
    cid: comment.cid ? String(comment.cid) : '', commentStatus: comment.status == null ? null : Number(comment.status) });
};
if (!window.__akaTtHooked) {
  window.__akaTtHooked = true;
  const isPublish = url => /\/api\/comment\/publish\//.test(String(url || ''));
  const nativeFetch = window.fetch;
  window.fetch = async function (resource, init) {
    const url = typeof resource === 'string' ? resource : (resource && resource.url) || '';
    const res = await nativeFetch.apply(this, arguments);
    if (isPublish(url) && window.__akaTtPublish) {
      res.clone().text().then(t => pick(t, 'fetch', res.status)).catch(e => window.__akaTtPublish.results.push({ via: 'fetch', error: String(e) }));
    }
    return res;
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__akaTtUrl = String(url || ''); return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    if (isPublish(this.__akaTtUrl)) this.addEventListener('loadend', () => { if (window.__akaTtPublish) pick(String(this.responseText || ''), 'xhr', this.status); });
    return send.apply(this, arguments);
  };
}
post.click();
return { clicked: true };

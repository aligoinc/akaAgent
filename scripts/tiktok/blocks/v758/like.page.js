// Thả tim video đang xem: nút like-icon đang nằm trong màn hình (trang có sẵn video kế tiếp bên dưới). Đã thả tim (aria-pressed="true") thì
// không bấm. Ghi phản hồi /api/commit/item/digg/ của chính trang (đo 11/12/2026: POST ?aweme_id=<video>&type=1, trả status_code 0); móc cả
// fetch lẫn XHR, ghi vào window.__akaTtDigg lúc phản hồi về (không giữ cả thân phản hồi).
if (isChallenge()) return { state: 'challenge' };
const icon = findAll(SEL.tiktok_like_icon).find(inViewport);
if (!icon) return { pending: true, reason: 'no_like_button' };
if (icon.getAttribute('aria-pressed') === 'true') return { state: 'ok', already: true };
window.__akaTtDigg = { results: [], clickedAt: Date.now() };
if (!window.__akaTtDiggHooked) {
  window.__akaTtDiggHooked = true;
  const isDigg = url => /\/api\/commit\/item\/digg\//.test(String(url || ''));
  const pick = (text, via, status) => {
    const store = window.__akaTtDigg;
    if (!store) return;
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    store.results.push({ via, http: status, parsed: !!json, statusCode: json ? Number(json.status_code) : null,
      statusMsg: json ? String(json.status_msg || '').slice(0, 300) : String(text || '').slice(0, 300) });
  };
  const nativeFetch = window.fetch;
  window.fetch = async function (resource, init) {
    const url = typeof resource === 'string' ? resource : (resource && resource.url) || '';
    const res = await nativeFetch.apply(this, arguments);
    if (isDigg(url)) res.clone().text().then(t => pick(t, 'fetch', res.status)).catch(() => undefined);
    return res;
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__akaTtDiggUrl = String(url || ''); return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    if (isDigg(this.__akaTtDiggUrl)) this.addEventListener('loadend', () => pick(String(this.responseText || ''), 'xhr', this.status));
    return send.apply(this, arguments);
  };
}
(icon.closest('button') || icon).click();
return { state: 'ok', clicked: true };

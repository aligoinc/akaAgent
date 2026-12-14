// Bot sự kiện TikTok: cài bộ ghi trong trang video (chạy một lần mỗi lần mở trang, trước khi mở khung comment).
// - Ghi các trang /api/comment/list/ (thứ tự comment cấp 1 đúng như trang hiện) và /api/comment/list/reply/.
// - Chốt an toàn: lệnh /api/comment/publish/ nào không mang reply_id = __args[1] (mã comment của việc) bị chặn ngay trong trang, không tới TikTok.
// __args[1]: mã comment cần trả lời.
const target = String((__args && __args[1]) || '');
if (!window.__akaTeb || window.__akaTeb.target !== target) {
  window.__akaTeb = { target, lists: [], replies: [], publish: [], blocked: [], armed: false };
}
const store = window.__akaTeb;
if (!window.__akaTebHooked) {
  window.__akaTebHooked = true;
  const kind = url => /\/api\/comment\/publish\//.test(url) ? 'publish' : /\/api\/comment\/list\/reply\//.test(url) ? 'reply'
    : /\/api\/comment\/list\//.test(url) ? 'list' : '';
  const replyIdOf = (url, body) => {
    let id = '';
    try { id = new URL(url, location.href).searchParams.get('reply_id') || ''; } catch (e) { id = ''; }
    if (!id && typeof body === 'string') { const m = body.match(/(?:^|&)reply_id=(\d+)/); if (m) id = m[1]; }
    return id;
  };
  const allowPublish = (url, body) => {
    const s = window.__akaTeb;
    const rid = replyIdOf(url, body);
    const ok = !!s && s.armed === true && !!s.target && rid === s.target;
    if (!ok && s) {
      // Ghi tên tham số (không ghi giá trị: link có msToken / chữ ký) để biết TikTok đặt mã comment ở đâu nếu bị chặn nhầm.
      let keys = [];
      try { keys = Array.from(new URL(url, location.href).searchParams.keys()).slice(0, 60); } catch (e) { keys = []; }
      const bodyKeys = typeof body === 'string' ? (body.match(/(?:^|&)([a-z_]+)=/g) || []).map(k => k.replace(/[&=]/g, '')).slice(0, 30) : [];
      s.blocked.push({ at: Date.now(), replyId: rid, armed: s.armed === true, keys, bodyKeys });
    }
    return ok;
  };
  const record = (k, text, status) => {
    const s = window.__akaTeb;
    if (!s) return;
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    if (k === 'list') s.lists.push({ http: status, json });
    else if (k === 'reply') s.replies.push({ http: status, json });
    else if (k === 'publish') {
      const c = json && json.comment || {};
      s.publish.push({ http: status, parsed: !!json, statusCode: json ? Number(json.status_code) : null,
        statusMsg: json ? String(json.status_msg || '').slice(0, 300) : String(text || '').slice(0, 300),
        cid: c.cid ? String(c.cid) : '', commentStatus: c.status == null ? null : Number(c.status), replyId: c.reply_id ? String(c.reply_id) : '' });
    }
  };
  const nativeFetch = window.fetch;
  window.fetch = async function (resource, init) {
    const url = typeof resource === 'string' ? resource : (resource && resource.url) || '';
    const k = kind(url);
    if (k === 'publish' && !allowPublish(url, init && typeof init.body === 'string' ? init.body : '')) {
      throw new TypeError('Failed to fetch');
    }
    const res = await nativeFetch.apply(this, arguments);
    if (k) res.clone().text().then(t => record(k, t, res.status)).catch(() => undefined);
    return res;
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__akaTebUrl = String(url || ''); return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    const k = kind(this.__akaTebUrl);
    if (k === 'publish' && !allowPublish(this.__akaTebUrl, typeof body === 'string' ? body : '')) {
      const xhr = this;
      setTimeout(() => { try { xhr.dispatchEvent(new Event('error')); xhr.dispatchEvent(new Event('loadend')); } catch (e) { /* bỏ */ } }, 0);
      return undefined;
    }
    if (k) this.addEventListener('loadend', () => record(k, String(this.responseText || ''), this.status));
    return send.apply(this, arguments);
  };
}
return { installed: true };

/**
 * Script đọc trạng thái duyệt của một tin trong trang của tài khoản Website (đợt 3). Chạy trong trang đã mở của trang BĐS (cookie / token đăng
 * nhập của tài khoản), gọi đúng lệnh mà trang Quản lý tin dùng, chỉ đọc. Cách đọc thử trên tin thật 09/12/2026:
 * - Batdongsan: POST api.batdongsan.com.vn/bff-seller/listing-search (cookie), tìm theo mã tin; StatusInfo.Status = mã tab của trang
 *   (7 Đang hiển thị, 10 Sắp hết hạn, 6 Chờ hiển thị, 2 Chờ duyệt, 12 Chờ thanh toán, 5 Không duyệt, 9 Đã hạ, 8 Hết hạn), Note.
 * - Nhà Tốt: GET gateway.chotot.com/v1/private/theia (Bearer = cookie privateToken), header ad-type = nhóm tin (pending_review, accepted,
 *   refused, hidden, unpaid…, như các tab của chotot.com/my-ads); tìm theo ad_id; tin đang hiển thị mở bằng https://www.nhatot.com/<list_id>.htm.
 * - Mua Bán: GET /listing/v1/classifieds/my-classifieds?keyword=<mã> (Bearer = localStorage token); status_id 555 Đang hiển thị, 556 Chưa hiển
 *   thị, 557 Tin lỗi; is_rejected / is_hidden / is_expired, first_error_message.
 * - Cafeland: GET /tai-khoan/tin-dang.html?search=<mã>, hàng <tr> có listing_id=<mã>, td.listing-status-column.
 * - Guland: /tin-da-dang-<mã tài khoản>?status=<mã nhóm> (0 Chờ duyệt, 1 Cần bán, 1002 Bị loại bỏ, 3 Quá hạn, 2 Ngưng bán, 5 Đã bán, -1 Lưu riêng
 *   tư), thẻ .c-sdb-card__wrap "Mã tin: N"; mã tài khoản lấy từ link "Tin đã đăng" của trang.
 * - Alonhadat: POST /publish/handler/Handler.ashx?command=1&status=<nhóm> với ô tìm id=<mã> (như nút "Tìm" của Quản lý cá nhân; 1 Tin đã duyệt,
 *   0 Chờ duyệt, 2 Không được duyệt, 4 Tạm dừng đăng, 5 Hết hạn), hàng có input#id = mã tin, .title a = link tin; đăng nhập kiểm bằng lệnh 10.
 * Trả ListingReviewRead (src/shared/listingPostReview.ts). Chuỗi JS thuần (không backtick, không ${), chạy bằng mainFrame.executeJavaScript.
 */
export function listingReviewScript(site: string, listingId: string): string {
  return `(${LISTING_REVIEW_FN})(${JSON.stringify(site)}, ${JSON.stringify(String(listingId))})`
}

const LISTING_REVIEW_FN = String.raw`async (site, id) => {
  const norm = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const fold = v => norm(v).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const cfFrame = Array.from(document.querySelectorAll('iframe[src]')).some(f => { try { return new URL(f.src, location.href).hostname === 'challenges.cloudflare.com' } catch (e) { return false } });
  if (/Just a moment|Chờ một chút|Attention Required|Một chút thôi/i.test(document.title || '') || cfFrame
    || document.querySelector('#challenge-form, [name="cf-turnstile-response"]')) return { pending: true, challenge: true };
  // Cửa sổ chưa vào trang (about:blank lúc đang mở trang): chưa đọc gì, kẻo cookie / token trống bị hiểu là chưa đăng nhập.
  if (!/^https?:$/.test(location.protocol) || document.readyState === 'loading' || !document.body) return { pending: true };
  const loginPage = () => !!document.querySelector('input[type="password"]') || /dang-nhap|login|signin/i.test(location.pathname);
  const abs = (u, base) => { try { return u ? new URL(u, base || location.href).href : '' } catch (e) { return '' } };
  const page = async url => {
    const r = await fetch(url, { credentials: 'include' });
    const text = await r.text();
    return { status: r.status, url: r.url, doc: new DOMParser().parseFromString(text, 'text/html') };
  };

  if (site === 'batdongsan') {
    const d = x => x.toISOString().slice(0, 10);
    const body = { pageIndex: 1, pageSize: 24, textSearch: id, fromDate: d(new Date(Date.now() - 400 * 86400000)), toDate: d(new Date(Date.now() + 86400000)),
      status: 0, productType: 0, vipTypes: '7', cateIds: '', cityCodes: '', listDistrictIds: [], isAddOn: false, sortDirection: 1, groupBy: 0, ListProjectIds: [],
      SortBy: null, isListingV2: true };
    const r = await fetch('https://api.batdongsan.com.vn/bff-seller/listing-search', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401 || r.status === 403 || (!r.ok && loginPage())) return { loginRequired: true };
    if (!r.ok) return { error: 'Batdongsan trả lỗi HTTP ' + r.status };
    const j = await r.json().catch(() => null);
    if (!j) return { error: 'Batdongsan trả dữ liệu không đọc được' };
    const x = (Array.isArray(j.Result) ? j.Result : []).find(i => i && String(i.ProductId) === id);
    if (!x) return { found: false, status: 'missing' };
    const code = Number(x.StatusInfo && x.StatusInfo.Status);
    const map = { 7: 'shown', 10: 'shown', 6: 'approved', 2: 'pending', 12: 'unpaid', 5: 'rejected', 9: 'hidden', 8: 'expired' };
    return { found: true, status: map[code] || 'pending', siteStatus: norm(x.StatusInfo && x.StatusInfo.StatusText).slice(0, 120),
      reason: norm(x.Note).slice(0, 300), link: x.Url ? abs(x.Url, 'https://batdongsan.com.vn/') : '' };
  }

  if (site === 'nhatot') {
    const m = document.cookie.match(/(?:^|; )privateToken=([^;]+)/);
    if (!m) return { loginRequired: true };
    const token = decodeURIComponent(m[1]);
    const groups = [['pending_review', 'pending', 'Chờ duyệt'], ['accepted', 'shown', 'Đang hiển thị'], ['refused', 'rejected', 'Bị từ chối'], ['hidden', 'hidden', 'Đã ẩn'],
      ['unpaid', 'unpaid', 'Cần thanh toán'], ['unverified', 'pending', 'Chưa xác thực'], ['other', 'pending', 'Khác'], ['deleted', 'deleted', 'Đã xoá'], ['draft', 'pending', 'Tin nháp']];
    let counting = null;
    for (const [group, status, label] of groups) {
      if (counting && typeof counting[group] === 'number' && counting[group] <= 0) continue;
      const r = await fetch('https://gateway.chotot.com/v1/private/theia?limit=50&is_location_name=true&include_shop_ads=true', { headers: { Authorization: 'Bearer ' + token, 'ad-type': group } });
      if (r.status === 401 || r.status === 403) return { loginRequired: true };
      if (!r.ok) return { error: 'Nhà Tốt trả lỗi HTTP ' + r.status };
      const j = await r.json().catch(() => null);
      if (!j) return { error: 'Nhà Tốt trả dữ liệu không đọc được' };
      counting = counting || (j.counting && typeof j.counting === 'object' ? j.counting : null);
      const hit = (Array.isArray(j[group]) ? j[group] : []).find(a => a && a.info && (String(a.info.ad_id) === id || String(a.info.list_id) === id));
      if (!hit) continue;
      const info = hit.info;
      const shown = status === 'shown' && (!info.status || info.status === 'active');
      const reasons = [].concat(info.messages_general || []).map(x => typeof x === 'string' ? x : x && (x.message || x.text || x.content)).filter(Boolean);
      return { found: true, status: status === 'shown' && !shown ? 'approved' : status, siteStatus: label,
        reason: status === 'rejected' ? norm(reasons.join('; ')).slice(0, 300) : '', link: info.list_id ? 'https://www.nhatot.com/' + info.list_id + '.htm' : '' };
    }
    return { found: false, status: 'missing' };
  }

  if (site === 'muaban') {
    let token = '';
    try { token = localStorage.getItem('token') || ''; } catch (e) { token = ''; }
    try { const p = JSON.parse(token); if (typeof p === 'string') token = p; } catch (e) { /* chuỗi thường */ }
    if (!token) return { loginRequired: true };
    const r = await fetch('/listing/v1/classifieds/my-classifieds?limit=20&keyword=' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401 || r.status === 403) return { loginRequired: true };
    if (!r.ok) return { error: 'Mua Bán trả lỗi HTTP ' + r.status };
    const j = await r.json().catch(() => null);
    const list = Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : j && Array.isArray(j.items) ? j.items
      : Object.values(j || {}).filter(x => x && typeof x === 'object' && 'id' in x);
    const c = list.find(x => x && String(x.id) === id);
    if (!c) return { found: false, status: 'missing' };
    const code = Number(c.status_id);
    const status = c.is_rejected || code === 557 ? 'rejected' : c.is_hidden ? 'hidden' : c.is_expired ? 'expired' : code === 555 ? 'shown' : 'pending';
    return { found: true, status, siteStatus: norm(c.status_name).slice(0, 120), reason: status === 'rejected' ? norm(c.first_error_message).slice(0, 300) : '',
      link: c.url ? abs(c.url, 'https://muaban.net/').split('?')[0] : '' };
  }

  if (site === 'cafeland') {
    if (loginPage()) return { loginRequired: true };
    const res = await page('/tai-khoan/tin-dang.html?search=' + encodeURIComponent(id));
    if (res.status === 401 || res.status === 403 || /dang-nhap|login/i.test(new URL(res.url).pathname) || res.doc.querySelector('input[type="password"]')) return { loginRequired: true };
    if (res.status >= 400) return { error: 'Cafeland trả lỗi HTTP ' + res.status };
    const row = Array.from(res.doc.querySelectorAll('tr')).find(tr => Array.from(tr.querySelectorAll('a[href*="listing_id="]'))
      .some(a => (a.getAttribute('href').match(/listing_id=(\d+)/) || [])[1] === id));
    if (!row) return { found: false, status: 'missing' };
    const cell = row.querySelector('td.listing-status-column');
    const text = norm(cell ? cell.textContent : '');
    const f = fold(text);
    const status = /dang hien thi/.test(f) ? 'shown' : /cho duyet/.test(f) ? 'pending' : /dang an/.test(f) ? 'hidden' : /het han/.test(f) ? 'expired'
      : /chua tra phi/.test(f) ? 'unpaid' : /tu choi|khong duyet|vi pham|bi khoa/.test(f) ? 'rejected' : /da xoa/.test(f) ? 'deleted' : 'pending';
    const view = Array.from(row.querySelectorAll('a[href*="nhadat.cafeland.vn"]')).find(a => new RegExp('-' + id + '\\.html').test(a.getAttribute('href')));
    return { found: true, status, siteStatus: text.slice(0, 120), link: view ? abs(view.getAttribute('href')) : '' };
  }

  if (site === 'guland') {
    const user = (document.documentElement.innerHTML.match(/\/tin-da-dang-(\d+)/) || [])[1];
    if (!user) return loginPage() || !document.querySelector('a[href*="dang-xuat"], a[href*="logout"]') ? { loginRequired: true } : { error: 'Không thấy link Tin đã đăng của Guland' };
    const groups = [['0', 'pending', 'Chờ duyệt'], ['1', 'shown', 'Cần bán'], ['1002', 'rejected', 'Bị loại bỏ'], ['3', 'expired', 'Quá hạn'], ['2', 'hidden', 'Ngưng bán'],
      ['5', 'hidden', 'Đã bán'], ['-1', 'hidden', 'Lưu riêng tư']];
    for (const [code, status, label] of groups) {
      const res = await page('/tin-da-dang-' + user + '?status=' + code);
      if (res.status >= 400) return { error: 'Guland trả lỗi HTTP ' + res.status };
      const card = Array.from(res.doc.querySelectorAll('.c-sdb-card__wrap')).find(x => (norm(x.textContent).match(/Mã tin:?\s*(\d+)/) || [])[1] === id);
      if (!card) continue;
      const post = card.querySelector('a[href*="/post/"]');
      return { found: true, status, siteStatus: label, link: post ? abs(post.getAttribute('href'), 'https://guland.vn/') : '' };
    }
    return { found: false, status: 'missing' };
  }

  if (site === 'alonhadat') {
    if (/forbidden|dang-nhap|login/i.test(location.pathname)) return { loginRequired: true };
    const post = (url, body) => fetch(url, { method: 'POST', credentials: 'include', headers: body ? { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' } : {}, body });
    const login = await post('/handler/Handler.ashx?command=10');
    if (!login.ok) return { error: 'Alonhadat trả lỗi HTTP ' + login.status };
    if ((await login.text()).trim() !== '1') return { loginRequired: true };
    const groups = [['0', 'pending', 'Chờ duyệt'], ['1', 'shown', 'Tin đã duyệt'], ['2', 'rejected', 'Không được duyệt'], ['4', 'hidden', 'Tạm dừng đăng'],
      ['5', 'expired', 'Hết hạn']];
    for (const [code, status, label] of groups) {
      const r = await post('/publish/handler/Handler.ashx?command=1&status=' + code,
        new URLSearchParams({ id, demand: '0', propertytype: '0', ward: '0', createdate: '', page: '1', rowshow: '20' }).toString());
      if (!r.ok) return { error: 'Alonhadat trả lỗi HTTP ' + r.status };
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const row = Array.from(doc.querySelectorAll('.list-property tr')).find(tr => { const x = tr.querySelector('input#id'); return x && String(x.value).trim() === id; });
      if (!row) continue;
      const a = row.querySelector('.title a');
      const note = row.querySelector('.reason, .note, .lydo, .ly-do');
      const why = norm(note ? note.textContent : (norm(row.textContent).match(/Lý do:?\s*([^|]+)/i) || [])[1]);
      return { found: true, status, siteStatus: label, reason: status === 'rejected' ? why.slice(0, 300) : '', link: a ? abs(a.getAttribute('href'), 'https://alonhadat.com.vn/') : '' };
    }
    return { found: false, status: 'missing' };
  }

  return { error: 'Chưa đọc được trạng thái tin của trang này' };
}`

/**
 * Script kiểm tài khoản Website còn đăng nhập trang không (vòng kiểm đăng nhập, websiteLoginWatcher.ts). Chạy trong trang quản lý tin
 * (LISTING_REVIEW_PAGE_URLS) bằng hồ sơ trình duyệt của tài khoản, cùng cách nhận biết đăng nhập với script đọc trạng thái ở trên, chỉ một lệnh đọc
 * (không đọc danh sách tin). Trả { loggedIn: true } | { loginRequired: true } | { pending, challenge? } | { error }.
 */
export function listingLoginScript(site: string): string {
  return `(${LISTING_LOGIN_FN})(${JSON.stringify(site)})`
}

const LISTING_LOGIN_FN = String.raw`async site => {
  const cfFrame = Array.from(document.querySelectorAll('iframe[src]')).some(f => { try { return new URL(f.src, location.href).hostname === 'challenges.cloudflare.com' } catch (e) { return false } });
  if (/Just a moment|Chờ một chút|Attention Required|Một chút thôi/i.test(document.title || '') || cfFrame
    || document.querySelector('#challenge-form, [name="cf-turnstile-response"]')) return { pending: true, challenge: true };
  if (!/^https?:$/.test(location.protocol) || document.readyState === 'loading' || !document.body) return { pending: true };
  const loginPage = () => !!document.querySelector('input[type="password"]') || /dang-nhap|login|signin/i.test(location.pathname);

  if (site === 'batdongsan') {
    const d = x => x.toISOString().slice(0, 10);
    const body = { pageIndex: 1, pageSize: 1, textSearch: '', fromDate: d(new Date(Date.now() - 30 * 86400000)), toDate: d(new Date(Date.now() + 86400000)),
      status: 0, productType: 0, vipTypes: '7', cateIds: '', cityCodes: '', listDistrictIds: [], isAddOn: false, sortDirection: 1, groupBy: 0, ListProjectIds: [],
      SortBy: null, isListingV2: true };
    const r = await fetch('https://api.batdongsan.com.vn/bff-seller/listing-search', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401 || r.status === 403 || (!r.ok && loginPage())) return { loginRequired: true };
    return r.ok ? { loggedIn: true } : { error: 'Batdongsan trả lỗi HTTP ' + r.status };
  }
  if (site === 'nhatot') {
    const m = document.cookie.match(/(?:^|; )privateToken=([^;]+)/);
    if (!m) return { loginRequired: true };
    const r = await fetch('https://gateway.chotot.com/v1/private/theia?limit=1', { headers: { Authorization: 'Bearer ' + decodeURIComponent(m[1]), 'ad-type': 'accepted' } });
    if (r.status === 401 || r.status === 403) return { loginRequired: true };
    return r.ok ? { loggedIn: true } : { error: 'Nhà Tốt trả lỗi HTTP ' + r.status };
  }
  if (site === 'muaban') {
    let token = '';
    try { token = localStorage.getItem('token') || ''; } catch (e) { token = ''; }
    try { const p = JSON.parse(token); if (typeof p === 'string') token = p; } catch (e) { /* chuỗi thường */ }
    if (!token) return { loginRequired: true };
    const r = await fetch('/listing/v1/classifieds/my-classifieds?limit=1', { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401 || r.status === 403) return { loginRequired: true };
    return r.ok ? { loggedIn: true } : { error: 'Mua Bán trả lỗi HTTP ' + r.status };
  }
  if (site === 'cafeland') {
    if (loginPage()) return { loginRequired: true };
    return /\/tai-khoan\//.test(location.pathname) ? { loggedIn: true } : { error: 'Cafeland không mở được trang tài khoản' };
  }
  if (site === 'guland') {
    if (/\/tin-da-dang-\d+/.test(document.documentElement.innerHTML)) return { loggedIn: true };
    return loginPage() || !document.querySelector('a[href*="dang-xuat"], a[href*="logout"]') ? { loginRequired: true } : { error: 'Không thấy link Tin đã đăng của Guland' };
  }
  if (site === 'alonhadat') {
    if (/forbidden|dang-nhap|login/i.test(location.pathname)) return { loginRequired: true };
    const r = await fetch('/handler/Handler.ashx?command=10', { method: 'POST', credentials: 'include' });
    if (!r.ok) return { error: 'Alonhadat trả lỗi HTTP ' + r.status };
    return (await r.text()).trim() === '1' ? { loggedIn: true } : { loginRequired: true };
  }
  return { error: 'Chưa kiểm được đăng nhập của trang này' };
}`


/**
 * Script chạy trong trang nguồn của Copy từ nguồn (Đăng tin BĐS đợt 4): đọc danh sách link tin của 6 trang kèm chữ ngày đăng ghi trên thẻ tin.
 * Cấu trúc trang đọc 09/12/2026:
 * - Mua Bán: danh sách tin trong dữ liệu Next.js (url, publish_at = lần làm mới gần nhất); trang cá nhân muaban.net/trang-ca-nhan/<mã> chỉ đưa sẵn
 *   chuyên mục đầu, tin BĐS hỏi API của trang (listing/v1/classifieds/agent-listing, category_id 33).
 * - Nhà Tốt: trang cá nhân chotot.com/user/<mã> không có link tin; mã số tài khoản nằm trong dữ liệu Next.js, danh sách tin hỏi API công khai
 *   gateway.chotot.com (orig_list_time = lúc đăng gốc); trang tìm kiếm của nhatot.com có link tin.
 * - Batdongsan, Alonhadat, Cafeland, Guland: link tin trong trang, chữ ngày ở thẻ tin ("Đăng hôm nay", "Hôm nay", "7 giờ trước"; Cafeland không ghi).
 * Trả { pending, challenge? } khi trang chưa sẵn sàng, hoặc { ok, entries: [{ url, posted }] }. Không bấm gì trên trang.
 */
import { LISTING_SOURCE_ITEM_PATTERNS } from '../../shared/listingSource'

const PATTERNS_JSON = JSON.stringify(LISTING_SOURCE_ITEM_PATTERNS)

export const LISTING_SOURCE_PAGE_SCRIPT = String.raw`(() => {
  const patterns = ` + PATTERNS_JSON + String.raw`;
  const title = document.title || '';
  const cfFrame = Array.from(document.querySelectorAll('iframe[src]')).some(f => { try { return new URL(f.src, location.href).hostname === 'challenges.cloudflare.com' } catch (e) { return false } });
  if (/Just a moment|Chờ một chút|Attention Required|Một chút thôi/i.test(title) || cfFrame
    || document.querySelector('#challenge-form, [name="cf-turnstile-response"]')) return { pending: true, challenge: true };
  if (document.readyState === 'loading' || !document.body) return { pending: true };
  const host = location.hostname.toLowerCase();
  const site = Object.keys(patterns).find(k => new RegExp(patterns[k].host).test(host)) || null;
  if (!site) return { ok: true, site: null, entries: [] };
  const pathRe = new RegExp(patterns[site].path);
  const abs = u => { try { return new URL(u, location.href) } catch (e) { return null } };
  const itemUrl = u => { const p = abs(u); if (!p || !new RegExp(patterns[site].host).test(p.hostname.toLowerCase()) || !pathRe.test(p.pathname)) return null; return p.origin + p.pathname };
  const one = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const next = () => { const s = document.getElementById('__NEXT_DATA__'); try { return s ? JSON.parse(s.textContent) : null } catch (e) { return null } };
  const findArray = (o, test, depth) => {
    if (!o || typeof o !== 'object' || depth > 10) return null;
    if (Array.isArray(o) && o.length && o[0] && typeof o[0] === 'object' && test(o[0])) return o;
    for (const k of Object.keys(o)) { const r = findArray(o[k], test, depth + 1); if (r) return r }
    return null;
  };
  const out = [];
  const seen = new Set();
  const push = (url, posted) => { const u = itemUrl(url); if (!u || seen.has(u)) return; seen.add(u); out.push({ url: u, posted: posted == null ? null : posted }) };

  if (site === 'muaban') {
    // Trang cá nhân chỉ đưa sẵn tin của chuyên mục đầu (có khi không phải BĐS); tin BĐS hỏi API của trang như khi bấm thẻ "Bất động sản"
    // (category_id 33, 20 tin mỗi lượt; đọc 09/12/2026), tối đa 3 lượt.
    const uid = (location.pathname.match(/^\/trang-ca-nhan\/(\d+)/) || [])[1];
    if (uid) {
      const page = offset => fetch('/listing/v1/classifieds/agent-listing?user_id=' + uid + '&category_id=33&offset=' + offset, { credentials: 'same-origin' })
        .then(r => r.ok ? r.json() : null).catch(() => null);
      const take = j => { for (const it of ((j && j.items) || [])) if (it && typeof it.url === 'string') push(it.url, it.created_at || it.publish_at || null) };
      return page(0).then(first => {
        if (!first) return { ok: false, site, entries: [] };
        take(first);
        const total = Number(first.total) || 0;
        const more = [20, 40].filter(o => o < total);
        return Promise.all(more.map(page)).then(rest => { rest.forEach(take); return { ok: true, site, entries: out } });
      });
    }
    const items = findArray(next(), x => typeof x.url === 'string' && /-id\d+/.test(x.url), 0) || [];
    for (const item of items) push(item.url, item.created_at || item.publish_at || null);
  }
  if (site === 'nhatot' && /^\/user\//.test(location.pathname)) {
    const raw = (document.getElementById('__NEXT_DATA__') || {}).textContent || '';
    const id = (raw.match(/"account_id":(\d+)/) || [])[1];
    if (!id) return document.readyState === 'complete' ? { ok: true, site, entries: [] } : { pending: true };
    return fetch('https://gateway.chotot.com/v1/public/ad-listing?account_id=' + id + '&limit=50&st=s,k&cg=1000', { credentials: 'omit' })
      .then(r => r.ok ? r.json() : { ads: [] })
      .then(j => { for (const ad of (j.ads || [])) if (ad && ad.list_id) push('https://www.nhatot.com/' + ad.list_id + '.htm', ad.orig_list_time || ad.list_time || null); return { ok: true, site, entries: out } })
      .catch(() => ({ ok: false, site, entries: [] }));
  }
  if (!out.length) {
    // Thẻ tin: khối cha lớn nhất chỉ chứa link của đúng một tin.
    const anchors = Array.from(document.querySelectorAll('a[href]')).filter(a => itemUrl(a.getAttribute('href')));
    for (const a of anchors) {
      const url = itemUrl(a.getAttribute('href'));
      if (seen.has(url)) continue;
      let card = a;
      for (let i = 0; i < 10 && card.parentElement && card.parentElement !== document.body; i++) {
        const parent = card.parentElement;
        const urls = new Set(Array.from(parent.querySelectorAll('a[href]')).map(x => itemUrl(x.getAttribute('href'))).filter(Boolean));
        if (urls.size > 1) break;
        card = parent;
      }
      const text = one(card.innerText || card.textContent).slice(0, 600);
      const m = text.match(/(hôm nay|hôm qua|vừa xong|\d+\s*(?:giây|phút|giờ|tiếng|ngày|tuần|tháng|năm)\s*trước|\d{1,2}[\/-]\d{1,2}[\/-]\d{4})/i);
      push(url, m ? m[1] : null);
    }
  }
  if (!out.length && document.readyState !== 'complete') return { pending: true };
  return { ok: true, site, entries: out.slice(0, 120) };
})()`

// Sau khi bấm gửi: đọc câu trả lời create-3 (thành công thì trang hiện thông báo rồi chuyển sang trang tin đã đăng sau 2 giây).
// Không __args. Trả { posted, link, listingId } | { notClicked, errors } (chưa gửi) | { siteError } | { pending, submitted }.
if (isChallenge()) return { pending: true, challenge: true };
const strip = value => norm(String(value == null ? '' : value).replace(/<[^>]*>/g, ' '));
let create = window.__akaGlCreate || null;
if (!create) { try { create = JSON.parse(sessionStorage.getItem('akaGlCreate') || 'null'); } catch (error) { create = null; } }
if (create) {
  const json = create.json || {};
  if (String(json.status) === '1') {
    const raw = String(json.redirect_url || '');
    let link = raw ? new URL(raw, location.origin).href : '';
    // Mã tin chỉ lấy từ tham số hoặc đường dẫn /post/…-<mã>: /tin-da-dang-<số> là trang của tài khoản (đăng thật 08/12/2026: trang trả
    // "/tin-da-dang-<mã tài khoản>?status=0", không có mã tin).
    let id = (raw.match(/[?&](?:id|post_id)=(\d{4,})/) || raw.match(/\/post\/[^?#]*-(\d{5,})(?:$|[/?#])/) || [])[1] || '';
    if (!id && /\/tin-da-dang-\d+/.test(raw)) {
      // Trang "Chờ duyệt" xếp tin mới đăng lên đầu: thẻ đầu tiên là tin vừa gửi (bộ chạy đăng lần lượt từng tin trên một tài khoản).
      try {
        const html = await (await fetch(link, { credentials: 'include' })).text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const card = doc.querySelector('.c-sdb-card__wrap');
        const post = card && card.querySelector('a[href*="/post/"]');
        const code = card && (norm(card.textContent).match(/Mã tin:?\s*(\d{5,})/) || [])[1];
        const fromHref = post ? ((post.getAttribute('href') || '').match(/-(\d{5,})(?:$|[/?#])/) || [])[1] : '';
        if (code || fromHref) { id = code || fromHref; if (post) link = new URL(post.getAttribute('href'), location.origin).href; }
      } catch (error) { /* không đọc được trang: để mã trống */ }
    }
    try { sessionStorage.removeItem('akaGlCreate'); } catch (error) { /* trang chặn */ }
    return { posted: true, link: link.slice(0, 300), listingId: id, message: strip(json.message).slice(0, 200) };
  }
  if (json && json.message) return { siteError: strip(json.message).slice(0, 300) };
  // Máy chủ lỗi / trả không đọc được: không rõ tin đã nhận chưa.
  return { pending: true, submitted: true, httpStatus: create.status };
}
if (typeof window.__akaClickAt === 'number') {
  if (window.__akaGlCreateSent) return { pending: true, submitted: true };
  const dup = window.__akaGlDup;
  const dupJson = dup && dup.json;
  if (dupJson && String(dupJson.status) === '0') { glCloseSwal(); return { notClicked: true, errors: [strip(dupJson.message) || 'Guland báo tin trùng'] }; }
  if (!dup || Date.now() - window.__akaClickAt < 3000) return { pending: true, submitted: false };
  const errors = glErrors();
  if (errors.length) return { notClicked: true, errors };
  return { pending: true, submitted: false };
}
// Trang mới (đã chuyển trang mà không đọc được câu trả lời): trang tin đã đăng là thành công.
if (/\/tin-da-dang-/.test(location.pathname)) return { posted: true, link: location.href.slice(0, 300), listingId: '' };
return { pending: true, submitted: true, url: location.href.slice(0, 300) };

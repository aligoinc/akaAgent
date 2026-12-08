// Sau khi bấm "Đồng ý đăng tin": trang gửi form (tải trang mới) hoặc báo ô sai ngay trên form. Không __args.
// Trả { posted, listingId, link, url } | { notClicked, errors } (chưa gửi) | { siteError } | { needsTopUp } | { pending, submitted }.
// Chưa từng thấy trang kết quả thật: nhận theo chữ / địa chỉ chung (sửa khi đăng thật lần đầu).
if (isChallenge()) return { pending: true, challenge: true };
if (typeof window.__akaClickAt === 'number') {
  // Vẫn là trang form vừa bấm.
  if (window.__akaSubmitted || window.CAFELAND_REALPOST_SUBMITTING) return { pending: true, submitted: true };
  if (Date.now() - window.__akaClickAt < 3000) return { pending: true, submitted: false };
  const errors = cfErrors();
  if (errors.length) return { notClicked: true, errors };
  return { pending: true, submitted: false };
}
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
const idFrom = s => { const m = String(s).match(/(?:listing_id|post_id|id)=(\d{4,})/i) || String(s).match(/-(\d{6,})\.html/i) || String(s).match(/Mã tin\s*:?\s*(\d{4,})/i); return m ? m[1] : ''; };
const flashEls = Array.from(document.querySelectorAll('.alert, .toast-body, [role="alert"]')).filter(visible);
const flash = flashEls.map(el => norm(el.innerText)).filter(Boolean);
// Báo lỗi xét trước (câu lỗi có thể chứa chữ "đã đăng": "trùng với tin bạn đã đăng").
const badEl = flashEls.find(el => /alert-(danger|error|warning)|is-error/.test(el.className || ''));
const bad = (badEl && norm(badEl.innerText)) || flash.find(t => /lỗi|không thể|thất bại|không hợp lệ|bắt buộc/i.test(t));
const ok = bad ? '' : flash.find(t => /thành công|chờ (kiểm )?duyệt|đã (được )?gửi|đã đăng/i.test(t));
if (ok || (!bad && /thanh-cong|success/i.test(url))) {
  const linkEl = Array.from(document.querySelectorAll('a[href*="nhadat.cafeland.vn"]')).find(el => visible(el) && /\d{5,}/.test(el.href));
  return { posted: true, listingId: idFrom(url) || idFrom(ok || '') || (linkEl ? idFrom(linkEl.href) : ''), link: linkEl ? linkEl.href.slice(0, 300) : '',
    url: url.slice(0, 300), message: (ok || '').slice(0, 200) };
}
if (/số dư (ví )?không đủ|không đủ số dư|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
if (bad) return { siteError: bad.slice(0, 300) };
if (cfId('propertyForm')) {
  const errors = cfErrors();
  if (errors.length) return { siteError: errors.slice(0, 3).join('; ').slice(0, 300) };
}
return { pending: true, submitted: true, url: url.slice(0, 300) };

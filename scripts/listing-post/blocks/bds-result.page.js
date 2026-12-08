// Sau khi bấm gửi: chờ trang báo kết quả. Không __args. Trả { posted, listingId, link } | { needsTopUp } | { payStep, fee } (trang còn một bước
// thanh toán) | { siteError } | { pending }. Chưa từng thấy trang thành công thật: nhận theo chữ / địa chỉ chung (sửa block khi thử thật).
if (isChallenge()) return { pending: true, challenge: true };
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
const idFrom = s => { const m = String(s).match(/(?:productId|product_id|prid|listingId|id)=(\d{5,})/i) || String(s).match(/-pr(\d{5,})/i) || String(s).match(/Mã tin\s*:?\s*(\d{5,})/i); return m ? m[1] : ''; };
if (/thanh-cong|success|dang-tin-thanh-cong/i.test(url) || /đăng tin thành công|tin đăng của bạn đã được (gửi|tạo)|đang chờ duyệt|chờ kiểm duyệt|đã gửi tin/i.test(text)) {
  const linkEl = Array.from(document.querySelectorAll('a[href*="-pr"]')).find(visible);
  return { posted: true, listingId: idFrom(url) || idFrom(text) || (linkEl ? idFrom(linkEl.href) : ''), link: linkEl ? linkEl.href.slice(0, 300) : '', url: url.slice(0, 300) };
}
if (/nạp tiền|số dư (tài khoản )?không đủ|không đủ số dư|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
const errors = visibleErrors();
const toast = Array.from(document.querySelectorAll('[class*="toast"], [class*="Toast"], [class*="notification"]')).filter(visible).map(el => norm(el.innerText)).filter(Boolean)[0] || '';
if (errors.length || /không thể|thất bại|lỗi/i.test(toast)) return { siteError: (errors[0] || toast).slice(0, 300) };
const payBtn = Array.from(document.querySelectorAll('button, a')).find(el => visible(el) && /^Thanh toán/i.test(norm(el.innerText)));
if (payBtn && /\/thanh-toan|payment|checkout/i.test(url)) {
  const line = text.match(/Tổng (tiền|thanh toán)\s*:?\s*([\d.,]+\s*(đ|vnđ|vnd))/i);
  return { payStep: true, fee: line ? parseMoney(line[2]) : null, url: url.slice(0, 300) };
}
return { pending: true, url: url.slice(0, 300) };

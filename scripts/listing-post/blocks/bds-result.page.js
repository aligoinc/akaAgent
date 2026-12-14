// Sau khi bấm "Tiếp tục" ở bước 3 (đăng thật 08–09/12/2026): trang có thể hỏi "Tin đăng cần chỉnh sửa" (cảnh báo, vd giá thấp so với khu vực) thì
// bấm "Không, tiếp tục" (anh chốt 09/12/2026); rồi mở bước "Thanh toán" ngay trong địa chỉ /nguoi-ban/dang-tin, tổng 0 đ (khuyến mãi tin thường)
// thì bấm "Thanh toán" (anh chốt 09/12/2026: chỉ khi tổng đúng 0 đ); xong trang báo "Kết quả giao dịch | Tin đăng đã được ghi nhận | … Mã tin N".
// Không __args. Trả { posted, listingId, link, warned } | { needsTopUp } | { payStep, fee } (tổng khác 0 đ) | { siteError } | { pending }.
if (isChallenge()) return { pending: true, challenge: true };
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
const idFrom = s => { const m = String(s).match(/(?:productId|product_id|prid|listingId|id)=(\d{5,})/i) || String(s).match(/-pr(\d{5,})/i) || String(s).match(/Mã tin\s*:?\s*(\d{5,})/i); return m ? m[1] : ''; };
const warned = !!window.__akaBdsWarned;
if (/thanh-cong|success|dang-tin-thanh-cong/i.test(url) || /tin đăng đã được ghi nhận|đăng tin thành công|tin đăng của bạn đã được (gửi|tạo)|đang chờ duyệt|chờ kiểm duyệt|đã gửi tin/i.test(text)) {
  const linkEl = Array.from(document.querySelectorAll('a[href*="-pr"]')).find(visible);
  const id = idFrom(url) || idFrom(text) || (linkEl ? idFrom(linkEl.href) : '');
  // Trang kết quả không có link tin: /nha-dat/tin-pr<mã> chuyển sang trang tin.
  const link = linkEl ? linkEl.href.slice(0, 300) : id ? 'https://batdongsan.com.vn/nha-dat/tin-pr' + id : '';
  const state = (text.match(/Trạng thái tin\s*:?\s*(Chờ duyệt|Đang hiển thị|Chờ hiển thị|Không duyệt)/i) || [])[1] || '';
  return { posted: true, listingId: id, link, url: url.slice(0, 300), warned, siteStatus: state };
}
// Hộp "Tin đăng cần chỉnh sửa": bấm "Không, tiếp tục" (một lần; 8 giây chưa đóng thì bấm lại).
const warn = Array.from(document.querySelectorAll('.modal.show, [role="dialog"]')).find(m => visible(m) && /tin đăng cần chỉnh sửa/i.test(norm(m.innerText)));
if (warn) {
  const go = Array.from(warn.querySelectorAll('button')).find(b => visible(b) && /^không,? tiếp tục$/i.test(norm(b.innerText)));
  if (!go) return { pending: true, warning: true };
  if (!window.__akaBdsWarned || Date.now() - window.__akaBdsWarned > 8000) { window.__akaBdsWarned = Date.now(); pointerClick(go); }
  return { pending: true, warning: true };
}
// Bước "Thanh toán": đọc "Tổng tiền" trong khung chứa nút; chỉ bấm khi đúng 0 đ, bấm một lần.
const pay = Array.from(document.querySelectorAll('button[data-tracking-id="click-payment-with-coupon"]')).find(visible);
if (pay) {
  let box = pay;
  let total = null;
  for (let i = 0; i < 6 && box && total === null; i++) {
    box = box.parentElement;
    const m = box && norm(box.innerText).match(/Tổng tiền\s*:?\s*([\d.,]+\s*(?:đ|vnđ|vnd))/i);
    if (m) total = parseMoney(m[1]);
  }
  if (total !== 0) return { payStep: true, fee: total, url: url.slice(0, 300) };
  if (pay.disabled) return { pending: true, paying: false };
  if (!window.__akaBdsPayAt) { window.__akaBdsPayAt = Date.now(); pointerClick(pay); }
  return { pending: true, paying: true };
}
// Không xét chữ "Nạp tiền" đứng một mình: nút Nạp tiền có sẵn ở đầu trang người bán.
if (/số dư (tài khoản )?không đủ|không đủ số dư|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
const errors = visibleErrors();
const toast = Array.from(document.querySelectorAll('[class*="toast"], [class*="Toast"], [class*="notification"]')).filter(visible).map(el => norm(el.innerText)).filter(Boolean)[0] || '';
if (errors.length || /không thể|thất bại|lỗi/i.test(toast)) return { siteError: (errors[0] || toast).slice(0, 300) };
const payBtn = Array.from(document.querySelectorAll('button, a')).find(el => visible(el) && /^Thanh toán/i.test(norm(el.innerText)));
if (payBtn && /\/thanh-toan|payment|checkout/i.test(url)) {
  const line = text.match(/Tổng (tiền|thanh toán)\s*:?\s*([\d.,]+\s*(đ|vnđ|vnd))/i);
  return { payStep: true, fee: line ? parseMoney(line[2]) : null, url: url.slice(0, 300) };
}
return { pending: true, url: url.slice(0, 300) };

// Sau khi bấm "Đăng tin": chờ trang báo kết quả. Không __args. Trả { posted, listingId, link } | { needsTopUp } | { payStep, fee } |
// { siteError } (trang báo ô sai, tin chưa gửi) | { pending }. Chưa từng thấy trang thành công thật: nhận theo chữ / địa chỉ chung.
if (isChallenge()) return { pending: true, challenge: true };
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
const idFrom = s => { const m = String(s).match(/(?:list_id|ad_id|adId|listId)=(\d{5,})/i) || String(s).match(/\/(\d{8,})\.htm/); return m ? m[1] : ''; };
if (/thanh-cong|success|dang-tin\/ket-qua/i.test(url) || /đăng tin thành công|tin (đăng )?của bạn (đã được gửi|đang (được )?(chờ )?duyệt)|chờ duyệt/i.test(text)) {
  const linkEl = Array.from(document.querySelectorAll('a[href*=".htm"]')).find(visible);
  return { posted: true, listingId: idFrom(url) || (linkEl ? idFrom(linkEl.href) : ''), link: linkEl ? linkEl.href.slice(0, 300) : '', url: url.slice(0, 300) };
}
if (/nạp (thêm )?đồng tốt|số dư (đồng tốt )?không đủ|không đủ (số dư|đồng tốt)|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
const onForm = /\/dang-tin/.test(location.pathname) && !!Array.from(document.querySelectorAll('button[type="submit"]')).find(b => visible(b) && /^Đăng tin$/i.test(norm(b.innerText)));
const errors = visibleErrors();
if (onForm && errors.length) return { siteError: errors.slice(0, 3).join('; ').slice(0, 300), formErrors: true };
const payBtn = Array.from(document.querySelectorAll('button, a')).find(el => visible(el) && /^(Thanh toán|Xác nhận thanh toán)/i.test(norm(el.innerText)));
if (payBtn && !onForm) {
  const line = text.match(/Tổng (tiền|cộng|thanh toán)\s*:?\s*([\d.,]+\s*(đ|đồng|vnđ|vnd|đồng tốt))/i);
  return { payStep: true, fee: line ? parseMoney(line[2]) : null, url: url.slice(0, 300) };
}
return { pending: true, url: url.slice(0, 300) };

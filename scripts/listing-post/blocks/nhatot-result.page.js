// Sau khi bấm "Đăng tin" (đăng thật 08–09/12/2026): form chotot.com/dang-tin gửi đi thì trang chuyển sang
// nhatot.com/dashboard/pos/new/<mã tin>?created=yes "Chọn hạng tin đăng" (tin đã tạo, chưa trả phí: theia state "unpaid"). Hạng đang chọn giá 0 ₫
// (Cơ Bản, "Ưu đãi từ Chợ Tốt") thì bấm "Tiếp tục", hộp "Xác nhận đơn hàng" TỔNG GIÁ 0 ₫ thì bấm "Xác nhận" (anh chốt 09/12/2026: chỉ khi tổng đúng
// 0 đ); xong trang tải lại báo "Chúc mừng, bạn được Nhà Tốt tặng tin đăng miễn phí! Tin sẽ được duyệt trong chốc lát. | Đợi duyệt".
// Không __args. Trả { posted, listingId, link } | { needsTopUp } | { payStep, fee, listingId } | { siteError } (form báo ô sai) | { pending }.
if (isChallenge()) return { pending: true, challenge: true };
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
const posId = (location.pathname.match(/\/dashboard\/pos\/new\/(\d{5,})/) || [])[1] || '';
const idFrom = s => { const m = String(s).match(/(?:list_id|ad_id|adId|listId)=(\d{5,})/i) || String(s).match(/\/(\d{8,})\.htm/); return m ? m[1] : ''; };
const once = (key, gapMs) => {
  let at = 0;
  try { at = Number(sessionStorage.getItem(key)) || 0; } catch (error) { at = window[key] || 0; }
  if (at && Date.now() - at < gapMs) return false;
  try { sessionStorage.setItem(key, String(Date.now())); } catch (error) { window[key] = Date.now(); }
  return true;
};
if (/tặng tin đăng miễn phí|tin sẽ được duyệt|đợi duyệt|đăng tin thành công|tin (đăng )?của bạn (đã được gửi|đang (được )?(chờ )?duyệt)/i.test(text) || /thanh-cong|success|dang-tin\/ket-qua/i.test(url)) {
  const linkEl = Array.from(document.querySelectorAll('a[href*=".htm"]')).find(el => visible(el) && /\/\d{8,}\.htm/.test(el.href));
  return { posted: true, listingId: posId || idFrom(url) || (linkEl ? idFrom(linkEl.href) : ''), link: linkEl ? linkEl.href.slice(0, 300) : '', url: url.slice(0, 300) };
}
if (/nạp (thêm )?đồng tốt|số dư (đồng tốt )?không đủ|không đủ (số dư|đồng tốt)|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
// Hộp "Xác nhận đơn hàng": TỔNG GIÁ 0 ₫ thì bấm "Xác nhận".
const head = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && visible(el) && /^xac nhan don hang$/.test(fold(el.textContent)));
if (head) {
  let box = head;
  for (let i = 0; i < 8 && box && !/tong gia/.test(fold(box.innerText)); i++) box = box.parentElement;
  const m = box && norm(box.innerText).match(/TỔNG GIÁ\s*:?\s*([\d.,]+)\s*[₫đ]/i);
  if (!m) return { pending: true, confirm: true };
  const total = parseMoney(m[1] + ' đ');
  if (total !== 0) return { payStep: true, fee: total, listingId: posId, url: url.slice(0, 300) };
  const ok = box && Array.from(box.querySelectorAll('button')).find(b => visible(b) && fold(b.innerText) === 'xac nhan');
  if (!ok) return { pending: true, confirm: true };
  if (once('akaNtConfirm:' + posId, 10000)) pointerClick(ok);
  return { pending: true, confirm: true };
}
// Trang "Chọn hạng tin đăng": hạng "ĐANG CHỌN" giá 0 ₫ thì bấm "Tiếp tục".
if (posId && /chọn hạng tin đăng/i.test(text)) {
  const chosen = text.match(/ĐANG CHỌN([\s\S]{0,200}?)([\d.,]+)\s*[₫đ]/);
  const price = chosen ? parseMoney(chosen[2] + ' đ') : null;
  if (price !== 0) return chosen ? { payStep: true, fee: price, listingId: posId, url: url.slice(0, 300) } : { pending: true, packageStep: true };
  const next = Array.from(document.querySelectorAll('button')).find(b => visible(b) && /desktopCTA/i.test(b.className) && fold(b.innerText) === 'tiep tuc')
    || Array.from(document.querySelectorAll('button')).find(b => visible(b) && fold(b.innerText) === 'tiep tuc');
  if (!next) return { pending: true, packageStep: true };
  if (once('akaNtPackage:' + posId, 10000)) pointerClick(next);
  return { pending: true, packageStep: true };
}
const onForm = /\/dang-tin/.test(location.pathname) && !!Array.from(document.querySelectorAll('button[type="submit"]')).find(b => visible(b) && /^Đăng tin$/i.test(norm(b.innerText)));
const errors = visibleErrors().concat(onForm ? fieldErrors() : []);
if (onForm && errors.length) return { siteError: errors.slice(0, 3).join('; ').slice(0, 300), formErrors: true };
const payBtn = Array.from(document.querySelectorAll('button, a')).find(el => visible(el) && /^(Thanh toán|Xác nhận thanh toán)/i.test(norm(el.innerText)));
if (payBtn && !onForm) {
  const line = text.match(/Tổng (tiền|cộng|thanh toán)\s*:?\s*([\d.,]+\s*(đ|đồng|vnđ|vnd|đồng tốt))/i);
  return { payStep: true, fee: line ? parseMoney(line[2]) : null, listingId: posId, url: url.slice(0, 300) };
}
return { pending: true, url: url.slice(0, 300) };

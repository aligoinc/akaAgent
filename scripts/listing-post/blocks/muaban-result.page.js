// Sau khi bấm Tiếp tục ở bước 2 (đăng thật 08–09/12/2026): trang gọi check-service-free, starter-promotion rồi chuyển sang /thanh-toan "Thanh toán"
// (Tin miễn phí 0đ, phương thức MBPay, "Tổng thanh toán: 0đ", nút "Thanh toán"). Tổng đúng 0 đ thì bấm "Thanh toán" (anh chốt 09/12/2026); trang gọi
// POST /listing/v1/services/buy-cart rồi chuyển /service-succeeds "Cảm ơn bạn đã mua dịch vụ | Giao dịch đang được xác nhận…", tin hiện sau vài giây.
// __args[0] = mã tin đã tạo. Trả { posted, listingId, link } | { payStep, fee } (tổng khác 0 đ) | { siteError } | { pending, submitted }.
if (isChallenge()) return { pending: true, challenge: true };
const id = String(__args[0] || '');
const net = mbNet();
let finalAt = window.__akaMbFinalAt || 0;
if (!finalAt) { try { finalAt = Number(sessionStorage.getItem('akaMbFinalAt')) || 0; } catch (error) { finalAt = 0; } }
const linkOf = () => {
  const hit = net.slice().reverse().find(n => n.link && (!id || n.link.indexOf(id) !== -1));
  if (hit) return new URL(hit.link, location.origin).href.split('?')[0];
  const a = id && Array.from(document.querySelectorAll('a[href*="-id' + id + '"]'))[0];
  return a ? a.href.split('?')[0] : '';
};
const after = net.filter(n => n.at >= finalAt && n.method !== 'GET' && !/\/services\/buy-cart/.test(n.url));
const bad = after.find(n => n.status >= 400);
if (bad) return { siteError: (bad.errors[0] || bad.message || 'Mua Bán báo lỗi HTTP ' + bad.status).slice(0, 300) };
const text = norm(document.body ? document.body.innerText : '');
if (/service-succeeds/i.test(location.pathname) || /cảm ơn bạn đã mua dịch vụ/i.test(text)) {
  return { posted: true, listingId: id, link: linkOf(), url: location.href.slice(0, 300) };
}
if (/thanh-toan|payment|checkout/i.test(location.pathname)) {
  const label = Array.from(document.querySelectorAll('*')).find(el => el.children.length === 0 && visible(el) && /^tong thanh toan$/.test(fold(el.textContent)));
  let box = label;
  for (let i = 0; i < 5 && box && !Array.from(box.querySelectorAll('button')).some(b => fold(b.innerText) === 'thanh toan'); i++) box = box.parentElement;
  const m = box && norm(box.innerText).match(/Tổng thanh toán\s*:?\s*([\d.,]+)\s*đ/i);
  // Trang thanh toán chưa vẽ xong dòng tổng: chờ.
  if (!m) return { pending: true, submitted: true, paying: false };
  const total = parseMoney(m[1] + ' đ');
  if (total !== 0) return { payStep: true, fee: total };
  const pay = Array.from(box.querySelectorAll('button')).find(b => visible(b) && fold(b.innerText) === 'thanh toan');
  if (!pay || pay.disabled) return { pending: true, submitted: true, paying: false };
  let at = 0;
  try { at = Number(sessionStorage.getItem('akaMbPay:' + id)) || 0; } catch (error) { at = window.__akaMbPayAt || 0; }
  if (!at || Date.now() - at > 10000) {
    try { sessionStorage.setItem('akaMbPay:' + id, String(Date.now())); } catch (error) { window.__akaMbPayAt = Date.now(); }
    pointerClick(pay);
  }
  return { pending: true, submitted: true, paying: true };
}
const stillStep2 = !!mbTotalEl() && /Bước 2/.test(text);
const ok = after.some(n => n.status >= 200 && n.status < 300);
if (!stillStep2 && (ok || /thành công|chờ duyệt|đã đăng/i.test(text) || !/dang-tin/.test(location.pathname))) {
  return { posted: true, listingId: id, link: linkOf(), url: location.href.slice(0, 300) };
}
if (stillStep2 && Date.now() - finalAt > 5000) {
  const errors = visibleErrors(document);
  if (errors.length) return { siteError: errors[0] };
}
return { pending: true, submitted: true, url: location.href.slice(0, 300) };

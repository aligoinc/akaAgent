// Sau khi bấm Tiếp tục ở bước 2. Chưa từng thấy trên trang thật (chưa đăng tin thật): nhận theo câu trả lời API của trang sau cú bấm và chữ /
// địa chỉ chung (sửa khi đăng thật lần đầu). __args[0] = mã tin đã tạo.
// Trả { posted, listingId, link } | { payStep, fee } | { siteError } | { pending, submitted }.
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
const after = net.filter(n => n.at >= finalAt && n.method !== 'GET');
const bad = after.find(n => n.status >= 400);
if (bad) return { siteError: (bad.errors[0] || bad.message || 'Mua Bán báo lỗi HTTP ' + bad.status).slice(0, 300) };
const text = norm(document.body ? document.body.innerText : '');
if (/thanh-toan|payment|checkout/i.test(location.pathname)) return { payStep: true, fee: mbTotal() };
const stillStep2 = !!document.querySelector('.total-value') && /Bước 2/.test(text);
const ok = after.some(n => n.status >= 200 && n.status < 300);
if (!stillStep2 && (ok || /thành công|chờ duyệt|đã đăng/i.test(text) || !/dang-tin/.test(location.pathname))) {
  return { posted: true, listingId: id, link: linkOf(), url: location.href.slice(0, 300) };
}
if (stillStep2 && Date.now() - finalAt > 5000) {
  const errors = visibleErrors(document);
  if (errors.length) return { siteError: errors[0] };
}
return { pending: true, submitted: true, url: location.href.slice(0, 300) };

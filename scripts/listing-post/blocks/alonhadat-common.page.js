// Alonhadat: hàm chạy trong trang, ghép sau post-common.page.js (bộ sinh nối chuỗi, không sửa tay trong DB).
// Form là trang thường (jQuery, không React): chọn nút bằng giá trị + sự kiện change; danh sách quận / phường / đường / dự án do trang
// tải bằng /handler/Handler.ashx (command 2 / 3 / 4 / 16), mình đọc cùng đường đó để chọn rồi chờ trang nạp xong mới đặt giá trị.
async function aloPost(url) {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin' });
  return res.ok ? (await res.text()).trim() : '';
}
function aloField(id) { return document.querySelector('.post-content #' + id) || document.getElementById(id); }
function aloOptions(source) {
  const select = typeof source === 'string' ? new DOMParser().parseFromString('<select>' + source + '</select>', 'text/html').querySelector('select') : source;
  return select ? Array.from(select.options).map(o => ({ value: o.value, text: norm(o.textContent) })) : [];
}
// Tên địa danh để so: bỏ tiền tố hành chính, bỏ số 0 đầu ("Phường 07" = "Phường 7" = "7").
function aloPlace(value) {
  const name = place(norm(value).replace(/^-\s*/, '')).replace(/\b0+(\d)/g, '$1');
  return /^(hcm|tphcm|tp hcm|sai gon)$/.test(name) ? 'ho chi minh' : name === 'hn' ? 'ha noi' : name;
}
// Chọn mục khớp tên trong danh sách: trùng tên trước, rồi tên này chứa tên kia (đủ chữ, ví dụ "Thừa Thiên Huế" ~ "Huế").
function aloPick(options, name) {
  const want = aloPlace(name);
  if (!want) return null;
  const real = options.filter(o => o.value !== '' && o.value !== '0');
  const exact = real.find(o => aloPlace(o.text) === want);
  if (exact) return exact;
  const words = text => ' ' + text + ' ';
  const near = real.filter(o => { const t = aloPlace(o.text); return t && (words(want).includes(words(t)) || words(t).includes(words(want))); });
  return near.length === 1 ? near[0] : null;
}
function aloSet(select, value) {
  select.value = String(value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return select.value === String(value);
}
// Chặn hộp alert / confirm của trang (cửa sổ ngầm không có người bấm), ghi lại chữ để đọc kết quả.
function aloHooks() {
  if (!window.__akaAlerts) window.__akaAlerts = [];
  if (window.__akaHooked) return;
  window.__akaHooked = true;
  window.alert = message => { window.__akaAlerts.push(norm(message).slice(0, 300)); };
  window.confirm = message => { window.__akaAlerts.push(norm(message).slice(0, 300)); return false; };
}
// Hộp báo lỗi của trang (ShowPostError / ShowLoginForm) đang hiện.
function aloPopup() {
  const box = Array.from(document.querySelectorAll('.member-inform-popup, .member-popup, .popup-inform')).find(visible);
  return box ? norm((box.querySelector('.content') || box).innerText).replace(/\s*Đóng\s*$/i, '').slice(0, 300) : '';
}
// Chữ báo lỗi đỏ dưới ô đang hiện.
function aloRequireErrors() {
  return Array.from(document.querySelectorAll('.post-content .require')).filter(visible).map(el => norm(el.innerText)).filter(Boolean).slice(0, 5);
}

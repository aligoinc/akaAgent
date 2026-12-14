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
// Tin trong Quản lý tin có tiêu đề trùng hẳn (so sau khi bỏ dấu; trang hiện đủ tiêu đề), ở nhóm chờ duyệt rồi đã duyệt, đọc bằng đúng lệnh của
// trang Quản lý (POST /publish/handler/Handler.ashx?command=1&status=<nhóm>, 20 tin mới nhất). Trang thật đọc 09/12/2026: hàng <tr> có
// input#id = mã tin, .title a = link tin. Trả [{ id, link, siteStatus }] (đọc lỗi thì null).
async function aloTitleRows(title) {
  const want = fold(title || '');
  if (!want) return null;
  const out = [];
  for (const [status, label] of [['0', 'Chờ duyệt'], ['1', 'Đã duyệt']]) {
    const res = await fetch('/publish/handler/Handler.ashx?command=1&status=' + status, { method: 'POST', credentials: 'same-origin',
      signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!res || !res.ok) return null;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    for (const tr of doc.querySelectorAll('.list-property tr')) {
      const id = tr.querySelector('input#id');
      const a = tr.querySelector('.title a');
      if (!id || !a || !/^\d{4,}$/.test(String(id.value || '').trim()) || fold(a.textContent) !== want) continue;
      let link = '';
      try { link = new URL(a.getAttribute('href') || '', location.href).href.slice(0, 300); } catch (e) { link = ''; }
      out.push({ id: String(id.value).trim(), link, siteStatus: label });
    }
  }
  return out;
}
// Tin vừa đăng (trang không trả mã tin sau khi đăng): tin có tiêu đề trùng mà chưa có trong danh sách ghi lại ngay trước khi bấm "Đăng tin"
// (window.__akaAloBefore, aloSnapshotTitle), mã lớn nhất. Không ghi lại được trước khi bấm thì lấy mã lớn nhất. Trả { listingId, link, siteStatus } | null.
async function aloFindPosted(title) {
  const rows = await aloTitleRows(title);
  if (!rows) return null;
  const before = Array.isArray(window.__akaAloBefore) ? window.__akaAloBefore : null;
  const fresh = rows.filter(r => !before || !before.includes(r.id)).sort((x, y) => Number(y.id) - Number(x.id));
  return fresh.length ? { listingId: fresh[0].id, link: fresh[0].link, siteStatus: fresh[0].siteStatus } : null;
}
async function aloSnapshotTitle(title) {
  const rows = await aloTitleRows(title).catch(() => null);
  window.__akaAloBefore = rows ? rows.map(r => r.id) : null;
}

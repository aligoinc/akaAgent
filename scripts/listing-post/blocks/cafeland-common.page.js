// Cafeland: hàm chạy trong trang, ghép sau post-common.page.js (bộ sinh nối chuỗi, không sửa tay trong DB).
// Form 6 bước (#propertyForm, nút #nextStepBtn), code của trang nằm trong một hàm đóng nên chỉ bấm nút / chọn như người dùng. Địa chỉ chọn trong
// hộp #locationModal (tỉnh → phường / xã → đường), danh sách do trang tải (đường tới ~15 giây).
function cfId(id) { return document.getElementById(id); }
// Bước đang hiện (0–5).
function cfActive() {
  return Array.from(document.querySelectorAll('#propertyForm .cl-section[data-step]')).findIndex(s => s.classList.contains('is-active-step'));
}
// Câu lỗi trang đang báo: dòng lỗi chung của bước + chữ đỏ dưới ô.
function cfErrors() {
  const out = [];
  const step = cfId('stepError');
  if (step && step.classList.contains('is-visible')) {
    const text = norm((step.querySelector('span') || step).innerText);
    if (text) out.push(text.slice(0, 200));
  }
  for (const el of document.querySelectorAll('#propertyForm .cl-inline-field-error, #propertyForm .invalid-feedback')) {
    if (!visible(el)) continue;
    const text = norm(el.innerText).slice(0, 200);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 5) break;
  }
  return out;
}
// Tỉnh cũ (trước sáp nhập 07/2025) → tỉnh mới (Nghị quyết 202/2025/QH15); khoá là tên đã bỏ dấu, bỏ "tỉnh" / "TP".
const CF_PROVINCE_MERGE = {
  'ha giang': 'tuyen quang', 'yen bai': 'lao cai', 'bac kan': 'thai nguyen', 'vinh phuc': 'phu tho', 'hoa binh': 'phu tho',
  'bac giang': 'bac ninh', 'thai binh': 'hung yen', 'hai duong': 'hai phong', 'ha nam': 'ninh binh', 'nam dinh': 'ninh binh',
  'quang binh': 'quang tri', 'quang nam': 'da nang', 'kon tum': 'quang ngai', 'binh dinh': 'gia lai', 'ninh thuan': 'khanh hoa',
  'dak nong': 'lam dong', 'binh thuan': 'lam dong', 'phu yen': 'dak lak', 'binh duong': 'ho chi minh', 'ba ria vung tau': 'ho chi minh',
  'binh phuoc': 'dong nai', 'long an': 'tay ninh', 'soc trang': 'can tho', 'hau giang': 'can tho', 'ben tre': 'vinh long',
  'tra vinh': 'vinh long', 'tien giang': 'dong thap', 'bac lieu': 'ca mau', 'kien giang': 'an giang', 'thua thien hue': 'hue'
};
// Tên địa danh để so: bỏ tiền tố hành chính ("Phường", "Xã", "Đặc khu"…), bỏ số 0 đầu ("Phường 07" = "7").
function cfPlace(value) {
  const name = place(norm(value)).replace(/^dac khu\s+/, '').replace(/\b0+(\d)/g, '$1');
  if (/^(hcm|tphcm|tp hcm|sai gon|ho chi minh)$/.test(name)) return 'ho chi minh';
  if (/^(hn|ha noi)$/.test(name)) return 'ha noi';
  return name.replace(/^(dak|đak) ?lak$/, 'dak lak');
}
function cfProvinceKey(value) {
  const key = cfPlace(value);
  return CF_PROVINCE_MERGE[key] || key;
}
// Nút chọn khớp tên: trùng tên trước, rồi tên này chứa tên kia (đủ chữ) và chỉ một nút khớp.
function cfPick(buttons, name, keyOf, loose) {
  const want = keyOf(name);
  if (!want) return null;
  const label = b => norm((b.querySelector('.cl-location-option-label') || b).innerText);
  const exact = buttons.find(b => keyOf(label(b)) === want);
  if (exact || !loose) return exact || null;
  const words = text => ' ' + text + ' ';
  const near = buttons.filter(b => { const t = keyOf(label(b)); return t && (words(want).includes(words(t)) || words(t).includes(words(want))); });
  return near.length === 1 ? near[0] : null;
}
function cfLabel(button) { return norm((button.querySelector('.cl-location-option-label') || button).innerText); }
// Chọn mục của ô chọn thường (giá trị = mã của trang); trả true khi chọn được.
function cfSelect(id, value) {
  const el = cfId(id);
  if (!el || value == null || value === '') return false;
  if (!Array.from(el.options).some(o => o.value === String(value))) return false;
  el.value = String(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value === String(value);
}

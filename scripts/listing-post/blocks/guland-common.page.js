// Guland: hàm chạy trong trang, ghép sau post-common.page.js (bộ sinh nối chuỗi, không sửa tay trong DB).
// Form jQuery một trang (#form-create-post), ô chọn dùng select2: chọn bằng jQuery val().trigger('change') như code của trang; danh sách quận /
// phường tải theo tỉnh / quận (get-sub-location), đường tìm qua /search-road. Trang hiện / ẩn từng phần (#info-dat, #info-xay-dung…) theo loại.
function glId(id) { return document.getElementById(id); }
function gl$() { return window.jQuery || null; }
function glShown(selector) { const el = document.querySelector(selector); return !!el && !el.classList.contains('d-none'); }
// Hộp thông báo của trang (bootstrap-sweetalert) đang hiện: { title, text }.
function glSwal() {
  const box = Array.from(document.querySelectorAll('.sweet-alert.visible, .sweet-alert.showSweetAlert')).find(visible);
  if (!box) return null;
  return { title: norm((box.querySelector('h2') || {}).innerText), text: norm((box.querySelector('p') || {}).innerText) };
}
function glCloseSwal() {
  const btn = Array.from(document.querySelectorAll('.sweet-alert button.confirm')).find(visible);
  if (btn) btn.click();
}
// Chữ đỏ trang báo dưới ô (sau khi trang kiểm form).
function glErrors() {
  const out = [];
  for (const el of document.querySelectorAll('#form-create-post .help-block-error')) {
    if (!visible(el)) continue;
    const text = norm(el.innerText).slice(0, 200);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 5) break;
  }
  return out;
}
// Tên địa danh để so: bỏ dấu, bỏ tiền tố hành chính, bỏ số 0 đầu ("Phường 07" = "7").
function glPlace(value) { return place(norm(value)).replace(/\b0+(\d)/g, '$1'); }
// Loại đơn vị đứng đầu tên ("Quận Thủ Đức" khác "Thành phố Thủ Đức"): '' khi tên không ghi.
function glKind(value) {
  const m = fold(value).match(/^(thanh pho|tp|tinh|quan|huyen|thi xa|thi tran|phuong|xa|tx|q|p)\b/);
  if (!m) return '';
  return { tp: 'thanh pho', tx: 'thi xa', q: 'quan', p: 'phuong' }[m[1]] || m[1];
}
// Tỉnh: danh sách của trang là 63 tỉnh cũ; "Huế" (tỉnh mới) là "Thừa Thiên Huế".
function glProvinceKey(value) {
  const key = glPlace(value);
  if (/^(hcm|tphcm|tp hcm|sai gon|ho chi minh)$/.test(key)) return 'ho chi minh';
  if (/^(hn|ha noi)$/.test(key)) return 'ha noi';
  if (key === 'hue') return 'thua thien hue';
  return key.replace(/^(dak|dac) ?lak$/, 'dak lak').replace(/^(dak|dac) ?nong$/, 'dak nong');
}
function glOptions(select) {
  return Array.from(select ? select.options : []).filter(o => o.value !== '').map(o => ({ value: o.value, text: norm(o.text) }));
}
// Mục trùng tên: trùng cả loại đơn vị trước, rồi trùng tên mà chỉ một mục.
function glPick(options, name, keyOf) {
  const want = keyOf(name);
  if (!want) return null;
  const same = options.filter(o => keyOf(o.text) === want);
  if (same.length <= 1) return same[0] || null;
  const kind = glKind(name);
  const byKind = kind ? same.filter(o => glKind(o.text) === kind) : [];
  return byKind.length === 1 ? byKind[0] : null;
}
function glSet(selector, value) {
  const $ = gl$();
  const el = typeof selector === 'string' ? document.querySelector(selector) : selector;
  if (!$ || !el || value == null || value === '') return false;
  if (!Array.from(el.options).some(o => o.value === String(value))) return false;
  $(el).val(String(value)).trigger('change');
  return el.value === String(value);
}

// Ô số và ô chọn theo phần đang hiện (Đất / Xây dựng / Căn hộ / Đường / Pháp lý / Giá). Đánh dấu ô số để block gõ chữ thật; ô chọn chọn ngay.
// __args[0] = values. Trả { marks, done } | { layoutChanged, field }.
const values = __args[0] || {};
const code = key => values[key] && values[key].code ? String(values[key].code) : '';
const marks = {};
const done = [];
const land = glShown('#info-dat'), build = glShown('#info-xay-dung'), flat = glShown('#info-can-ho'), road = glShown('#info-duong');
const sale = glShown('#info-gia-ban'), rent = glShown('#info-gia-thue');
const markIf = (key, selector) => { const el = document.querySelector(selector); if (el && !el.disabled) marks[key] = mark(el, key); return !!marks[key]; };
if (land) markIf('area', '#info-dat input[name="size"]');
else if (flat) markIf('area', '#info-can-ho .js-size-floor-apartment');
else if (build) markIf('area', '#info-xay-dung .js-size-floor-building');
if (!marks.area) return { layoutChanged: true, field: 'area' };
if (land) {
  markIf('residentialArea', '#info-dat input[name="size_with_people"]');
  markIf('width', '#info-dat input[name="horizontal"]');
  markIf('length', '#info-dat input[name="long"]');
}
if (build) {
  if (land) markIf('buildArea', '#info-xay-dung .js-size-floor-building');
  markIf('floors', '#info-xay-dung .js-number-floor');
  markIf('builtYears', '#info-xay-dung input[name="built_years"]');
  markIf('bedrooms', '#info-xay-dung input[name="number_bed_room"]');
  markIf('bathrooms', '#info-xay-dung input[name="number_bath_room"]');
}
if (flat) {
  markIf('bedrooms', '#info-can-ho .js-number-bed-room-apartment');
  markIf('bathrooms', '#info-can-ho input[name="number_bath_room"]');
}
if (road) markIf('roadWidth', '#info-duong input[name="road"]');
if (!(sale ? markIf('price', '#info-gia-ban input[name="price"]') : rent ? markIf('price', '#info-gia-thue input[name="price"]') : false)) return { layoutChanged: true, field: 'price' };
// Hướng: đất (hướng đất), nhà (hướng nhà), căn hộ.
const dir = code('direction');
if (dir) {
  for (const selector of ['#info-dat select[name="direction"]', '#info-xay-dung select[name="direction_door"]', '#info-can-ho select[name="direction"]']) {
    const section = selector.split(' ')[0];
    const el = document.querySelector(selector);
    if (el && !el.disabled && glShown(section) && glSet(el, dir)) done.push(section.slice(6) + ':direction');
  }
}
if (build && code('furniture') && glSet('#info-xay-dung select[name="furniture_status"]', code('furniture'))) done.push('furniture');
if (glShown('#info-phap-ly') && code('legal')) {
  const radio = document.querySelector('#form-create-post input[name="legal_book_type"][value="' + code('legal') + '"]');
  if (!radio) return { layoutChanged: true, field: 'legal' };
  if (!radio.checked) pointerClick(radio.closest('label') || radio);
  if (!radio.checked) { radio.checked = true; gl$()(radio).trigger('change'); }
  if (radio.checked) done.push('legal');
  // "Tình trạng sổ" (Sổ sẵn / Đang cầm ngân hàng, không bắt buộc, trang chọn sẵn "Sổ sẵn"): tin chờ lấy sổ / không có sổ thì bỏ chọn để không ghi
  // sai là sổ sẵn (anh chốt 09/12/2026 "sổ theo pháp lý"; trang thật đọc 09/12/2026, ô hiện với mọi loại sổ).
  if (code('legal') === 'cho-lay-so' || code('legal') === 'chua-co-so') {
    for (const box of document.querySelectorAll('#form-create-post input[name="legal_book_status"]')) {
      if (!box.checked) continue;
      box.checked = false;
      gl$()(box).trigger('change');
    }
    done.push('bookStatus:none');
  }
}
return { marks, done };

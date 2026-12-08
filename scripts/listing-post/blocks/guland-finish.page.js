// Sau khi gõ ô số: báo cho code của trang (trang nghe keyup / change để tính loại công trình gợi ý, giá / m²…), rồi chọn loại công trình (khách
// chọn riêng, không thì để trang tự chọn theo số tầng) và vị trí so với đường (khách chọn riêng / nhà mặt phố / theo độ rộng đường).
// __args[0] = values. Trả { ok, done } | { layoutChanged, field }.
const values = __args[0] || {};
const code = key => values[key] && values[key].code ? String(values[key].code) : '';
const $ = gl$();
const done = [];
$('#form-create-post [data-aka-post]').trigger('keyup').trigger('change');
await delay(300);
const type = document.querySelector('#form-create-post select[name="construction_type"]');
if (type && !type.disabled && glShown('#info-xay-dung') && type.closest('.d-none') === null) {
  if (code('constructionType')) { if (!glSet(type, code('constructionType'))) return { layoutChanged: true, field: 'constructionType' }; done.push('constructionType'); }
  else if (type.value) done.push('constructionType:auto');
}
const position = document.querySelector('#info-duong select[name="road_position"]');
if (position && !position.disabled && glShown('#info-duong')) {
  let pick = code('roadPosition') || code('roadPositionFront');
  const width = values.roadWidth ? Number(values.roadWidth.value) : NaN;
  if (!pick && Number.isFinite(width) && width > 0) {
    pick = width < 2.5 ? 'hem-nho-cut' : width < 3.5 ? 'hem-xe-may' : width < 5 ? 'hem-thong' : width < 7 ? 'hem-o-to-lon' : width < 10 ? 'hem-rat-lon' : 'mat-tien';
  }
  if (pick) { if (!glSet(position, pick)) return { layoutChanged: true, field: 'roadPosition' }; done.push('roadPosition:' + pick); }
}
return { ok: true, done };

// Hỏi Cafeland tiêu đề / mô tả của tin có tương đồng từ 70% với tin cùng loại trong cùng tỉnh không, bằng đúng lệnh trang gọi ở bước Nội dung
// (form.dataset.duplicateContentCheckUrl, chỉ kiểm, không lưu gì). Không chọn loại tin trên trang (chọn loại là trang tự lưu nháp): mã loại đọc từ
// nút loại (#listingType-<mã>, data-cat-id / data-type-id), mã tỉnh từ danh sách tỉnh của trang (/khu-vuc/tinh-thanh). __args[0] = values.
// Trả { clear: true } | { matches: [{ title, percent }] } | { unchecked: '<lý do>' }.
const values = __args[0] || {};
const code = values.category && values.category.code ? String(values.category.code) : '';
const title = norm(values.title && values.title.value);
const detail = String((values.description && values.description.value) || '').trim();
const form = cfId('propertyForm');
const url = form && form.dataset.duplicateContentCheckUrl;
const radio = code ? cfId('listingType-' + code) : null;
if (!form || !url || !radio) return { unchecked: !form || !url ? 'form' : 'category' };
const catId = Number(radio.dataset.catId || 0), typeId = Number(radio.dataset.typeId || 0);
if (!catId || !typeId) return { unchecked: 'category' };
// Trang chỉ kiểm khi tiêu đề từ 10 ký tự.
if (title.length < 10) return { clear: true };
let cityId = 0;
try {
  const res = await fetch('/khu-vuc/tinh-thanh', { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
  const json = res.ok ? await res.json() : null;
  const want = cfProvinceKey(values.province && values.province.value);
  const hit = (json && Array.isArray(json.data) ? json.data : []).find(item => cfPlace(item && item.name) === want);
  cityId = hit ? Number(hit.id) : 0;
} catch (error) { return { unchecked: 'province' }; }
if (!cityId) return { unchecked: 'province' };
const token = form.querySelector('[name="_token"]');
try {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-TOKEN': String(token && token.value || '') },
    body: JSON.stringify({ cat_id: catId, type_id: typeId, city_id: cityId, title, detail, listing_id: null }) });
  if (!res.ok) return { unchecked: 'http ' + res.status };
  const data = await res.json();
  const matches = (Array.isArray(data && data.matches) ? data.matches : [])
    .map(m => ({ title: norm(m && m.title).slice(0, 150), percent: Math.round(Number(m && m.title_percent) || 0) }));
  return matches.length ? { matches: matches.slice(0, 5) } : { clear: true };
} catch (error) {
  return { unchecked: String(error && error.message || error).slice(0, 80) };
}

// Bước 3: chọn ô chọn (số tầng, hướng, pháp lý, nội thất, đường / hẻm trước nhà) và đánh dấu ô số để block gõ (diện tích, giá, chiều rộng,
// chiều sâu, phòng ngủ, WC, số người tối đa, thời hạn thuê tối thiểu). Ô bị ẩn theo loại BĐS thì bỏ qua. Không có giá thì đánh dấu
// "Thương lượng". __args[0] = values.
// Trả { marks, done } | { layoutChanged, field }.
const values = __args[0] || {};
const val = key => values[key] && values[key].value != null ? values[key].value : null;
const code = key => values[key] && values[key].code ? String(values[key].code) : '';
// Ô chọn của trang có thể bị lớp giao diện riêng che (ô gốc ẩn): xét cả khung chứa.
const shown = id => { const el = cfId(id); return !!el && (visible(el) || (!!el.parentElement && visible(el.parentElement))); };
const done = [];
const marks = {};
// Diện tích: trang dùng "Diện tích đất" (nhà, đất) hoặc "Diện tích sử dụng" (căn hộ, văn phòng…) tuỳ loại; lấy ô đang hiện, ưu tiên ô bắt buộc.
const areaBoxes = ['landArea', 'floorArea'].map(cfId).filter(el => el && visible(el));
const areaBox = areaBoxes.find(el => el.required) || areaBoxes[0];
if (!areaBox) return { layoutChanged: true, field: 'area' };
marks.area = mark(areaBox, 'area');
const price = cfId('price');
if (!price) return { layoutChanged: true, field: 'price' };
const negotiable = cfId('negotiable');
if (val('price') != null) {
  if (negotiable && negotiable.checked) pointerClick(negotiable);
  marks.price = mark(price, 'price');
} else if (negotiable) {
  if (!negotiable.checked) pointerClick(negotiable);
  done.push('negotiable');
} else return { layoutChanged: true, field: 'price' };
for (const [key, id] of [['width', 'width'], ['length', 'depth'], ['bedrooms', 'bedrooms'], ['bathrooms', 'bathrooms']]) {
  const el = cfId(id);
  if (val(key) != null && el && visible(el)) marks[key] = mark(el, key);
}
// Ô bắt buộc riêng của tin cho thuê: Số người tối đa (Phòng trọ), Thời hạn thuê tối thiểu (Nhà phố, Nhà riêng, Biệt thự, Văn phòng; app ghi theo
// tháng nên chọn đơn vị Tháng).
for (const [key, id] of [['maxOccupants', 'maxOccupants'], ['minLeaseTerm', 'minimumLeaseTerm']]) {
  const el = cfId(id);
  if (val(key) != null && el && visible(el)) marks[key] = mark(el, key);
}
if (marks.minLeaseTerm && shown('minimumLeaseTermUnit') && !cfSelect('minimumLeaseTermUnit', 'month')) return { layoutChanged: true, field: 'minLeaseTermUnit' };
// Số tầng: ô chọn 1–50.
const floors = val('floors');
if (floors != null && shown('floors') && cfSelect('floors', String(Math.round(Number(floors))))) done.push('floors');
for (const [key, id] of [['direction', 'houseDirection'], ['legal', 'legal'], ['furniture', 'furniture']]) {
  if (code(key) && shown(id) && cfSelect(id, code(key))) done.push(key);
}
// Đường / hẻm trước nhà (m): 2–10 m theo số, rộng hơn theo khoảng của trang; dưới 2 m bỏ qua.
const road = Number(val('roadWidth'));
if (Number.isFinite(road) && road >= 2 && shown('roadWidth')) {
  const bucket = road <= 10 ? String(Math.floor(road)) : road <= 15 ? '11' : road <= 20 ? '12' : road <= 30 ? '13' : road <= 50 ? '14'
    : road <= 70 ? '15' : road <= 100 ? '16' : road <= 200 ? '17' : '18';
  if (cfSelect('roadWidth', bucket)) done.push('roadWidth');
}
return { marks, done };

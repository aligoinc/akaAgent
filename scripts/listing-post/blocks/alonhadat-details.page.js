// Loại tin, loại BĐS, cách tính giá, hướng, pháp lý, tin thường, ô cam kết; đánh dấu các ô block sẽ gõ chữ. __args[0] = values.
// Trả { marks, done, missing }.
const values = __args[0] || {};
const done = [], missing = [];
for (const [key, id] of [['deal', 'loaitin'], ['propertyType', 'loaibds'], ['priceUnit', 'cachtinh'], ['direction', 'huong'], ['legal', 'phaply']]) {
  const item = values[key];
  if (!item || !item.code) continue;
  const select = aloField(id);
  if (!select || !Array.from(select.options).some(o => o.value === item.code)) { missing.push(key); continue; }
  aloSet(select, item.code);
  done.push(key);
}
const normal = aloField('htd_tin_thuong');
if (!normal) missing.push('package'); else if (!normal.checked) { normal.click(); }
const agree = aloField('agree');
if (!agree) missing.push('agree'); else if (!agree.checked) agree.click();
const marks = {};
for (const [key, id] of [['title', 'tieude'], ['description', 'noidung'], ['area', 'dientich'], ['price', 'gia'], ['width', 'chieungang'],
  ['length', 'chieudai'], ['roadWidth', 'duongrong'], ['floors', 'solau'], ['bedrooms', 'sophongngu'], ['houseNumber', 'diachi']]) {
  const el = aloField(id);
  if (el) marks[key] = mark(el, key); else if (['title', 'description', 'area', 'price', 'houseNumber'].includes(key)) missing.push(key);
}
return { marks, done, missing };

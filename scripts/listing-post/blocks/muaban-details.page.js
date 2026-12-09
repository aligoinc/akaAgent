// Ô theo danh mục: kiểu BĐS, pháp lý, hướng (hộp chọn); số nhà, số tầng, diện tích, ngang, dài, giá (hoặc "Giá thỏa thuận"), phòng ngủ, WC,
// đường trước nhà (gõ, trang nhận khi rời ô); nội thất (bấm nhãn). Chỉ điền ô đang hiện. __args[0] = values, __args[1] = typed.
// Trả { ok, done } | { notInOptions, field, options } | { layoutChanged, field }.
const values = __args[0] || {};
const typed = __args[1] || {};
const v = key => values[key] && values[key].value != null ? norm(values[key].value) : '';
const done = [];
for (const [name, key] of [['property_subtype', 'subtype'], ['legal_id', 'legal'], ['direction_id', 'direction']]) {
  const wanted = v(key);
  if (!wanted || !mbBox(name)) continue;
  const picked = await mbPick(name, wanted, fold);
  if (picked.notFound) return { notInOptions: true, field: key, options: picked.options };
  if (!picked.ok) return picked.loadError ? { layoutChanged: true, field: key } : picked;
  done.push(key);
}
const map = { street_number: typed.houseNumber, floors: typed.floors, living_area: typed.livingArea, land_area: typed.landArea || typed.landAreaLand || typed.landAreaRent,
  width: typed.width, length: typed.length, price: typed.price, bedroom: typed.bedrooms, bathroom: typed.bathrooms, road_width: typed.roadWidth };
for (const [name, text] of Object.entries(map)) {
  if (text == null || String(text) === '') continue;
  const el = mbInput(name);
  if (!el) continue;
  mbFill(el, text);
  done.push(name);
  await delay(120);
}
const negotiable = document.getElementById('negotiable');
if (!typed.price && negotiable && !negotiable.checked) { pointerClick(document.querySelector('label[for="negotiable"]') || negotiable); done.push('negotiable'); }
if (typed.price && negotiable && negotiable.checked) pointerClick(document.querySelector('label[for="negotiable"]') || negotiable);
const furniture = v('furniture');
if (furniture) {
  const head = Array.from(mbForm().querySelectorAll('h5')).find(h => /nội thất/i.test(h.textContent));
  const label = head && head.parentElement ? Array.from(head.parentElement.querySelectorAll('label')).find(l => fold(l.textContent) === fold(furniture)) : null;
  if (head && !label) return { notInOptions: true, field: 'furniture', options: Array.from(head.parentElement.querySelectorAll('label')).map(l => norm(l.textContent)) };
  if (label) {
    const before = mbRecord().furnishing;
    pointerClick(label);
    await waitFor(() => mbRecord().furnishing && mbRecord().furnishing !== before ? true : null, 2000);
    done.push('furniture');
  }
}
return { ok: true, done };

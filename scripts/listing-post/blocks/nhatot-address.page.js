// Loại BĐS, nhu cầu, rồi hộp "Chọn địa chỉ": tỉnh, quận, phường (tên cũ, theo danh sách của trang). Đánh dấu ô "Tên đường" để block gõ.
// __args: [values]. Trả { marks: { street } } | { addressNotFound, field, options } (field = khoá ô của trang, options = tên trong danh sách của
// trang) | lỗi.
const values = __args[0] || {};
const v = key => values[key] && values[key].value != null && String(values[key].value) !== '' ? values[key] : null;
const category = v('category');
const want = v('want');
if (!category || !want) return { error: 'missing_category' };
const c = chip(category.value);
if (!c) return { layoutChanged: true, field: 'category' };
if (!chipActive(c)) { pointerClick(c); await delay(800); }
const w = await waitFor(() => chip(want.value), 4000);
if (!w) return { layoutChanged: true, field: 'want' };
if (!chipActive(w)) { pointerClick(w); await delay(800); }
const box = await waitFor(() => Array.from(document.querySelectorAll('textarea[placeholder="Chọn địa chỉ"]')).find(visible), 5000);
if (!box) return { layoutChanged: true, field: 'address' };
box.scrollIntoView({ block: 'center' });
box.click();
box.focus();
if (!await waitFor(() => addressModal(), 5000)) return { layoutChanged: true, field: 'address_modal' };
// Mỗi ô mở một danh sách con [data-clad="List Item"]; chọn xong trang dựng lại ô nên tìm lại ô theo nhãn ở mỗi bước.
async function level(labels, wanted, key) {
  const input = await waitFor(() => fieldByLabel(labels), 4000);
  if (!input) return { layoutChanged: true, field: key };
  // Hộp tự điền địa chỉ lần trước: ô đã đúng thì giữ; ô khác thì bấm nút xoá của ô (trang chỉ mở danh sách khi ô trống).
  if (input.value && bestMatch([input], el => el.value, wanted.value)) return null;
  if (input.value) {
    const clear = input.parentElement && input.parentElement.querySelector('button');
    if (clear) { pointerClick(clear); await waitFor(() => !input.value, 2000); await delay(300); }
  }
  input.click();
  input.focus();
  const items = await waitFor(() => { const list = Array.from(document.querySelectorAll('[data-clad="List Item"]')).filter(visible); return list.length ? list : null; }, 5000);
  if (!items) return { layoutChanged: true, field: key + '_list' };
  const item = bestMatch(items, el => norm(el.innerText), wanted.value);
  if (!item) return { addressNotFound: String(wanted.value), field: key, options: items.slice(0, 300).map(el => norm(el.innerText)).filter(Boolean) };
  pointerClick(item);
  await delay(700);
  return null;
}
if (!v('province') || !v('district') || !v('ward')) return { error: 'missing_address' };
for (const [labels, key] of [[['Tỉnh, thành phố'], 'province'], [['Quận, huyện, thị xã'], 'district'], [['Phường, xã, thị trấn'], 'ward']]) {
  const failed = await level(labels, v(key), key);
  if (failed) return failed;
}
const street = await waitFor(() => fieldByLabel(['Tên đường']), 4000);
if (!street) return { layoutChanged: true, field: 'street' };
const marks = { street: mark(street, 'street') };
const house = fieldByLabel(['Số nhà']);
if (house) marks.houseNumber = mark(house, 'houseNumber');
return { marks };

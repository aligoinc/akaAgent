// Địa điểm: tỉnh, quận (cũ), phường (cũ) bằng hộp chọn; trang tự gợi ý "Địa chỉ hiển thị mới" (phường sau sáp nhập, giữ gợi ý của trang); tên
// đường: gõ rồi bấm tên đường trong danh sách của quận (trùng tên); không có thì để trống (block ghi tên đường kèm số nhà). __args[0] = values.
// Trả { ok, address, streetChosen } | { addressNotFound, field, options } | { loadError } | { layoutChanged, field }. field = khoá ô của trang; options =
// tên trong danh sách của trang (cho khách chọn).
const values = __args[0] || {};
const v = key => values[key] && values[key].value != null ? norm(values[key].value) : '';
const steps = [['city_id', v('province'), mbProvinceKey, 'province'], ['district_id', v('district'), mbDistrictKey, 'district'], ['ward_id', v('oldWard'), mbPlace, 'oldWard']];
const chosen = [];
for (const [name, wanted, keyOf, siteKey] of steps) {
  if (!wanted) return { layoutChanged: true, field: name };
  const picked = await mbPick(name, wanted, keyOf);
  if (picked.loadError) return { loadError: 'danh sách ' + (name === 'city_id' ? 'tỉnh' : name === 'district_id' ? 'quận / huyện' : 'phường / xã') };
  if (picked.notFound) return { addressNotFound: wanted, field: siteKey, options: picked.options || [] };
  if (!picked.ok) return picked;
  chosen.push(picked.text);
}
// Phường mới do trang gợi ý (ô chọn sẵn): chờ trang ghi vào bản nháp.
await waitFor(() => mbRecord().merge_ward_id ? true : null, 4000);
const mergedEl = mbBox('merge_ward_id') ? mbBox('merge_ward_id').querySelector('.value') : null;
const merged = mergedEl ? norm(mergedEl.textContent) : '';
let streetChosen = false;
const street = v('street');
if (street) {
  const box = mbBox('street_id');
  const input = box && box.querySelector('input[type="text"]');
  if (!input) return { layoutChanged: true, field: 'street' };
  // Không bấm "Thêm tên đường": nút đó gửi tên đường mới lên danh bạ đường của Mua Bán (POST /listing/v1/streets/add, chờ duyệt).
  const options = () => Array.from(box.querySelectorAll('button')).filter(btn => visible(btn) && norm(btn.textContent) && !/thêm tên đường/i.test(btn.textContent));
  // Danh sách đường của quận tải sau khi chọn quận: ô trống thì trang hiện cả danh sách; chờ có mục (tối đa 8 giây) rồi mới gõ tên.
  input.focus();
  setNative(input, '');
  await waitFor(() => options().length ? true : null, 8000);
  setNative(input, street);
  const want = mbPlace(street);
  const pickBtn = await waitFor(() => options().find(btn => mbPlace(btn.textContent) === want) || null, 2500);
  if (pickBtn) pointerClick(pickBtn); else setNative(input, '');
  await delay(300);
  input.dispatchEvent(new FocusEvent('blur'));
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  if (pickBtn) streetChosen = !!(await waitFor(() => mbRecord().street_id ? true : null, 3000));
}
return { ok: true, address: chosen.concat(street ? [street] : []).join(', '), merged, streetChosen };

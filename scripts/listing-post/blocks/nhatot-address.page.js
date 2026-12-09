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
// Bấm ô mở hộp "Chọn địa chỉ" (hoặc thẳng danh sách từng cấp khi trang nhớ địa chỉ lần trước). Cú bấm lúc trang còn dựng lại sau khi đổi loại BĐS
// có thể mất (app thật 09/12/2026: tin đất báo không mở được hộp, chạy tay lại thì mở): chưa thấy hộp thì bấm lại, tối đa 3 lần.
function openStepDrawer() {
  return Array.from(document.querySelectorAll('[data-clad="Drawer"]')).find(d => visible(d) && d.querySelector('[data-clad="List Item"]')
    && /^chon (tinh|quan|phuong)/.test(fold(String(d.innerText || '').split('\n')[0]))) || null;
}
let opened = null;
for (let attempt = 0; attempt < 3 && !opened; attempt++) {
  const target = Array.from(document.querySelectorAll('textarea[placeholder="Chọn địa chỉ"]')).find(visible) || box;
  // Cửa sổ chạy ngầm không có tiêu điểm nên focus() không phát sự kiện; hộp mở theo onFocus của React (nghe focusin): phát tay như level().
  // Thiếu bước này thì chạy thật trong app hỏng 2 / 2 lần (09/12/2026), còn chạy qua công cụ gỡ lỗi thì qua (bấm vẫn mở được).
  target.scrollIntoView({ block: 'center' });
  pointerClick(target);
  target.focus();
  target.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
  target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  opened = await waitFor(() => addressModal() || openStepDrawer(), attempt === 0 ? 3000 : 4000);
}
if (!opened) return { layoutChanged: true, field: 'address_modal' };
// Mỗi ô mở một danh sách con [data-clad="List Item"]; chọn xong trang dựng lại ô nên tìm lại ô theo nhãn ở mỗi bước. Hộp đã tự điền tỉnh / quận
// của lần trước thì ô còn lại mở danh sách thả xuống `ul#search-input-listbox li[role="menuitem"]` (trang thật 09/12/2026): nhận cả hai kiểu.
function levelItems(input) {
  const list = Array.from(document.querySelectorAll('[data-clad="List Item"]')).filter(visible);
  if (list.length) return list;
  const combo = input.closest('[role="combobox"]');
  const id = combo && combo.getAttribute('aria-controls');
  const box = (id && document.getElementById(id)) || nearestListbox(input);
  if (!box || !visible(box)) return null;
  const menu = Array.from(box.querySelectorAll('li[role="menuitem"]')).filter(visible);
  return menu.length ? menu : null;
}
// Hộp có thể mở thẳng danh sách từng bước ("Chọn tỉnh/thành phố", "Chọn quận/huyện", "Chọn phường/xã") thay cho form có nhãn (trang thật
// 09/12/2026, khi trang nhớ một phần địa chỉ lần trước): danh sách đang mở đúng cấp thì chọn luôn trong đó.
const STEP_HEAD = { province: /^chon tinh/, district: /^chon quan/, ward: /^chon phuong/ };
function stepList(key) {
  const drawer = Array.from(document.querySelectorAll('[data-clad="Drawer"]')).find(d => visible(d) && d.querySelector('[data-clad="List Item"]'));
  if (!drawer) return null;
  const head = fold(String(drawer.innerText || '').split('\n')[0]);
  if (!STEP_HEAD[key].test(head)) return null;
  const list = Array.from(drawer.querySelectorAll('[data-clad="List Item"]')).filter(visible);
  return list.length ? list : null;
}
async function level(labels, wanted, key) {
  let input = null;
  let items = null;
  await waitFor(() => (items = stepList(key)) || (input = fieldByLabel(labels)), 4000);
  if (!items) {
    if (!input) return { layoutChanged: true, field: key };
    // Hộp tự điền địa chỉ lần trước: ô đã đúng thì giữ; ô khác thì bấm nút xoá của ô (trang chỉ mở danh sách khi ô trống).
    if (input.value && bestMatch([input], el => el.value, wanted.value)) return null;
    if (input.value) {
      const clear = input.parentElement && input.parentElement.querySelector('button');
      if (clear) { pointerClick(clear); await waitFor(() => !input.value, 2000); await delay(300); }
    }
    // Cửa sổ chạy ngầm không có tiêu điểm (document.hasFocus() false) nên focus() không phát sự kiện; danh sách mở theo onFocus của React
    // (nghe focusin): phát tay như pickList. Thiếu bước này thì ô quận / phường không mở khi hộp đã tự điền tỉnh lần trước (trang thật 09/12/2026).
    input.click();
    input.focus();
    input.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    items = await waitFor(() => stepList(key) || levelItems(input), 5000);
    if (!items) return { layoutChanged: true, field: key + '_list' };
  }
  // Danh sách vừa mở còn chạy hiệu ứng: bấm ngay thì trang bỏ qua cú bấm (trang thật 09/12/2026). Chờ rồi đọc lại danh sách.
  await delay(500);
  items = stepList(key) || items;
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

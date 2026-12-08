// Hàm riêng của form đăng tin Nhà Tốt (chotot.com/dang-tin), ghép sau post-common.page.js.
// Ô của form là input / textarea có <label> anh em mang tên ô; danh sách thả xuống mở bằng focus (bấm không mở), mục là li[role=menuitem]
// trong ul[role=listbox] gắn ở cuối trang (danh sách cũ còn nằm lại, chọn danh sách nằm sát ô).
function fieldByLabel(labels) {
  const wanted = labels.map(fold);
  const found = Array.from(document.querySelectorAll('label')).filter(l => visible(l) && wanted.includes(fold(norm(l.textContent).replace(/\*/g, ''))));
  for (let i = found.length - 1; i >= 0; i--) {
    const input = found[i].parentElement && found[i].parentElement.querySelector('input, textarea');
    if (input) return input;
  }
  return null;
}
function chip(text) {
  return Array.from(document.querySelectorAll('button[data-clad="Chip"]')).find(b => visible(b) && fold(b.textContent) === fold(text)) || null;
}
function chipActive(btn) { return !!btn && /\bactive\b/.test(btn.className); }
function nearestListbox(input) {
  const r = input.getBoundingClientRect();
  const boxes = Array.from(document.querySelectorAll('ul[role="listbox"]')).filter(visible);
  let best = null;
  let bestDist = Infinity;
  for (const box of boxes) {
    const b = box.getBoundingClientRect();
    const dist = Math.abs(b.top - r.bottom) + Math.abs(b.left - r.left);
    if (dist < bestDist) { best = box; bestDist = dist; }
  }
  return best && bestDist < 120 ? best : null;
}
// Chọn trong danh sách thả xuống của một ô (focus để mở, bấm mục, rời ô). Trả 'ok' | 'no_input' | 'no_menu' | 'not_found'.
async function pickList(input, wanted, opts) {
  if (!input) return 'no_input';
  input.scrollIntoView({ block: 'center' });
  if (opts && opts.clear && input.value) { setNative(input, ''); await delay(250); }
  input.focus();
  const box = await waitFor(() => nearestListbox(input), 3000);
  if (!box) { input.blur(); return 'no_menu'; }
  const items = Array.from(box.querySelectorAll('li[role="menuitem"]')).filter(visible);
  const label = item => norm(item.innerText || item.textContent);
  let item = bestMatch(items, label, String(wanted));
  if (!item && opts && opts.number != null) {
    const n = Number(opts.number);
    item = items.find(li => Number(label(li).replace(/\D/g, '')) === n && !/hơn/i.test(label(li)))
      || (n > 10 ? items.find(li => /nhiều hơn/i.test(label(li))) : null);
  }
  if (!item) { input.blur(); return 'not_found'; }
  pointerClick(item);
  await delay(300);
  input.blur();
  await delay(150);
  return 'ok';
}
function addressModal() {
  return Array.from(document.querySelectorAll('[data-clad="Drawer"], [role="dialog"], [class*="modal"], [class*="Modal"]')).find(el => visible(el) && /Chọn địa chỉ/.test(norm(el.innerText).slice(0, 200))) || null;
}

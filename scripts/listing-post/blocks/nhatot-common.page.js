// Hàm riêng của form đăng tin Nhà Tốt (chotot.com/dang-tin), ghép sau post-common.page.js.
// Ô của form là input / textarea có <label> anh em mang tên ô; danh sách thả xuống mở bằng focus (bấm không mở), mục là li[role=menuitem]
// trong ul[role=listbox] gắn ở cuối trang (danh sách cũ còn nằm lại, chọn danh sách nằm sát ô).
// labels xếp theo thứ tự ưu tiên: trang có cả "Diện tích đất" lẫn "Diện tích sử dụng" thì lấy đúng ô đứng trước trong danh sách, không theo
// thứ tự trên trang. Cùng một nhãn xuất hiện nhiều lần (hộp địa chỉ mở chồng lên form) thì lấy ô đứng sau cùng.
function fieldByLabel(labels) {
  const all = Array.from(document.querySelectorAll('label')).filter(visible);
  for (const wanted of labels.map(fold)) {
    const found = all.filter(l => fold(norm(l.textContent).replace(/\*/g, '')) === wanted);
    for (let i = found.length - 1; i >= 0; i--) {
      const input = found[i].parentElement && found[i].parentElement.querySelector('input, textarea');
      if (input) return input;
    }
  }
  return null;
}
// Lỗi đỏ dưới ô của form (trang báo khi bấm "Đăng tin", form không gửi): đoạn chữ trong khung ô (id ..._container) tô đỏ. Lớp CSS của trang là mã băm.
function fieldErrors() {
  const out = [];
  for (const p of document.querySelectorAll('[id$="_container"] p')) {
    if (!visible(p)) continue;
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(p).color || '');
    const text = norm(p.innerText || p.textContent);
    if (!m || Number(m[1]) < 180 || Number(m[2]) > 120 || text.length < 4) continue;
    const box = p.closest('[id$="_container"]');
    const label = box && box.querySelector('label');
    out.push(((label ? norm(label.textContent).replace(/\*/g, '').trim() + ': ' : '') + text).slice(0, 200));
  }
  return Array.from(new Set(out)).slice(0, 8);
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
// Rời ô (đóng danh sách): cửa sổ ẩn cũng không phát blur, phát tay để danh sách cũ không còn hiện cạnh ô kế tiếp.
function leave(input) {
  input.blur();
  input.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
}
async function pickList(input, wanted, opts) {
  if (!input) return 'no_input';
  input.scrollIntoView({ block: 'center' });
  if (opts && opts.clear && input.value) { setNative(input, ''); await delay(250); }
  // Cửa sổ chạy ẩn của app không phát sự kiện focus khi gọi focus(): phát tay (focus + focusin cho React), chưa mở thì bấm vào ô.
  input.focus();
  input.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
  input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  let box = await waitFor(() => nearestListbox(input), 1500);
  if (!box) { pointerClick(input); box = await waitFor(() => nearestListbox(input), 2000); }
  if (!box) { leave(input); return 'no_menu'; }
  const items = Array.from(box.querySelectorAll('li[role="menuitem"]')).filter(visible);
  const label = item => norm(item.innerText || item.textContent);
  let item = bestMatch(items, label, String(wanted));
  if (!item && opts && opts.number != null) {
    const n = Number(opts.number);
    item = items.find(li => Number(label(li).replace(/\D/g, '')) === n && !/hơn/i.test(label(li)))
      || (n > 10 ? items.find(li => /nhiều hơn/i.test(label(li))) : null);
  }
  if (!item) { leave(input); return 'not_found'; }
  pointerClick(item);
  await delay(300);
  leave(input);
  await delay(150);
  return 'ok';
}
function addressModal() {
  return Array.from(document.querySelectorAll('[data-clad="Drawer"], [role="dialog"], [class*="modal"], [class*="Modal"]')).find(el => visible(el) && /Chọn địa chỉ/.test(norm(el.innerText).slice(0, 200))) || null;
}

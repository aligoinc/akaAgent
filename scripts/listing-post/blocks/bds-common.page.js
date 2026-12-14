// Hàm chạy TRONG TRANG cho script trang batdongsan (bds-*.page.js), ghép sau post-common.page.js (bộ sinh nối chuỗi).
const q = sel => Array.from(document.querySelectorAll(sel)).find(visible) || null;
const inputOf = el => !el ? null : (el.matches('input, textarea') ? el : el.querySelector('input, textarea'));

// Đóng mọi danh sách đang mở (danh sách của trang không tự đóng sau khi chọn).
function closeMenus() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const head = q('.modal.show .modal-title') || q('.modal.show h3') || q('.modal.show h2') || q('.modal.show h1');
  if (head) pointerClick(head);
}
async function openMenu(input) {
  const toggle = input.closest('.dropdown-toggle') || input.closest('[aria-haspopup]') || input.parentElement;
  const id = toggle && toggle.id;
  const menuOf = () => {
    if (id) {
      const m = document.querySelector('.dropdown-menu[aria-labelledby="' + CSS.escape(id) + '"]');
      if (m) return m;
    }
    const near = toggle && toggle.parentElement && toggle.parentElement.querySelector('.dropdown-menu');
    return near || null;
  };
  for (let i = 0; i < 3; i++) {
    const m = menuOf();
    if (m && m.classList.contains('show')) return m;
    pointerClick(input);
    await delay(450);
  }
  const m = menuOf();
  return m && m.classList.contains('show') ? m : null;
}
// Chọn trong danh sách thả xuống của trang (mục [data-rr-ui-dropdown-item] có nút chọn; bấm nút chọn, bấm mục không ăn).
// Danh sách của ô vừa chọn không thấy mục khớp (để báo khách chọn trong danh sách của trang).
let pickMissOptions = [];
async function pick(input, wanted, opts) {
  if (!input) return 'no_input';
  closeMenus();
  await delay(150);
  const menu = await openMenu(input);
  if (!menu) return 'no_menu';
  // Trang vẽ lại danh sách khi tải xong: phần tử menu cũ bị thay thì đọc menu đang mở.
  const live = () => menu.isConnected ? menu : (document.querySelector('.dropdown-menu.show') || menu);
  const items = () => Array.from(live().querySelectorAll('[data-rr-ui-dropdown-item]'));
  const label = item => norm(item.innerText || item.textContent);
  const radio = item => item.querySelector('input[type="radio"], input[type="checkbox"]');
  const byCode = () => wanted.code != null ? items().find(item => { const r = radio(item); return r && String(r.value) === String(wanted.code); }) : null;
  // Danh sách có thể còn đang tải (đổi tỉnh xong trang mới tải quận: trang thật 09/12/2026 có lần báo không có "Quận Cầu Giấy", chạy lại thì có):
  // chưa thấy thì đợi tối đa 3 giây rồi mới kết luận.
  const match = () => byCode() || bestMatch(items(), label, wanted.value);
  let item = match() || await waitFor(match, 3000, 250);
  // Danh sách đầy đủ lúc vừa mở (trước khi gõ tìm): xoá ô tìm xong trang vẽ lại danh sách dần, đọc ngay thì thiếu (trang thật 09/12/2026: 4 / 10 phường).
  const initial = items().map(label).filter(Boolean);
  const search = menu.querySelector('input[placeholder="Tìm kiếm"]');
  if (!item && search && opts && opts.search) {
    setNative(search, place(wanted.value) || String(wanted.value));
    await delay(600);
    item = match() || await waitFor(match, 2000, 250);
    if (!item) { setNative(search, ''); await delay(300); }
  }
  if (!item) {
    const now = items().map(label).filter(Boolean);
    pickMissOptions = (initial.length >= now.length ? initial : now).slice(0, 300);
    closeMenus();
    return 'not_found';
  }
  const target = radio(item) || item;
  pointerClick(target);
  await delay(350);
  closeMenus();
  await delay(200);
  return 'ok';
}
// Ô đếm (số phòng ngủ, phòng tắm, số tầng): bấm cộng / trừ tới đúng số. Trả 'ok' | lý do.
async function counter(sel, value) {
  const box = q(sel);
  if (!box) return 'no_input';
  const target = Math.max(0, Math.min(50, Math.round(Number(value) || 0)));
  const read = () => { const p = box.querySelector('p.text-center') || box.querySelector('p'); return p ? Number(norm(p.innerText).replace(/\D/g, '')) || 0 : 0; };
  const plus = () => { const icon = box.querySelector('.hui-svgicon--plus-2-o'); return icon ? (icon.closest('button, [role="button"], span, div') || icon) : null; };
  const minus = () => { const icon = box.querySelector('[class*="hui-svgicon--minus"]'); return icon ? (icon.closest('button, [role="button"], span, div') || icon) : null; };
  for (let i = 0; i < 60 && read() !== target; i++) {
    const btn = read() < target ? plus() : minus();
    if (!btn) return 'no_button';
    pointerClick(btn);
    await delay(120);
  }
  return read() === target ? 'ok' : 'mismatch';
}

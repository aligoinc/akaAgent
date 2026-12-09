// Chọn danh mục: Bất động sản → Mua bán / Cho thuê → mục (Nhà, Căn hộ…). Đổi danh mục thì trang xoá các ô phía sau: chọn trước mọi ô khác.
// __args[0] = chữ cấp 2 ("Mua bán" / "Cho thuê"), __args[1] = chữ cấp 3. Trả { ok, path } | { notFound, level, options } | { layoutChanged }.
const path = [norm('Bất động sản'), norm(__args[0]), norm(__args[1])];
const current = Array.from((mbForm() || document).querySelectorAll('.value')).map(el => norm(el.textContent)).find(t => / \/ /.test(t)) || '';
if (current && fold(current) === fold(path.join(' / '))) return { ok: true, path: current, kept: true };
let modal = mbModal();
if (!modal || !/danh muc dang tin/.test(fold((modal.querySelector('h3') || {}).textContent))) {
  await mbCloseModal();
  const label = Array.from(mbForm().querySelectorAll('label')).find(el => /chuyên mục/i.test(el.textContent));
  const opener = label && label.parentElement && (label.parentElement.querySelector('.value, button, span') || label);
  if (opener) pointerClick(opener);
  modal = await waitFor(() => mbModal(), 4000);
  if (!modal) {
    const any = Array.from(mbForm().querySelectorAll('.value')).find(el => / \/ /.test(el.textContent));
    if (any) { pointerClick(any.parentElement || any); modal = await waitFor(() => mbModal(), 4000); }
  }
  if (!modal) return { layoutChanged: true, field: 'category' };
}
// Lùi về cấp đầu (nút trước tiêu đề h3).
for (let i = 0; i < 4; i++) {
  const items = mbItems(modal).map(p => fold(p.textContent));
  if (items.includes(fold(path[0]))) break;
  const back = modal.querySelector('h3') && modal.querySelector('h3').previousElementSibling;
  if (!back || back.tagName !== 'BUTTON') break;
  pointerClick(back);
  await delay(600);
  modal = mbModal() || modal;
}
for (let level = 0; level < path.length; level++) {
  const want = fold(path[level]);
  const item = await waitFor(() => { const m = mbModal(); return m ? mbItems(m).find(p => fold(p.textContent) === want) || null : null; }, 5000);
  if (!item) {
    const m = mbModal();
    const options = m ? mbItems(m).map(p => norm(p.textContent)).slice(0, 20) : [];
    await mbCloseModal();
    return { notFound: true, level, options };
  }
  pointerClick(item.parentElement);
  await delay(500);
}
const done = await waitFor(() => !mbModal() ? (Array.from(mbForm().querySelectorAll('.value')).map(el => norm(el.textContent)).find(t => / \/ /.test(t)) || '') : null, 5000);
if (!done || fold(done) !== fold(path.join(' / '))) return { layoutChanged: true, field: 'category', path: done || '' };
return { ok: true, path: done };

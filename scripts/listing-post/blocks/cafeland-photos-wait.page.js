// Chờ trang tải xong đủ ảnh (mỗi ảnh có mã của máy chủ), rồi gán nhóm: ảnh đầu là ảnh đại diện, các ảnh sau "Hình ảnh chung".
// __args[0] = số ảnh. Trả { count, roles } | { errors } | { pending }.
const want = Number(__args[0]) || 0;
const items = Array.from(document.querySelectorAll('#previewGrid .cl-preview-item'));
const failed = items.filter(it => /is-error|is-failed|upload-error/.test(it.className));
const err = cfId('stepError');
const stepText = err && err.classList.contains('is-visible') ? norm((err.querySelector('span') || err).innerText) : '';
if (failed.length || (stepText && /ảnh|image/i.test(stepText) && items.length < want)) {
  return { errors: [stepText || ('Trang không nhận ' + failed.length + ' ảnh')], count: items.length };
}
const ready = items.filter(it => it.dataset.token && !/is-uploading/.test(it.className));
if (ready.length < want) return { pending: true, count: ready.length };
// Gán nhóm (trang bắt mọi ảnh bất động sản có nhóm trước khi sang bước sau).
const loose = items.filter((it, index) => it.dataset.role === 'unassigned' || (index > 0 && it.dataset.role === 'cover' && it.dataset.isCover !== '1'));
if (loose.length) {
  const bulk = cfId('bulkImageRoleSelect'), apply = cfId('applyBulkImageRole');
  // Nhóm "Hình ảnh chung" có ở mọi loại BĐS nhưng mã khác nhau theo loại (plan; văn phòng office_amenities; kho, xưởng warehouse_common_area;
  // đọc 09/12/2026): chọn theo tên.
  const general = bulk ? Array.from(bulk.options).find(o => o.value && fold(o.text) === 'hinh anh chung') || Array.from(bulk.options).find(o => o.value === 'plan') : null;
  if (!bulk || !apply || !general) return { errors: ['Không gán được nhóm cho ảnh'], count: items.length };
  if (window.__akaRoleAt && Date.now() - window.__akaRoleAt < 1500) return { pending: true, count: ready.length };
  window.__akaRoleAt = Date.now();
  for (const it of loose) { const box = it.querySelector('.cl-preview-select'); if (box && !box.checked) box.click(); }
  bulk.value = general.value;
  bulk.dispatchEvent(new Event('change', { bubbles: true }));
  await delay(150);
  apply.click();
  return { pending: true, count: ready.length, assigning: loose.length };
}
return { count: items.length, roles: items.map(it => it.dataset.role) };

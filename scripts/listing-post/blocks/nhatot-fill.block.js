// Nhà Tốt: mở trang đăng tin, điền loại BĐS, nhu cầu, địa chỉ, đặc điểm, tiêu đề, giá, mô tả, "Bạn là", tải ảnh. Không bấm "Đăng tin".
// input: values (khoá ô của trang → { value }), typed (khoá → chữ cần gõ), poster ("Cá nhân" / "Môi giới"), paths (ảnh), waitMs.
// Trả { ready: true, address, done, skipped, count } | { loginRequired } | { challenge } | { layoutChanged, field } | { addressNotFound } | { errors }.
const waitMs = Number(input.waitMs) || 30000;
const typed = input.typed || {};
const values = input.values || {};
const paths = Array.isArray(input.paths) ? input.paths.map(String) : [];
await page.open('https://www.chotot.com/dang-tin?category_group=1', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true, title: ready.title } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form', title: ready.title || ready.url };
const addr = await page.evaluate(__PAGE_ADDRESS__, values);
if (!addr || !addr.marks) return addr || { layoutChanged: true, field: 'address' };
const street = values.street && values.street.value ? String(values.street.value) : '';
if (street) {
  await typeInto(addr.marks.street, street.replace(/^(đường|phố)\s+/i, ''));
  const picked = await evaluateReady(__PAGE_STREET__, 8000, street);
  if (picked.street !== 'ok' && picked.street !== 'added') return { addressNotFound: street, field: 'street', options: picked.options || [] };
}
if (addr.marks.houseNumber && typed.houseNumber) await typeInto(addr.marks.houseNumber, typed.houseNumber);
const closed = await page.evaluate(__PAGE_ADDRESS_DONE__);
if (!closed || !closed.address) return closed || { layoutChanged: true, field: 'address_close' };
const details = await page.evaluate(__PAGE_DETAILS__, values, String(input.poster || ''));
if (!details || !details.marks) return details || { layoutChanged: true, field: 'details' };
if (details.missing && details.missing.length) return { layoutChanged: true, field: details.missing[0], done: details.done };
for (const key of ['area', 'areaOther', 'width', 'length', 'floors', 'title', 'price', 'description']) {
  const selector = details.marks[key];
  if (!selector || typed[key] == null || String(typed[key]) === '') continue;
  const back = await typeInto(selector, typed[key]);
  if (back === null) return { layoutChanged: true, field: key };
}
if (paths.length) {
  const box = await page.evaluate(__PAGE_PHOTOS__);
  if (!box || !box.selector) return box || { layoutChanged: true, field: 'photos' };
  if (!box.count) await page.uploadFile(box.selector, paths);
  const uploaded = await evaluateReady(__PAGE_PHOTOS_WAIT__, Math.max(waitMs, 15000 + paths.length * 8000), paths.length);
  if (uploaded.errors) return { errors: uploaded.errors, count: uploaded.count };
  if ((uploaded.count || 0) < paths.length) return { errors: ['Trang mới nhận ' + (uploaded.count || 0) + '/' + paths.length + ' ảnh'], count: uploaded.count || 0 };
}
const check = await page.evaluate(__PAGE_CHECK__);
if (check && check.errors && check.errors.length) return { errors: check.errors, done: details.done };
return { ready: true, address: closed.address, done: details.done, skipped: details.skipped, count: paths.length };

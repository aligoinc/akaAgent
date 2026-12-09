// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Nhà Tốt, kiểm đăng nhập, chọn loại BĐS, nhu cầu,
// địa chỉ, tên đường như lúc đăng rồi dừng. Không điền phần sau, không bấm "Đăng tin", không bấm "Thêm tên đường".
// input: values (khoá ô của trang → { value }), waitMs.
// Trả { ok, checked } | { loginRequired } | { challenge } | { addressNotFound, field, options } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
await page.open('https://www.chotot.com/dang-tin?category_group=1', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
const addr = await page.evaluate(__PAGE_ADDRESS__, values);
if (!addr || !addr.marks) return addr || { layoutChanged: true, field: 'address' };
const street = values.street && values.street.value ? String(values.street.value) : '';
if (street) {
  await typeInto(addr.marks.street, street.replace(/^(đường|phố)\s+/i, ''));
  const picked = await evaluateReady(__PAGE_STREET__, 8000, street, { noAdd: true });
  if (picked.street !== 'ok' && picked.street !== 'added') return { addressNotFound: street, field: 'street', options: picked.options || [] };
}
return { ok: true, checked: ['address'] };

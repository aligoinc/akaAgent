// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Mua Bán, kiểm đăng nhập + liên hệ của tài khoản,
// chọn danh mục và địa điểm như lúc đăng rồi dừng. Không bấm "Tiếp tục" (bấm là trang tạo tin), không bấm "Thêm tên đường".
// input: values (khoá ô của trang → { value, code }), waitMs.
// Trả { ok, checked } | { loginRequired } | { challenge } | { contactMissing } | { addressNotFound, field, options } | { loadError } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
await page.open('https://muaban.net/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) {
  if (ready.challenge) return { challenge: true };
  if (ready.loginRequired) return { loginRequired: true };
  if (ready.contactMissing) return { contactMissing: true };
  return { layoutChanged: true, field: 'form' };
}
const dealText = values.deal ? String(values.deal.value) : '';
const categoryText = values.category ? String(values.category.value) : '';
if (!dealText || !categoryText) return { layoutChanged: true, field: 'category' };
const category = await page.evaluate(__PAGE_CATEGORY__, dealText, categoryText);
if (!category || !category.ok) return category || { layoutChanged: true, field: 'category' };
const addr = await page.evaluate(__PAGE_ADDRESS__, values);
if (!addr || !addr.ok) return addr || { layoutChanged: true, field: 'address' };
return { ok: true, checked: ['contact', 'address'] };

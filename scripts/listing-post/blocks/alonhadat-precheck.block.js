// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Alonhadat, kiểm đăng nhập + tên / SĐT liên hệ
// của tài khoản, chọn địa chỉ (tỉnh, quận, phường, đường, dự án) theo danh sách của trang rồi dừng. Không điền phần sau, không bấm "Đăng tin" /
// "Lưu nháp". Hết lượt đăng (tài khoản chưa chứng thực chỉ đăng được 2 tin) không chặn lưu, chỉ báo (quota): lúc đăng tin chờ tới khi trang cho đăng.
// input: values (khoá ô của trang → { value, code }), waitMs.
// Trả { ok, checked, quota? } | { loginRequired } | { challenge } | { contactMissing } | { addressNotFound, field, options } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
await page.open('https://alonhadat.com.vn/dang-tin-nha-dat.html', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
if (ready.contactMissing) return { contactMissing: true };
const addr = await page.evaluate(__PAGE_ADDRESS__, input.values || {});
if (!addr || !addr.ok) return addr || { layoutChanged: true, field: 'address' };
// Trang chỉ có một câu khi không cho đăng (code trang 09/12/2026, lệnh 14 khác 1): "chưa được chứng thực, chỉ đăng được 2 tin".
if (!ready.quota) return { ok: true, checked: ['contact', 'address'] };
return { ok: true, checked: ['contact', 'address'], quota: 'tài khoản chưa được chứng thực chỉ đăng được 2 tin' };

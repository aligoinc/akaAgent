// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Cafeland, kiểm đăng nhập + tên / SĐT liên hệ
// của tài khoản rồi dừng. Không chọn loại tin (trang tự lưu nháp ngay khi chọn loại), nên không kiểm địa chỉ ở đây.
// input: values, waitMs. Trả { ok, checked } | { loginRequired } | { challenge } | { contactMissing } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
const rent = !!(values.deal && values.deal.code === 'rent');
await page.open(rent ? 'https://id.cafeland.vn/tai-khoan/dang-tin/cho-thue' : 'https://id.cafeland.vn/tai-khoan/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs, rent);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
if (ready.contactMissing) return { contactMissing: true };
return { ok: true, checked: ['contact'] };

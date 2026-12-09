// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang Tạo tin đăng bằng tài khoản Batdongsan, kiểm đăng nhập, chọn nhu cầu +
// địa chỉ như lúc đăng rồi dừng. Không điền phần sau, không bấm "Tiếp tục" (trang chỉ lưu nháp khi bấm "Tiếp tục").
// input: values (khoá ô của trang → { value, code? }), waitMs.
// Trả { ok, checked } | { loginRequired } | { challenge } | { addressNotFound, field, options } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
await page.open('https://batdongsan.com.vn/nguoi-ban/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
const filled = await page.evaluate(__PAGE_FILL__, input.values || {}, { addressOnly: true });
if (!filled || !filled.addressOk) return filled && (filled.addressNotFound !== undefined || filled.layoutChanged) ? filled : { layoutChanged: true, field: 'address' };
return { ok: true, checked: ['address'] };

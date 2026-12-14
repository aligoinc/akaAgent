// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang ký gửi bằng tài khoản Guland, kiểm đăng nhập + SĐT liên hệ của tài khoản,
// chọn nhu cầu, loại, vị trí và đường như lúc đăng rồi dừng. Không điền phần sau, không bấm "Đăng bán ngay" (trang không tự lưu nháp).
// input: values (khoá ô của trang → { value, code }), poster (nhãn "Bạn là"), waitMs.
// Trả { ok, checked } | { loginRequired } | { challenge } | { contactMissing } | { addressNotFound, field, options } | { streetNotInList, field, options } |
// { loadError } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
await page.open('https://guland.vn/ky-gui', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
if (ready.contactMissing) return { contactMissing: true };
const basics = await page.evaluate(__PAGE_BASICS__, values, input.poster || '');
if (!basics || !basics.ok) return basics || { layoutChanged: true, field: 'basics' };
const addr = await evaluateReady(__PAGE_ADDRESS__, 60000, values);
if (!addr.ok) return addr.timedOut ? { layoutChanged: true, field: 'address' } : addr;
return { ok: true, checked: ['contact', 'address'] };

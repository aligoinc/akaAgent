// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Cafeland, kiểm đăng nhập + tên / SĐT liên hệ
// của tài khoản, hỏi trang tiêu đề / mô tả có tương đồng từ 70% với tin cùng loại trong tỉnh không (trang chặn ở bước Nội dung) rồi dừng. Không chọn
// loại tin (trang tự lưu nháp ngay khi chọn loại), nên không kiểm địa chỉ ở đây.
// input: values, waitMs. Trả { ok, checked } | { duplicate: [{ title, percent }] } | { loginRequired } | { challenge } | { contactMissing } |
// { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
const rent = !!(values.deal && values.deal.code === 'rent');
await page.open(rent ? 'https://id.cafeland.vn/tai-khoan/dang-tin/cho-thue' : 'https://id.cafeland.vn/tai-khoan/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs, rent);
if (!ready.ready) return ready.challenge ? { challenge: true } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form' };
if (ready.contactMissing) return { contactMissing: true };
// Tin trùng: trang không cho qua bước Nội dung; không hỏi được (lỗi mạng, trang đổi) thì không chặn, lúc đăng trang vẫn kiểm.
if (values.title && values.category) {
  const dup = await page.evaluate(__PAGE_DUP__, values);
  if (dup && Array.isArray(dup.matches) && dup.matches.length) return { duplicate: dup.matches };
  if (dup && dup.clear) return { ok: true, checked: ['contact', 'duplicate'] };
}
return { ok: true, checked: ['contact'] };

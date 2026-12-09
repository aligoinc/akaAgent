// Kiểm trên trang lúc khách soạn tin (form của app, trước khi lưu): mở trang đăng tin bằng tài khoản Mua Bán, kiểm đăng nhập + liên hệ của tài khoản,
// chọn danh mục và địa điểm như lúc đăng rồi dừng. Không bấm "Tiếp tục" (bấm là trang tạo tin), không bấm "Thêm tên đường"; nháp trên trình duyệt
// của tài khoản trả về như trước khi kiểm.
// input: values (khoá ô của trang → { value, code }), waitMs.
// Trả { ok, checked } | { loginRequired } | { challenge } | { contactMissing } | { addressNotFound, field, options } | { loadError } | { layoutChanged, field }.
const waitMs = Number(input.waitMs) || 30000;
const values = input.values || {};
await page.open('https://muaban.net/dang-tin', waitMs);
// Trang lưu nội dung đang nhập vào localStorage "mbn_posting_classified" của tài khoản ngay khi chọn danh mục / địa điểm, lần mở trang sau hỏi
// "khôi phục" (trang thật 09/12/2026); bước kiểm còn bấm "Đăng tin mới" khi trang đang hỏi khôi phục nháp của khách. Ghi lại nháp trước khi làm gì,
// xong thì trả về đúng như cũ (không có thì xoá) để không để lại gì trên tài khoản.
const DRAFT_KEY = 'mbn_posting_classified';
let draftBefore;
try { draftBefore = await page.evaluate('return localStorage.getItem(__args[0]);', DRAFT_KEY); } catch { draftBefore = undefined; }
try {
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
} finally {
  if (draftBefore !== undefined) {
    await page.evaluate('if (__args[1] == null) localStorage.removeItem(__args[0]); else localStorage.setItem(__args[0], __args[1]); return true;',
      DRAFT_KEY, draftBefore).catch(() => {});
  }
}

// Batdongsan, bước 1 "Thông tin BĐS": mở trang Tạo tin đăng, điền mọi ô theo bộ trường của trang rồi bấm "Tiếp tục" (trang tự lưu nháp).
// Trang chỉ hiện phần "Thông tin khác", liên hệ, tiêu đề, mô tả sau khi nhận giá, nên điền hai lượt: phần đầu + gõ diện tích / giá, rồi phần sau.
// input: values (khoá ô của trang → { value, code? }), typed (khoá → chữ cần gõ: area, price, roadWidth, frontage, title, description), waitMs.
// Trả { step: 2, done, skipped } | { loginRequired } | { challenge } | { layoutChanged, field } | { addressNotFound } | { errors }.
const waitMs = Number(input.waitMs) || 30000;
const typed = input.typed || {};
const typedBack = {};
// Gõ các ô đã đánh dấu; số mà trang không nhận (đọc lại không còn chữ số) là trang đổi giao diện.
async function typeMarked(marks, keys) {
  for (const key of keys) {
    const selector = marks[key];
    if (!selector || typed[key] == null || String(typed[key]) === '') continue;
    typedBack[key] = await typeInto(selector, typed[key]);
    if (typedBack[key] === null || (typedBack[key].replace(/\D/g, '') === '' && /\d/.test(String(typed[key])) && key !== 'title' && key !== 'description')) {
      return { layoutChanged: true, field: key };
    }
  }
  return null;
}
await page.open('https://batdongsan.com.vn/nguoi-ban/dang-tin', waitMs);
const ready = await evaluateReady(__PAGE_READY__, waitMs);
if (!ready.ready) return ready.challenge ? { challenge: true, title: ready.title } : ready.loginRequired ? { loginRequired: true } : { layoutChanged: true, field: 'form', title: ready.title || ready.url };
const filled = await page.evaluate(__PAGE_FILL__, input.values || {});
if (!filled || !filled.marks) return filled || { layoutChanged: true, field: 'form' };
const firstBad = await typeMarked(filled.marks, ['area', 'price']);
if (firstBad) return firstBad;
const more = await evaluateReady(__PAGE_FILL_MORE__, Math.min(waitMs, 15000), input.values || {});
if (!more || !more.marks) return more && more.challenge ? { challenge: true } : { layoutChanged: true, field: (more && more.field) || 'more_info' };
const secondBad = await typeMarked(more.marks, ['roadWidth', 'frontage', 'title', 'description']);
if (secondBad) return secondBad;
const done = (filled.done || []).concat(more.done || []);
const skipped = (filled.skipped || []).concat(more.skipped || []);
const missing = (filled.missing || []).concat(more.missing || []);
const next = await evaluateReady(__PAGE_NEXT__, waitMs, 2);
if (next.step !== 2) return Object.assign({ done, skipped }, next.errors ? { errors: next.errors } : next.challenge ? { challenge: true } : { layoutChanged: true, field: next.field || 'continue_2' });
return { step: 2, done, skipped, missing, typed: Object.keys(typedBack) };

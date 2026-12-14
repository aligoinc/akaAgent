// Bước 1 của form Tạo tin đăng batdongsan, phần sau (chỉ hiện khi trang đã nhận giá): pháp lý, nội thất, số phòng / tầng, hướng; đường vào,
// mặt tiền, tiêu đề, mô tả chỉ đánh dấu để block gõ. Ô không bắt buộc không thấy thì bỏ qua (ghi vào skipped). __args: [values].
// Trả { pending } (phần sau chưa hiện: block gọi lại tới hạn) | { marks, done, skipped, missing } | { layoutChanged, field }.
const values = __args[0] || {};
const v = key => values[key] && values[key].value != null && String(values[key].value) !== '' ? values[key] : null;
const done = [];
const skipped = [];
const missing = [];
if (isChallenge()) return { pending: true, challenge: true };
// Tiêu đề / mô tả chỉ hiện sau khi trang nhận giá. Ô "Pháp lý" không có ở mọi loại BĐS (thuê văn phòng, phòng trọ: trang thật 09/12/2026), nên
// không đợi ô đó.
if (!q('#lcp-title-input') || !q('#lcp-description-input')) return { pending: true, layoutChanged: true, field: 'more_info' };
async function step(name, fn) {
  try {
    const result = await fn();
    if (result === 'ok') done.push(name);
    else if (result === 'skip') {} else skipped.push(name + ':' + result);
  } catch (error) { skipped.push(name + ':' + String(error && error.message || error).slice(0, 80)); }
}
const marks = {};
const markInput = (key, sel) => { const el = inputOf(q(sel)); if (el) marks[key] = mark(el, key); else if (v(key)) missing.push(key); };
if (v('legal')) { if (q('#lcp-legality-input')) await step('legal', () => pick(inputOf(q('#lcp-legality-input')), v('legal'), {})); else missing.push('legal'); }
if (v('furniture')) await step('furniture', () => pick(inputOf(q('#lcp-furniture-input')), v('furniture'), {}));
if (v('bedrooms')) await step('bedrooms', () => counter('#lcp-bedroom-input', v('bedrooms').value));
if (v('bathrooms')) await step('bathrooms', () => counter('#lcp-bathroom-input', v('bathrooms').value));
if (v('floors')) await step('floors', () => counter('#lcp-floor-input', v('floors').value));
if (v('direction')) await step('direction', () => pick(inputOf(q('#lcp-house-direction-input')), v('direction'), {}));
if (v('roadWidth')) markInput('roadWidth', '#lcp-road-width-input');
if (v('frontage')) markInput('frontage', '#lcp-house-width-input');
const title = inputOf(q('#lcp-title-input'));
const description = inputOf(q('#lcp-description-input'));
if (!title || !description) return { layoutChanged: true, field: !title ? 'title' : 'description' };
marks.title = mark(title, 'title');
marks.description = mark(description, 'description');
return { marks, done, skipped, missing };

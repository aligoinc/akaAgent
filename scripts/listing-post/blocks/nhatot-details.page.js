// Đặc điểm BĐS (danh sách thả xuống), số phòng, "Bạn là"; đánh dấu ô cần gõ (diện tích, ngang, dài, số tầng, tiêu đề, giá, mô tả).
// __args: [values, posterLabel]. Trả { marks, done, skipped, missing }.
const values = __args[0] || {};
const poster = String(__args[1] || '');
const v = key => values[key] && values[key].value != null && String(values[key].value) !== '' ? values[key] : null;
const done = [];
const skipped = [];
const missing = [];
const marks = {};
async function step(key, labels, opts) {
  if (!v(key)) return;
  const input = fieldByLabel(labels);
  if (!input) { (opts && opts.required ? missing : skipped).push(key + ':no_input'); return; }
  const result = await pickList(input, v(key).value, opts || {});
  if (result === 'ok') done.push(key); else (opts && opts.required ? missing : skipped).push(key + ':' + result);
}
await step('houseType', ['Loại hình'], { required: true });
await step('direction', ['Hướng cửa chính', 'Hướng']);
await step('legal', ['Giấy tờ pháp lý']);
await step('furniture', ['Tình trạng nội thất', 'Nội thất']);
for (const [key, labels] of [['bedrooms', ['Số phòng ngủ']], ['bathrooms', ['Số phòng vệ sinh']]]) {
  if (!v(key)) continue;
  const input = fieldByLabel(labels);
  if (!input) { (key === 'bedrooms' ? missing : skipped).push(key + ':no_input'); continue; }
  const n = Math.round(Number(v(key).value) || 0);
  const result = await pickList(input, n > 10 ? 'nhiều hơn 10' : String(n), { clear: true, number: n });
  if (result === 'ok') done.push(key); else (key === 'bedrooms' ? missing : skipped).push(key + ':' + result);
}
if (poster) {
  // Phần "Bạn là" vẽ sau các ô đặc điểm: đọc ngay thì có lúc chưa có nút (chạy thật 09/12/2026, nút hiện khoảng 1 giây sau). Chờ tới 5 giây.
  const p = await waitFor(() => chip(poster), 5000);
  if (p) { if (!chipActive(p)) { pointerClick(p); await delay(300); } done.push('posterType'); } else missing.push('posterType:no_chip');
}
const markField = (key, labels, required) => {
  if (!v(key)) return;
  const input = fieldByLabel(labels);
  if (input) marks[key] = mark(input, key); else (required ? missing : skipped).push(key + ':no_input');
};
markField('area', ['Diện tích đất', 'Diện tích', 'Diện tích sử dụng'], true);
markField('areaOther', ['Diện tích', 'Diện tích sử dụng', 'Diện tích đất'], false);
markField('width', ['Chiều ngang'], false);
markField('length', ['Chiều dài'], false);
markField('floors', ['Tổng số tầng', 'Số tầng'], false);
markField('title', ['Tiêu đề tin đăng', 'Tiêu đề'], true);
markField('price', ['Giá bán', 'Giá thuê', 'Giá'], true);
markField('description', ['Mô tả chi tiết', 'Mô tả'], true);
return { marks, done, skipped, missing };

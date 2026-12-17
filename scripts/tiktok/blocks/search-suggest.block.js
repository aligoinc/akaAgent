// Gợi ý từ khoá của TikTok cho chiến dịch "TikTok - Tìm kiếm & tương tác": mở trang tìm kiếm, bấm nút tìm kiếm ở thanh bên, gõ từ khoá vào ô
// tìm kiếm rồi đọc các dòng TikTok gợi ý (không bấm Enter, không bấm gợi ý nào). Chỉ đọc. input: keyword, max (1–8), waitMs.
const keyword = String(input.keyword || '').replace(/\s+/g, ' ').trim();
if (!keyword) throw new Error('Thiếu từ khoá');
const waitMs = Number(input.waitMs) || 30000;
const max = Math.max(1, Math.min(Number(input.max) || 3, 8));
const sel = await tiktokSelectors();
for (const name of ['tiktok_search_nav', 'tiktok_search_input', 'tiktok_search_suggestion_box']) sel[name] = await helpers.element(name);
const lower = value => String(value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
let state = await openReady('https://www.tiktok.com/search?q=' + encodeURIComponent(keyword), __PAGE_SCRIPT__, waitMs, sel);
if (state.state !== 'ok') return Object.assign({ keyword, suggestions: [] }, state);
// Mở khung tìm kiếm: bấm nút ở thanh bên tới khi ô nhập hiện (tối đa 3 lần). Cửa sổ chạy ngầm không có tiêu điểm nên ô có thể chưa
// được chọn: chọn bằng focus() trước khi gõ.
for (let i = 0; i < 3 && !state.inputVisible; i++) {
  if (state.navReady) await page.click(sel.tiktok_search_nav);
  await helpers.sleep(1200, signal);
  state = await evaluateReady(__PAGE_SCRIPT__, 5000, sel);
  if (state.state !== 'ok') return Object.assign({ keyword, suggestions: [] }, state);
}
if (state.inputVisible && !state.inputFocused) {
  await page.focus(sel.tiktok_search_input);
  state = await evaluateReady(__PAGE_SCRIPT__, 3000, sel);
}
if (!state.inputVisible || !state.inputFocused) return { state: 'ok', keyword, suggestions: [], reason: 'no_input' };
// Ô có chữ khác từ khoá thì xoá rồi gõ lại (gõ bằng bàn phím của trình duyệt để TikTok tải gợi ý).
if (lower(state.inputValue) !== lower(keyword)) {
  if (state.inputValue) {
    await page.sendKey('SelectAll');
    await page.sendKey('Backspace');
  }
  await page.insertText(keyword);
}
// Chờ khung gợi ý của đúng từ khoá vừa gõ (dòng "Xem tất cả kết quả dành cho …" chứa từ khoá).
let suggestions = [];
const started = Date.now();
for (;;) {
  await helpers.sleep(700, signal);
  state = await evaluateReady(__PAGE_SCRIPT__, 3000, sel);
  if (state.state !== 'ok') return Object.assign({ keyword, suggestions: [] }, state);
  if (state.suggestions && state.suggestions.length && lower(state.moreText).includes(lower(keyword))) {
    suggestions = state.suggestions;
    break;
  }
  if (Date.now() - started > 10000) break;
}
await page.sendKey('Escape').catch(() => undefined);
const seen = new Set([lower(keyword)]);
const out = [];
for (const text of suggestions) {
  const key = lower(text);
  if (!key || seen.has(key)) continue;
  seen.add(key);
  out.push(text.replace(/\s+/g, ' ').trim().slice(0, 100));
  if (out.length >= max) break;
}
return { state: 'ok', keyword, suggestions: out, ...(suggestions.length ? {} : { reason: 'no_suggestions' }) };

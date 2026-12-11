// Tìm tài khoản TikTok theo từ khoá (trang /search/user của TikTok) và đọc thẻ tài khoản; cuộn thêm tới khi đủ `want` tài khoản hoặc hết lượt
// cuộn. Chỉ đọc. input: keyword, want, maxScrolls, waitMs.
const keyword = String(input.keyword || '').replace(/\s+/g, ' ').trim();
if (!keyword) throw new Error('Thiếu từ khoá');
const waitMs = Number(input.waitMs) || 30000;
const want = Math.max(1, Math.min(Number(input.want) || 10, 100));
const maxScrolls = Math.max(0, Math.min(Number(input.maxScrolls) || 3, 8));
const sel = await tiktokSelectors();
let result = await openReady('https://www.tiktok.com/search/user?q=' + encodeURIComponent(keyword), __PAGE_SCRIPT__, waitMs, sel);
for (let i = 0; i < maxScrolls && result.state === 'ok' && (result.accounts || []).length < want && (result.accounts || []).length > 0; i++) {
  const before = result.accounts.length;
  await scrollToBottom();
  await helpers.sleep(2500, signal);
  result = await evaluateReady(__PAGE_SCRIPT__, 8000, sel);
  if ((result.accounts || []).length <= before) break;
}
return Object.assign({ keyword }, result);

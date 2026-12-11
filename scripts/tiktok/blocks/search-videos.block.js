// Tìm video theo từ khoá (trang /search/video của TikTok) và đọc thẻ video; cuộn thêm tới khi đủ `want` thẻ hoặc hết lượt cuộn. Chỉ đọc.
// input: keyword, want, maxScrolls, waitMs.
const keyword = String(input.keyword || '').replace(/\s+/g, ' ').trim();
if (!keyword) throw new Error('Thiếu từ khoá');
const waitMs = Number(input.waitMs) || 30000;
const want = Math.max(1, Math.min(Number(input.want) || 12, 60));
const maxScrolls = Math.max(0, Math.min(Number(input.maxScrolls) || 3, 8));
const sel = await tiktokSelectors();
let result = await openReady('https://www.tiktok.com/search/video?q=' + encodeURIComponent(keyword), __PAGE_SCRIPT__, waitMs, sel);
for (let i = 0; i < maxScrolls && result.state === 'ok' && (result.videos || []).length < want && (result.videos || []).length > 0; i++) {
  const before = result.videos.length;
  await page.evaluate('window.scrollTo(0, document.body.scrollHeight); return true;');
  await helpers.sleep(2500, signal);
  result = await evaluateReady(__PAGE_SCRIPT__, 8000, sel);
  if ((result.videos || []).length <= before) break;
}
return Object.assign({ keyword }, result);

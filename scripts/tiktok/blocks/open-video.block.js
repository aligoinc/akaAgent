// Mở trang một video TikTok và đọc thông tin của video + chủ video (chỉ đọc). input: url, videoId, waitMs.
const url = String(input.url || '').trim();
if (!/^https:\/\/www\.tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(url)) throw new Error('Link video TikTok không hợp lệ');
const waitMs = Number(input.waitMs) || 30000;
const sel = await tiktokSelectors();
const result = await openReady(url, __PAGE_SCRIPT__, waitMs, sel, String(input.videoId || ''));
return Object.assign({ url }, result);

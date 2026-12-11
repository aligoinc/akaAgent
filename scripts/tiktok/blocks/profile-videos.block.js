// Mở trang một tài khoản TikTok và đọc lưới video mới nhất (chỉ đọc). input: username (có hoặc không @), waitMs.
const username = String(input.username || '').replace(/^@+/, '').trim().toLowerCase();
if (!/^[a-z0-9_.]{2,24}$/.test(username)) throw new Error('Tên tài khoản TikTok không hợp lệ');
const waitMs = Number(input.waitMs) || 30000;
const sel = await tiktokSelectors();
const result = await openReady('https://www.tiktok.com/@' + username, __PAGE_SCRIPT__, waitMs, sel, username);
return Object.assign({ username }, result);

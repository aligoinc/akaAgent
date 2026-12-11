// Trang tìm video /search/video?q=: thẻ video (DOM). Không tự gọi API của TikTok.
if (isChallenge()) return { state: 'challenge' };
const data = scope();
const self = loggedInUser(data);
const cards = findAll(SEL.tiktok_search_video_item);
if (!cards.length) {
  const text = norm((document.querySelector('main') || document.body).innerText).slice(0, 3000);
  if (/Không tìm thấy kết quả|No results found|Không có kết quả/i.test(text)) return { state: 'ok', self, videos: [] };
  if (isErrorPage()) return { state: 'error_page', self };
  return { pending: true, self };
}
const videos = [];
const seen = new Set();
for (const card of cards) {
  const link = card.querySelector('a[href*="/video/"], a[href*="/photo/"]');
  const ref = link ? videoRef(link.getAttribute('href')) : null;
  if (!ref || seen.has(ref.id)) continue;
  seen.add(ref.id);
  const caption = card.querySelector('[data-e2e="search-card-video-caption"]');
  const views = card.querySelector('[data-e2e="video-views"]');
  videos.push({ id: ref.id, kind: ref.kind, username: ref.username, url: 'https://www.tiktok.com/@' + ref.username + '/' + ref.kind + '/' + ref.id,
    caption: caption ? norm(caption.innerText).slice(0, 500) : '', views: views ? parseCount(views.innerText) : null });
}
return { state: 'ok', self, videos };

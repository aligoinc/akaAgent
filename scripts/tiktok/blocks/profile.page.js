// Trang tài khoản /@username: thông tin chủ tài khoản (dữ liệu nhúng webapp.user-detail) + lưới video (DOM, mới nhất trước).
// __args[1] = username (chữ thường, không @). Trả { pending } khi trang / lưới chưa tải xong.
const want = String(__args[1] || '').toLowerCase();
if (isChallenge()) return { state: 'challenge' };
const data = scope();
if (!data) return { pending: true };
const self = loggedInUser(data);
const detail = data['webapp.user-detail'];
if (!detail) return isErrorPage() ? { state: 'error_page', self } : { pending: true, self };
if (detail.statusCode && detail.statusCode !== 0) return { state: 'not_found', statusCode: detail.statusCode, self };
const info = detail.userInfo || {};
const user = info.user || {};
const stats = info.stats || info.statsV2 || {};
if (!user.uniqueId) return { state: 'not_found', self };
const owner = {
  uniqueId: String(user.uniqueId), nickname: norm(user.nickname), signature: String(user.signature || '').slice(0, 1000),
  followerCount: Number(stats.followerCount) || 0, videoCount: Number(stats.videoCount) || 0,
  bioLink: String((user.bioLink && user.bioLink.link) || '').slice(0, 500),
  privateAccount: user.privateAccount === true, secUid: String(user.secUid || '')
};
if (want && owner.uniqueId.toLowerCase() !== want) return { pending: true, self, owner };
const items = findAll(SEL.tiktok_profile_video_item);
if (!items.length) {
  if (owner.videoCount === 0) return { state: 'ok', self, owner, videos: [] };
  if (owner.privateAccount) return { state: 'private', self, owner };
  if (isErrorPage()) return { state: 'error_page', self, owner };
  return { pending: true, self, owner };
}
const videos = [];
const seen = new Set();
for (const item of items) {
  const link = item.querySelector('a[href*="/video/"], a[href*="/photo/"]');
  const ref = link ? videoRef(link.getAttribute('href')) : null;
  if (!ref || seen.has(ref.id)) continue;
  seen.add(ref.id);
  const badge = norm(Array.from(item.querySelectorAll('[data-e2e="video-card-badge"]')).map(el => el.innerText).join(' '));
  const viewsEl = item.querySelector('[data-e2e="video-views"]');
  const img = item.querySelector('img[alt]');
  videos.push({ id: ref.id, kind: ref.kind, username: ref.username, url: 'https://www.tiktok.com/@' + ref.username + '/' + ref.kind + '/' + ref.id,
    pinned: /ghim|pinned/i.test(badge), views: viewsEl ? parseCount(viewsEl.innerText) : null, caption: img ? norm(img.getAttribute('alt')).slice(0, 500) : '' });
}
return { state: 'ok', self, owner, videos };

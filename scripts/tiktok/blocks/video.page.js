// Trang một video / bài ảnh: dữ liệu nhúng webapp.video-detail (caption, thời điểm đăng, lượt xem, trạng thái comment, đã thả tim chưa,
// chủ video kèm giới thiệu / số người theo dõi / số video).
// __args[1] = mã video cần đọc.
const wantId = String(__args[1] || '');
if (isChallenge()) return { state: 'challenge' };
const data = scope();
if (!data) return { pending: true };
const self = loggedInUser(data);
const detail = data['webapp.video-detail'];
if (!detail) return isErrorPage() ? { state: 'error_page', self } : { pending: true, self };
if (detail.statusCode && detail.statusCode !== 0) return { state: 'not_found', statusCode: detail.statusCode, self };
const item = detail.itemInfo && detail.itemInfo.itemStruct;
if (!item || !item.id) return { state: 'not_found', self };
if (wantId && String(item.id) !== wantId) return { pending: true, self };
const author = item.author || {};
const stats = item.stats || item.statsV2 || {};
const authorStats = item.authorStats || item.authorStatsV2 || {};
return {
  state: item.privateItem === true ? 'private' : 'ok', self,
  video: {
    id: String(item.id), desc: String(item.desc || '').slice(0, 2000), createTime: Number(item.createTime) || null,
    views: Number(stats.playCount) || 0, comments: Number(stats.commentCount) || 0,
    commentStatus: Number(item.itemCommentStatus) || 0, isAd: item.isAd === true, forFriend: item.forFriend === true, digged: item.digged === true,
    author: { uniqueId: String(author.uniqueId || ''), nickname: norm(author.nickname), signature: String(author.signature || '').slice(0, 1000),
      commentSetting: Number(author.commentSetting) || 0, followerCount: Number(authorStats.followerCount) || 0,
      videoCount: authorStats.videoCount == null ? null : Number(authorStats.videoCount) || 0,
      bioLink: String((author.bioLink && author.bioLink.link) || '').slice(0, 500) }
  }
};

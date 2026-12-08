// Sau khi bấm Tiếp tục ở bước 1: trang đã tạo tin chưa. Không __args.
// Trả { created, id } | { notClicked, errors } (trang từ chối, chưa tạo tin) | { notClicked, loginRequired } | { pending, submitted }.
if (isChallenge()) return { pending: true, challenge: true };
const post = mbNet().filter(n => n.method === 'POST' && /\/listing\/v1\/classifieds(\?|$)/.test(n.url)).pop();
const hashId = (location.hash.match(/classified_id=(\d+)/) || [])[1] || '';
if (post) {
  if (post.status >= 200 && post.status < 300 && (post.id || hashId)) return { created: true, id: post.id || hashId };
  if (post.status === 401 || post.status === 403) return { notClicked: true, loginRequired: true };
  if (post.status >= 400 && post.status < 500) return { notClicked: true, errors: post.errors.length ? post.errors : [post.message || 'Mua Bán không nhận tin'] };
  // Máy chủ lỗi: không rõ tin đã tạo chưa.
  return { pending: true, submitted: true, httpStatus: post.status };
}
if (hashId) return { created: true, id: hashId };
if (Date.now() - (window.__akaClickAt || 0) > 3000) {
  const errors = mbErrors();
  if (errors.length) return { notClicked: true, errors };
}
return { pending: true, submitted: false };

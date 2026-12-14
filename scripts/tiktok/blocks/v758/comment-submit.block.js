// Bấm Đăng comment đã gõ (comment-type) rồi chờ phản hồi /api/comment/publish/ của trang. Chỉ gọi sau khi bộ chạy đã ghi dấu "sắp gửi".
// input: resultWaitMs. Trả notClicked (chưa bấm, chưa gửi gì), posted + cid + commentStatus, rejected (TikTok trả lỗi), timedOut (không rõ).
const resultWaitMs = Math.max(5000, Number(input.resultWaitMs) || 20000);
const sel = await tiktokSelectors();
const clicked = await page.evaluate(__PAGE_SCRIPT__, sel);
if (!clicked || clicked.clicked !== true) return Object.assign({ notClicked: true }, clicked || {});
const started = Date.now();
let last = {};
while (Date.now() - started < resultWaitMs) {
  await helpers.sleep(500, signal);
  last = await page.evaluate(__PAGE_RESULT__, sel).catch(() => ({}));
  const results = Array.isArray(last.results) ? last.results : [];
  const done = results.find(r => r && r.parsed);
  if (done) {
    if (done.statusCode === 0 && done.cid) return { posted: true, cid: done.cid, commentStatus: done.commentStatus, statusMsg: done.statusMsg };
    return { rejected: true, statusCode: done.statusCode, statusMsg: done.statusMsg, http: done.http };
  }
  if (last.challenge) return { challenge: true };
}
return { timedOut: true, editorText: last.editorText ?? null, results: last.results ?? null };

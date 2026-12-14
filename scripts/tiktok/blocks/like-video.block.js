// Thả tim video đang mở (sau tiktok_open_video). Đã thả tim từ trước thì không bấm. input: resultWaitMs.
// Trả liked (+ already), rejected (TikTok trả lỗi), challenge, notClicked (không thấy nút), timedOut (bấm rồi mà chưa thấy phản hồi).
const resultWaitMs = Math.max(4000, Number(input.resultWaitMs) || 10000);
const sel = await tiktokSelectors();
const clicked = await evaluateReady(__PAGE_SCRIPT__, 8000, sel);
if (clicked.state === 'challenge') return { challenge: true };
if (clicked.already === true) return { liked: true, already: true };
if (clicked.clicked !== true) return Object.assign({ notClicked: true }, clicked);
const started = Date.now();
let last = {};
while (Date.now() - started < resultWaitMs) {
  await helpers.sleep(500, signal);
  last = await page.evaluate(__PAGE_RESULT__, sel).catch(() => ({}));
  const done = (Array.isArray(last.results) ? last.results : []).find(r => r && r.parsed);
  if (done) {
    if (done.statusCode === 0) return { liked: true };
    return { rejected: true, statusCode: done.statusCode, statusMsg: done.statusMsg, http: done.http };
  }
  if (last.challenge) return { challenge: true };
}
return { timedOut: true, pressed: last.pressed ?? null };

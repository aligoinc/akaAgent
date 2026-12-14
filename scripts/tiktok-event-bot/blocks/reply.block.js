// Bot sự kiện TikTok: trả lời MỘT comment trên video của chính tài khoản. input: videoUrl, commentId, text (một dòng), selfUsername, waitMs,
// recheckDelayMs (mặc định 30 giây). TikTok trả "đang xét" (status 7) thì đọc lại tối đa 2 lần để chốt 1 (công khai) / 2 (bị giữ).
// vars.sent: đã gửi xong (replyId, commentStatus) để bộ chạy vẫn báo "đã trả lời" nếu block bị ngắt lúc đọc lại.
// Trả { outcome: 'sent'|'skipped'|'failed'|'unknown', code, replyId, commentStatus, errorMessage, trace }. vars.phase: 'reply_commit' từ lúc
// bấm Đăng (bộ chạy: block bị ngắt sau mốc này thì "chưa rõ", không gửi lại).
const text = String(input.text || '').replace(/\s+/g, ' ').trim();
const commentId = String(input.commentId || '');
const videoUrl = String(input.videoUrl || '');
const waitMs = Number(input.waitMs) || 25000;
const trace = [];
vars.phase = 'opening';
const done = (outcome, code, extra) => Object.assign({ outcome, code: code || null, trace }, extra || {});
if (!text) return done('failed', 'empty_text', { errorMessage: 'Thiếu nội dung trả lời' });
if (!/^\d{5,30}$/.test(commentId) || !/^https:\/\/www\.tiktok\.com\/@[^/]+\/video\/\d{5,30}$/.test(videoUrl)) {
  return done('failed', 'invalid_input', { errorMessage: 'Thiếu mã comment hoặc link video' });
}
const sel = await tiktokSelectors();
await page.open(videoUrl, waitMs);
await page.evaluate(__PAGE_HOOK__, sel, commentId);
trace.push('opened');
const opened = await evaluateReady(__PAGE_OPEN__, waitMs, sel);
trace.push('panel:' + (opened.state || opened.reason || 'timeout'));
if (opened.state === 'challenge') return done('failed', 'challenge', { errorMessage: 'TikTok yêu cầu xác minh' });
if (opened.state === 'login_required') return done('failed', 'login_required', { errorMessage: 'Tài khoản chưa đăng nhập' });
if (opened.state === 'disabled') return done('skipped', 'comment_gone', { errorMessage: 'Video đã tắt bình luận' });
if (opened.state !== 'ok') return done('failed', 'no_panel', { errorMessage: 'Không mở được khung bình luận' });
// Tìm comment; chưa tải tới thì cuộn khung danh sách, tối đa 15 lần.
let found = {};
for (let i = 0; i < 16; i++) {
  await helpers.sleep(i === 0 ? 1500 : 1200, signal);
  found = await page.evaluate(__PAGE_FIND__, sel, commentId, String(input.selfUsername || ''));
  if (found.state !== 'more') break;
  await page.evaluate("const rows = document.querySelectorAll('[data-e2e=\"comment-level-1\"]'); const last = rows[rows.length - 1]; let n = last; while (n && n !== document.body) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) { n.scrollTop = n.scrollHeight; break; } n = n.parentElement; } return true;");
}
trace.push('find:' + found.state);
if (found.state === 'gone' || found.state === 'more') return done('skipped', 'comment_gone', { errorMessage: 'Không thấy comment trên video' });
if (found.state === 'already_replied') return done('skipped', 'already_replied');
if (found.state !== 'clicked') return done('failed', found.state === 'no_data' ? 'no_list' : 'row_mismatch', { errorMessage: JSON.stringify(found).slice(0, 200) });
const focus = await evaluateReady(__PAGE_FOCUS__, 8000, sel);
trace.push('focus:' + (focus.state || focus.reason || 'timeout'));
if (focus.state !== 'ok') return done('failed', 'no_editor', { errorMessage: 'Không mở được ô trả lời' });
vars.phase = 'typing';
await page.insertText(text);
let read = {};
for (let i = 0; i < 6; i++) {
  await helpers.sleep(400, signal);
  read = await page.evaluate(__PAGE_READ__, sel);
  if (read.found && read.text.indexOf(text) >= 0) break;
}
if (!read.found || read.text.indexOf(text) < 0) return done('failed', 'typed_mismatch', { errorMessage: String(read.text || '').slice(0, 200) });
if (!read.postEnabled) return done('failed', 'post_disabled', { errorMessage: 'Nút Đăng chưa bấm được' });
vars.phase = 'reply_commit';
const clicked = await page.evaluate(__PAGE_POST__, sel);
trace.push('post:' + (clicked.clicked ? 'clicked' : clicked.reason));
if (!clicked.clicked) { vars.phase = 'typing'; return done('failed', clicked.reason || 'post_disabled', { errorMessage: 'Không bấm được nút Đăng' }); }
const started = Date.now();
let last = {};
while (Date.now() - started < 20000) {
  await helpers.sleep(500, signal);
  last = await page.evaluate(__PAGE_RESULT__, sel).catch(() => ({}));
  const blocked = Array.isArray(last.blocked) ? last.blocked : [];
  const results = Array.isArray(last.publish) ? last.publish : [];
  const parsed = results.find(r => r && r.parsed);
  if (parsed) {
    if (parsed.statusCode === 0 && parsed.cid) {
      if (parsed.replyId && parsed.replyId !== '0' && parsed.replyId !== commentId) {
        return done('unknown', 'reply_target_mismatch', { errorMessage: 'TikTok ghi trả lời cho comment khác: ' + parsed.replyId });
      }
      vars.sent = { replyId: parsed.cid, commentStatus: parsed.commentStatus };
      if (parsed.commentStatus === 1 || parsed.commentStatus === 2) return done('sent', null, { replyId: parsed.cid, commentStatus: parsed.commentStatus });
      // "Đang xét" (7) hoặc không rõ: chờ rồi mở lại video, đọc trạng thái câu trả lời trong danh sách comment của trang.
      const delay = Math.max(1000, Number(input.recheckDelayMs) || 30000);
      let finalStatus = parsed.commentStatus;
      for (let round = 1; round <= 2; round++) {
        await helpers.sleep(delay, signal);
        await page.open(videoUrl, waitMs);
        await page.evaluate(__PAGE_HOOK__, sel, commentId);
        const again = await evaluateReady(__PAGE_OPEN__, waitMs, sel);
        let seen = { state: 'none' };
        if (again.state === 'ok') {
          for (let i = 0; i < 8; i++) {
            seen = await evaluateReady(__PAGE_RECHECK__, 6000, sel, commentId, parsed.cid);
            if (seen.state !== 'more') break;
            await page.evaluate("const rows = document.querySelectorAll('[data-e2e=\"comment-level-1\"]'); const last = rows[rows.length - 1]; let n = last; while (n && n !== document.body) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) { n.scrollTop = n.scrollHeight; break; } n = n.parentElement; } return true;");
            await helpers.sleep(1200, signal);
          }
        }
        trace.push('recheck' + round + ':' + (seen.state === 'found' ? seen.status : seen.state || again.state || 'timeout'));
        if (seen.state === 'found' && seen.status != null) finalStatus = seen.status;
        if (finalStatus === 1 || finalStatus === 2) break;
      }
      vars.sent = { replyId: parsed.cid, commentStatus: finalStatus };
      return done('sent', null, { replyId: parsed.cid, commentStatus: finalStatus, firstStatus: parsed.commentStatus });
    }
    const msg = String(parsed.statusMsg || '');
    const restricted = /hạn chế|bị cấm|restricted|banned|suspended|tạm thời không thể bình luận|can'?t comment|cannot comment|unable to comment|violat/i.test(msg);
    return done('failed', restricted ? 'restricted' : 'rejected', { errorMessage: ('TikTok trả lỗi ' + parsed.statusCode + (msg ? ': ' + msg : '')).slice(0, 300) });
  }
  if (blocked.length && !results.length) {
    return done('failed', 'guard_blocked', { errorMessage: ('Chốt an toàn chặn lệnh trả lời không đúng comment (reply_id ' + (blocked[0].replyId || 'trống')
      + '; tham số: ' + (blocked[0].keys || []).join(',') + (blocked[0].bodyKeys && blocked[0].bodyKeys.length ? '; thân: ' + blocked[0].bodyKeys.join(',') : '') + ')').slice(0, 300) });
  }
  if (last.challenge) return done('unknown', 'challenge', { errorMessage: 'TikTok yêu cầu xác minh sau khi bấm Đăng' });
}
return done('unknown', 'timeout', { errorMessage: 'Không thấy TikTok trả kết quả sau 20 giây' });

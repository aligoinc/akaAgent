-- Gỡ V710: trả block "[engine] fb_comment_at_position" (2851) và md5 đã duyệt của danh mục bước về bản trước V710. Chỉ chạy khi block đang đúng bản V710
-- (đã ai sửa sau V710 thì dừng, không ghi đè). SINH TỪ scripts/build-v710-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2851 AND md5(code) = '273939a34ecd10ff2f0dbe2afd463c0b') THEN
    RAISE EXCEPTION 'Gỡ V710: block 2851 không phải bản V710 (md5 273939a34ecd10ff2f0dbe2afd463c0b), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    code,
    $v710$commentPostId: __commentTarget.postId || '', commentTarget, ownPostVerified: __commentTarget.ownPost === true }
$v710$,
    $v710$commentPostId: __commentTarget.postId || '', commentTarget }
$v710$),
    $v710$  // Bài của mình: đọc lại mã bài trên link ngay trước khi gửi; khác bài vừa đăng (hộp thoại đã sang bài khác) thì đóng hộp thoại, không gửi.
  if (__commentTarget.ownPost === true && (await __pagePostId()) !== __commentTarget.postId) {
    try { await page.press('Escape') } catch (error) { if (signal.aborted) throw error }
    helpers.log(__OWN_POST_SKIP_MESSAGE)
    return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __OWN_POST_SKIP_MESSAGE, ownCheck: 'changed_before_send' }
  }
  await page.press('Enter')
  __rememberCommentedPost(__commentTarget.postId)
$v710$,
    $v710$  await page.press('Enter')
  __rememberCommentedPost(__commentTarget.postId)
$v710$),
    $v710$  return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __commentTarget.message, ownCheck: __commentTarget.ownCheck || '' }
$v710$,
    $v710$  return { commented: false, position: pos, text: '', imageCount: 0, ownPostSkipped: true, skipReason: __commentTarget.message }
$v710$),
    $v710$  // Anh chốt 03/12/2026: chỉ gõ khi link trang đã là đúng mã bài vừa đăng. Trước đây link không đổi (không đọc được mã) vẫn gõ, cú bấm lỗi thì
  // bấm lại ô đã đánh dấu rồi gõ không đọc mã, hộp thoại cũ không có mã theo dõi thì chờ 2,4 giây rồi gõ: nay cả ba đều bỏ qua. Chờ link đổi tối
  // đa 6 giây cho máy chậm. ownCheck: lý do bỏ qua, ghi vào kết quả bước để đếm.
  const opened = await __clickCandidate(token, inputXpath, 30)
  if (opened.failed) return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'click_failed' }
  await __tagCandidate(token, opened.id)
  if (opened.id !== ownId) return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: opened.id ? 'other_post' : 'no_post_id' }
  if (opened.changed && !(await __waitDialogSwitched(token, inputXpath, opened.before, true))) {
    return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'dialog_not_switched' }
  }
  return { opened: true, postId: ownId, ownPost: true }
$v710$,
    $v710$  const opened = await __clickCandidate(token, inputXpath)
  if (opened.failed) return { xpath: "//*[@data-aka-comment-target='" + token + "']" }
  await __tagCandidate(token, opened.id)
  if (opened.id && opened.id !== ownId) return { skip: true, message: __OWN_POST_SKIP_MESSAGE }
  if (opened.changed && !(await __waitDialogSwitched(token, inputXpath, opened.before))) return { skip: true, message: __OWN_POST_SKIP_MESSAGE }
  return { opened: true, postId: opened.id || ownId }
$v710$),
    $v710$  if (picked !== 'marked') return { skip: true, message: __OWN_POST_SKIP_MESSAGE, ownCheck: 'not_on_page' }
$v710$,
    $v710$  if (picked !== 'marked') return { skip: true, message: __OWN_POST_SKIP_MESSAGE }
$v710$),
    $v710$  const after = await __postAfterClick(beforeId, polls)
$v710$,
    $v710$  const after = await __postAfterClick(beforeId)
$v710$),
    $v710$async function __clickCandidate(token, inputXpath, polls) {
$v710$,
    $v710$async function __clickCandidate(token, inputXpath) {
$v710$),
    $v710$    // Hộp thoại cũ không có mã theo dõi: chờ như bộ cũ (khoảng 2,4 giây) rồi gõ; bài của mình (strict) thì chỉ gõ khi ô nhập cũ đã bị thay.
    if (state && (before.dialogToken ? (state.dialogToken && state.dialogToken !== before.dialogToken) : (!strict && i >= 12))) return true
$v710$,
    $v710$    // Hộp thoại cũ không có mã theo dõi: chờ như bộ cũ (khoảng 2,4 giây) rồi gõ.
    if (state && (before.dialogToken ? (state.dialogToken && state.dialogToken !== before.dialogToken) : i >= 12)) return true
$v710$),
    $v710$async function __waitDialogSwitched(token, inputXpath, before, strict = false) {
$v710$,
    $v710$async function __waitDialogSwitched(token, inputXpath, before) {
$v710$),
    $v710$// Sau cú bấm: mã bài và nhóm của link trang (Facebook đổi link ngay trong cú bấm; chờ thêm tối đa polls × 0,2 giây, mặc định 3 giây).
async function __postAfterClick(beforeId, polls = 15) {
  let state = { href: '', path: '' }
  for (let i = 0; i < polls; i++) {
$v710$,
    $v710$// Sau cú bấm: mã bài và nhóm của link trang (Facebook đổi link ngay trong cú bấm; chờ thêm tối đa 3 giây).
async function __postAfterClick(beforeId) {
  let state = { href: '', path: '' }
  for (let i = 0; i < 15; i++) {
$v710$),
    $v710$// Anh chốt 03/12/2026 (khách sợ comment nhầm): bài của mình chỉ comment khi xác định chính xác đúng bài vừa đăng; không chắc thì bỏ qua.
const __OWN_POST_SKIP_MESSAGE = 'Chưa thấy bài vừa đăng trên trang nhóm nên bỏ qua comment vào bài của mình'
$v710$,
    $v710$const __OWN_POST_SKIP_MESSAGE = 'Chưa thấy bài vừa đăng trên trang nhóm nên bỏ qua comment vào bài của mình'
$v710$)
 WHERE id = 2851 AND md5(code) = '273939a34ecd10ff2f0dbe2afd463c0b';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '32b177e7cd962c298d56dd680d921690', updated_at = now()
 WHERE id = 6 AND block_id = 2851 AND reviewed_code_md5 = '273939a34ecd10ff2f0dbe2afd463c0b';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2851 AND md5(code) = '32b177e7cd962c298d56dd680d921690') THEN
    RAISE EXCEPTION 'Gỡ V710 postflight: code block 2851 chưa về bản trước V710';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2851 AND reviewed_code_md5 IS DISTINCT FROM '32b177e7cd962c298d56dd680d921690') THEN
    RAISE EXCEPTION 'Gỡ V710 postflight: danh mục bước của block 2851 chưa về md5 trước V710';
  END IF;
END $post$;

COMMIT;

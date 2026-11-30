-- V688: engine v2 Facebook, block "[engine] fb_comment_at_position" (2851): comment seeding comment đúng bài đã chọn (câu 17364 của bộ kiểm lỗi, 30/11/2026).
-- Trước: bấm ô bình luận thứ N của cả trang nên comment rơi vào bài khác / báo FB41 khi có bài lướt qua chưa hiện nội dung. Nay: bấm ô trong đúng
-- khung bài, chỉ gõ khi đúng mã bài đã chọn, không thì mở thẳng link bài. Chỉ sửa code block engine + md5 đã duyệt của danh mục bước; bộ cũ
-- (block 34) và vòng comment của đăng nhóm không đổi. SINH TỪ scripts/build-v688-sql.cjs, không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: rollback_v688_engine_facebook_comment_seeding_post.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v688_%') THEN
      RAISE EXCEPTION 'V688 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
   WHERE b.id = 2851 AND b.name = '[engine] fb_comment_at_position' AND c.source_block_id = 34 AND md5(b.code) = '16e51c5de52e79d246e87058a65e63eb';
  IF v_n <> 1 THEN RAISE EXCEPTION 'V688: block 2851 không còn đúng bản đã đọc (md5 16e51c5de52e79d246e87058a65e63eb), đọc lại và sinh lại'; END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2851;
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 6 AND block_id = 2851
      AND commit_level = 2 AND send_ops = '["press:Enter"]'::jsonb AND reviewed_code_md5 = '16e51c5de52e79d246e87058a65e63eb') THEN
    RAISE EXCEPTION 'V688: danh mục bước của block 2851 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 34 AND md5(code) = '30126bae87ff755164c80dbffda9d263') THEN
    RAISE EXCEPTION 'V688: block bộ cũ 34 khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    code,
    $v688$khớp, gõ khi hộp thoại chưa đổi xong thì rơi vào bài cũ: một bài bị comment 2 lần. Comment seeding giữ như bộ cũ.
$v688$,
    $v688$khớp, gõ khi hộp thoại chưa đổi xong thì rơi vào bài cũ: một bài bị comment 2 lần. Comment seeding: xem __openChosenSeedingPost.
$v688$),
    $v688$// Read only after comment submit/settle and the existing frequency-limit check.
$v688$,
    $v688$// Comment seeding, 30/11/2026 (câu 17364 của bộ kiểm lỗi): bước chọn bài đếm theo khung bài, còn "ô bình luận thứ N" đếm theo ô đang hiện trên trang.
// Khung bài nào cũng có trên trang nhưng bài lướt qua nhanh chưa hiện nội dung nên không có ô (thử Facebook thật 30/11: 23 khung bài chỉ có ô ở 6
// bài), hai cách đếm lệch nhau: comment rơi vào bài khác bài đã chọn (999 comment so được 26–30/11: 210 sai) hoặc hết ô (FB41). Bài chọn có link thì bấm ô nằm trong đúng
// khung bài, chỉ gõ khi link trang vừa đổi sang đúng mã bài đã chọn và hộp thoại đã đổi sang bài đó; không thì mở thẳng link bài đã chọn rồi comment
// ở đó. Bài chọn không có link: ô thứ N như cũ. Vòng comment của đăng nhóm không có link bài trong lượt nên không vào đây.
function __chosenSeedingPost(chosenItem) {
  if (vars.groupPostSubmitted === true || vars.groupPostSkippedByKnownApproval === true) return null
  const url = String((chosenItem && chosenItem.postUrl) || '').trim()
  if (!/^https?:\/\/(?:[a-z0-9-]+\.)*facebook\.com\//i.test(url)) return null
  const id = __commentPostIdOf(url)
  return id ? { id, url } : null
}
// Chữ đầu bài (bỏ "Xem thêm" ở cuối) để so bài trên trang nhóm với bài trong hộp thoại.
const __POST_TEXT_JS = String.raw`
  function postTextOf(root) {
    const el = root ? root.querySelector('[data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], [data-ad-preview="message"]') : null;
    const text = el ? String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    return text.slice(0, 60).replace(/(?:…|\.\.\.)?\s*(?:Xem thêm|See more)\s*$/i, '').trim();
  }
`
// Ô bình luận trong khung bài thứ N (cùng danh sách khung bài bước chọn bài đã đếm): cuộn tới khung cho nội dung hiện lại rồi tìm ô trong khung.
async function __markBoxOfPost(postsXpath, union, position, token) {
  return await __pageEval(__PAGE_HELPERS + __POST_TEXT_JS + String.raw`
    const postsXpath = __args[0]; const union = __args[1]; const position = Number(__args[2]) || 0; const token = __args[3];
    for (const el of Array.from(document.querySelectorAll('[data-aka-comment-target]'))) el.removeAttribute('data-aka-comment-target');
    const post = xpathAll(postsXpath).filter(isVisible)[position - 1];
    if (!post) return { post: false, box: false, text: '' };
    const box = xpathAll(union).find(el => post.contains(el) && !el.closest('[role="dialog"]') && isVisible(el));
    if (!box) { post.scrollIntoView({ block: 'center', inline: 'nearest' }); return { post: true, box: false, text: '' }; }
    box.setAttribute('data-aka-comment-target', token);
    return { post: true, box: true, text: postTextOf(post) };
  `, postsXpath, union, position, token)
}
// Bài trong hộp thoại có đúng chữ của bài đã bấm không (chờ hộp thoại hiện chữ tối đa 3 giây). Một trong hai bên không có chữ thì không so được.
async function __dialogShowsPost(inputXpath, text) {
  if (!text) return true
  let seen = ''
  for (let i = 0; i < 15; i++) {
    const state = await __pageEval(__PAGE_HELPERS + __POST_TEXT_JS + String.raw`
      const input = xpathAll(__args[0]).find(isVisible);
      const dialog = input ? input.closest('[role="dialog"]') : null;
      return { text: dialog ? postTextOf(dialog) : '' };
    `, inputXpath)
    seen = state ? String(state.text || '') : ''
    if (seen && (seen.startsWith(text) || text.startsWith(seen))) return true
    await helpers.sleep(200, signal)
  }
  return !seen
}
// Mở thẳng link bài: chỉ comment khi trang đang ở đúng bài đã chọn và có ô nhập trong hộp thoại. Link ra trang xác minh / đăng nhập thì trả mã FB04 /
// FB43 chưa gửi như bước chọn bài (mẫu đường dẫn như bộ lập lịch), các lượt comment sau của data này bỏ qua.
async function __openPostByLink(chosen, inputXpath) {
  try {
    await page.navigate(chosen.url)
  } catch (error) {
    if (signal.aborted || /not connected/i.test(String(error && error.message))) throw error
  }
  let state = { href: '', path: '' }
  for (let i = 0; i < 15; i++) {
    state = await __pageState()
    const loggedOut = /^\/login(?:\.php|\/|$)/.test(state.path)
    if (loggedOut || /^\/(checkpoint|challenge|two_step_verification|two_factor|recover|confirmemail)(\/|$)/.test(state.path)) {
      const error = new Error(loggedOut ? 'Tài khoản Facebook đã bị đăng xuất' : 'Facebook yêu cầu xác minh tài khoản (checkpoint)')
      error.akaPageState = { reason: loggedOut ? 'logged_out' : 'checkpoint', errorCode: loggedOut ? 'err_engine_fb_logged_out' : 'err_fb_checkpoint', url: state.href }
      throw error
    }
    if (__commentPostIdOf(state.href) === chosen.id) break
    await helpers.sleep(200, signal)
  }
  if (__commentPostIdOf(state.href) !== chosen.id) throw new Error('waitForSelector timeout: ' + inputXpath)
  await page.waitForSelector(inputXpath, { timeout: 8000 })
}
async function __openChosenSeedingPost(chosen, position) {
  const inputXpath = await helpers.element('fb_comment_dialog_textbox')
  const indexed = String(await helpers.elementWith('fb_comment_box_at_n', { n: 1 }))
  const union = /\[1\]\s*$/.test(indexed) ? indexed.replace(/\[1\]\s*$/, '') : ''
  let postsXpath = ''
  try { postsXpath = String((await helpers.element('fb_post_in_uid')) || '') } catch (error) { if (signal.aborted) throw error }
  const state = await __pageState()
  if (state.feed && union && postsXpath) {
    const token = 'aka_cmt_' + Date.now() + '_' + Math.random().toString(36).slice(2)
    let marked = null
    for (let i = 0; i < 12; i++) {
      marked = await __markBoxOfPost(postsXpath, union, position, token)
      if (!marked || !marked.post || marked.box) break
      await helpers.sleep(300, signal)
    }
    if (marked && marked.box) {
      const opened = await __clickCandidate(token, inputXpath)
      if (opened.changed && opened.id === chosen.id && (await __waitDialogSwitched(token, inputXpath, opened.before))
        && (await __dialogShowsPost(inputXpath, marked.text))) return 'feed'
    }
  }
  helpers.log('ℹ️ Mở thẳng link bài đã chọn để comment')
  await __openPostByLink(chosen, inputXpath)
  return 'link'
}

// Read only after comment submit/settle and the existing frequency-limit check.
$v688$),
    $v688$const __commentTarget = await __resolveCommentTarget(pos)
$v688$,
    $v688$if (vars.__akaSeedingPageState === true) return { commented: false, position: pos, text: '', imageCount: 0 }
const __commentTarget = await __resolveCommentTarget(pos)
$v688$),
    $v688$let imageCount = 0

try {
$v688$,
    $v688$let imageCount = 0
let commentTarget = ''

try {
$v688$),
    $v688$  if (__commentTarget.opened !== true) {
    const boxXpath = __commentTarget.xpath || await helpers.elementWith('fb_comment_box_at_n', { n: pos })
$v688$,
    $v688$  const chosenPost = __commentTarget.opened === true || __commentTarget.xpath ? null : __chosenSeedingPost(item)
  if (chosenPost) {
    commentTarget = await __openChosenSeedingPost(chosenPost, pos)
    __commentTarget.postId = chosenPost.id
  } else if (__commentTarget.opened !== true) {
    const boxXpath = __commentTarget.xpath || await helpers.elementWith('fb_comment_box_at_n', { n: pos })
$v688$),
    $v688$  if (message.includes(commentFrequencyLimitMessage)) throw e
$v688$,
    $v688$  if (message.includes(commentFrequencyLimitMessage)) throw e
  if (e && e.akaPageState) {
    vars.__akaSeedingPageState = true
    helpers.log('⚠️ ' + message)
    return {
      commented: false, commentFailed: true, position: pos, text: text, imageCount: imageCount, error: message,
      actionResult: {
        actionCode: 'fb_comment', statusCode: 'campaign_detail_error', errorCode: e.akaPageState.errorCode,
        inputDataId: vars.inputDataId ?? null, operationState: 'not_committed', message,
        data: { reason: e.akaPageState.reason, url: String(e.akaPageState.url || '').slice(0, 300), source: 'fb_comment_at_position' }
      }
    }
  }
$v688$),
    $v688$commentPostId: __commentTarget.postId || '' }
$v688$,
    $v688$commentPostId: __commentTarget.postId || '', commentTarget }
$v688$)
 WHERE id = 2851 AND md5(code) = '16e51c5de52e79d246e87058a65e63eb';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '32b177e7cd962c298d56dd680d921690', updated_at = now()
 WHERE id = 6 AND block_id = 2851 AND reviewed_code_md5 = '16e51c5de52e79d246e87058a65e63eb';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2851 AND md5(code) = '32b177e7cd962c298d56dd680d921690') THEN
    RAISE EXCEPTION 'V688 postflight: code block 2851 không phải bản mới (md5 32b177e7cd962c298d56dd680d921690)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2851 AND reviewed_code_md5 IS DISTINCT FROM '32b177e7cd962c298d56dd680d921690') THEN
    RAISE EXCEPTION 'V688 postflight: danh mục bước của block 2851 chưa ghi md5 bản mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 34 AND md5(code) = '30126bae87ff755164c80dbffda9d263') THEN
    RAISE EXCEPTION 'V688 postflight: block bộ cũ 34 đã đổi (không được đụng bộ cũ)';
  END IF;
END $post$;

COMMIT;

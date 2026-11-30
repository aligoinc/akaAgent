// Comment seeding, 30/11/2026 (câu 17364 của bộ kiểm lỗi): bước chọn bài đếm theo khung bài, còn "ô bình luận thứ N" đếm theo ô đang hiện trên trang.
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

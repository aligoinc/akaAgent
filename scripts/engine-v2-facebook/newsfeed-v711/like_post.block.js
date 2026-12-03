
const state = vars.newsfeedState || {}
const post = state.currentPost || {}
const shouldRunLike = input.shouldLike === true || input.conditionResult === true || input.branch === 'true'
if (shouldRunLike !== true || state.remainingLike <= 0) return { liked: false }
const selectors = { like: await helpers.element('fb_newsfeed_like_button') }
const actionGap = helpers.randomBetween(Number(state.actionGapSeconds || 4) * 600, Number(state.actionGapSeconds || 4) * 1400)

const result = await page.evaluate(`
  const selector = __args[0];
  const stepDelayMs = Number(__args[1] || 1000);
  const actionGap = Number(__args[2] || 0);
  const batchId = String(__args[3] || '');
  const batchIndex = Number(__args[4]);
  function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function xpathOne(xpath, root) {
    const result = document.evaluate(xpath, root || document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    return result.singleNodeValue || null;
  }
  // Bài đã được thích từ trước (nút đang ở trạng thái đã bấm) thì không bấm: bấm lần nữa là bỏ thích.
  function alreadyLiked(post, btn) {
    if (btn.getAttribute('aria-pressed') === 'true') return true;
    const own = String(btn.getAttribute('aria-label') || '').trim().toLowerCase();
    if (own.startsWith('gỡ') || own.startsWith('remove')) return true;
    const buttons = post.querySelectorAll('[role="button"][aria-label]');
    for (const b of buttons) {
      const label = String(b.getAttribute('aria-label') || '').trim().toLowerCase();
      if (label.startsWith('gỡ thích') || label.startsWith('gỡ cảm xúc') || label.startsWith('remove like') || label.startsWith('remove reaction')) return true;
    }
    return false;
  }
  function findCurrentPost() {
    const current = document.querySelector('[data-aka-newsfeed-current="1"]');
    if (current) return current;
    if (batchId && batchIndex >= 0) {
      return document.querySelector('[data-aka-newsfeed-batch-id="' + batchId + '"][data-aka-newsfeed-batch-index="' + batchIndex + '"]');
    }
    return null;
  }
  try {
    const post = findCurrentPost();
    if (!post) return { clicked: false, skipReason: 'Không tìm thấy post newsfeed hiện tại' };
    const likeBtn = xpathOne(selector, post);
    if (!likeBtn) return { clicked: false, skipReason: 'Không tìm thấy nút Thích trong post hiện tại' };
    if (alreadyLiked(post, likeBtn)) return { clicked: false, alreadyLiked: true, skipReason: 'Bài đã được thích từ trước' };
    const rect = likeBtn.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) likeBtn.scrollIntoView(false);
    await delay(stepDelayMs);
    likeBtn.click();
    await delay(stepDelayMs + actionGap);
    return { clicked: true };
  } catch (e) {
    return { clicked: false, skipReason: e && e.message ? e.message : String(e) };
  }
`, selectors.like, state.stepDelayMs, actionGap, state.newsfeedCurrentBatchId || '', Number(state.newsfeedCurrentBatchIndex ?? -1)).catch(e => ({
  clicked: false,
  skipReason: e && e.message ? e.message : String(e)
}))

if (result.clicked !== true) {
  const skipReason = result.skipReason || 'không tìm thấy hoặc không click được nút Thích'
  helpers.log('Bỏ qua like newsfeed: ' + skipReason)
  return { liked: false, skipReason, alreadyLiked: result.alreadyLiked === true }
}

state.remainingLike = Math.max(0, Number(state.remainingLike || 0) - 1)
state.likeDone = Number(state.likeDone || 0) + 1
helpers.log('Đã like bài newsfeed của ' + (post.targetName || 'người đăng'))
return {
  liked: true,
  targetName: post.targetName || '',
  targetUid: post.targetUid || '',
  postContent: post.postContent || ''
}

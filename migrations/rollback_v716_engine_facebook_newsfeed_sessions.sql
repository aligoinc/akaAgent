-- Gỡ V716: trả 5 block lướt newsfeed (bản "[engine]" 2886, 2887, 2891, 2898, 2899 và bộ cũ 2700, 2701, 2705, 2712, 2713) cùng md5 đã duyệt của dòng danh mục bước
-- block thích về bản trước V716. Chỉ chạy khi các block đang đúng bản V716 (đã ai sửa sau V716 thì dừng). SINH TỪ scripts/build-v716-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2886 AND name = '[engine] fb_newsfeed_init_state' AND md5(code) = '8121f8775f4bdb6c193b3864c7c780d7')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2700 AND name = 'fb_newsfeed_init_state' AND md5(code) = '8121f8775f4bdb6c193b3864c7c780d7') THEN
    RAISE EXCEPTION 'Gỡ V716: block 2886 / 2700 (init_state) không đúng bản cần có (md5 8121f8775f4bdb6c193b3864c7c780d7)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2887 AND name = '[engine] fb_newsfeed_select_next_post' AND md5(code) = 'cc95a232175bb9e85e6a30a58a13f68d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2701 AND name = 'fb_newsfeed_select_next_post' AND md5(code) = 'cc95a232175bb9e85e6a30a58a13f68d') THEN
    RAISE EXCEPTION 'Gỡ V716: block 2887 / 2701 (select_next_post) không đúng bản cần có (md5 cc95a232175bb9e85e6a30a58a13f68d)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2891 AND name = '[engine] fb_newsfeed_like_post' AND md5(code) = 'a05d65bfccf999e7f838f8083a9d975d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2705 AND name = 'fb_newsfeed_like_post' AND md5(code) = 'a05d65bfccf999e7f838f8083a9d975d') THEN
    RAISE EXCEPTION 'Gỡ V716: block 2891 / 2705 (like_post) không đúng bản cần có (md5 a05d65bfccf999e7f838f8083a9d975d)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2898 AND name = '[engine] fb_newsfeed_advance_cursor' AND md5(code) = '63be7f105a8547336258eea124c83505')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2712 AND name = 'fb_newsfeed_advance_cursor' AND md5(code) = '63be7f105a8547336258eea124c83505') THEN
    RAISE EXCEPTION 'Gỡ V716: block 2898 / 2712 (advance_cursor) không đúng bản cần có (md5 63be7f105a8547336258eea124c83505)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2899 AND name = '[engine] fb_newsfeed_finalize' AND md5(code) = '871a4280722e3a9acca872d5c2a0876d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2713 AND name = 'fb_newsfeed_finalize' AND md5(code) = '871a4280722e3a9acca872d5c2a0876d') THEN
    RAISE EXCEPTION 'Gỡ V716: block 2899 / 2713 (finalize) không đúng bản cần có (md5 871a4280722e3a9acca872d5c2a0876d)';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
const timeMinutes = Math.max(1, Math.floor(Number(vars.newsfeedTimeMinutes || input.newsfeedTimeMinutes || 20)))
const likeEnabled = vars.enablePostLike === true || input.enablePostLike === true
const commentEnabled = vars.enableComment === true || input.enableComment === true
const likeKind = String(vars.newsfeedLikeKind || input.newsfeedLikeKind || '').trim()
const commentKind = String(vars.newsfeedCommentKind || input.newsfeedCommentKind || '').trim()
const likeLimit = likeEnabled ? Math.max(0, Math.floor(Number(vars.newsfeedLikeLimit ?? input.newsfeedLikeLimit ?? 10))) : 0
const commentLimit = commentEnabled ? Math.max(0, Math.floor(Number(vars.newsfeedCommentLimit ?? input.newsfeedCommentLimit ?? 10))) : 0
const allowLike = vars.allowNewsfeedLike !== false
const allowComment = vars.allowNewsfeedComment !== false
const remainingLike = allowLike ? likeLimit : 0
const remainingComment = allowComment ? commentLimit : 0

vars.newsfeedState = {
  startedAt: Date.now(),
  maxMs: timeMinutes * 60000,
  cursor: 0,
  lastCount: 0,
  stepDelayMs: 1000,
  loadPostDelayMs: 5000,
  actionGapSeconds: 4,
  tcRead: 3,
  timeRead100WordsMin: 20,
  tcWrite: 3,
  timeWrite100WordsMin: 90,
  likeEnabled,
  commentEnabled,
  likeKind,
  commentKind,
  commentContent: String(vars.newsfeedCommentContent || input.newsfeedCommentContent || ''),
  commentUseAI: vars.newsfeedCommentUseAI === true || input.newsfeedCommentUseAI === true,
  remainingLike,
  remainingComment,
  likeDone: 0,
  commentDone: 0,
  shouldContinue: remainingLike > 0 || remainingComment > 0,
  currentPost: null
}
helpers.log('Bắt đầu lướt newsfeed trong ' + timeMinutes + ' phút')
return {
  ok: true,
  shouldContinue: vars.newsfeedState.shouldContinue,
  remainingLike,
  remainingComment
}
$v716$
 WHERE id = 2886 AND md5(code) = '8121f8775f4bdb6c193b3864c7c780d7';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2700 AND e.id = 2886 AND md5(s.code) = '8121f8775f4bdb6c193b3864c7c780d7';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = 'b37265faa06b09328f03cf396cada23f', engine_md5_at_copy = 'b37265faa06b09328f03cf396cada23f'
 WHERE engine_block_id = 2886 AND source_block_id = 2700;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
const state = vars.newsfeedState || {}
if (state.shouldContinue !== true) return { hasPost: false, skipped: true }

const selectors = {
  post: await helpers.element('fb_newsfeed_post')
}

const result = await page.evaluate(`
  const selector = __args[0];
  const cursor = Number(__args[1] || 0);
  const batchIdArg = String(__args[2] || '');
  const batchIndexArg = Number(__args[3] || 0);
  const batchSizeArg = Number(__args[4] || 0);
  const loadPostDelayMs = Number(__args[5] || 5000);

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  function xpathAll(xpath, root) {
    const out = [];
    const result = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i));
    return out.filter(Boolean);
  }
  function clearCurrent() {
    try {
      document.querySelectorAll('[data-aka-newsfeed-current="1"]').forEach(el => el.removeAttribute('data-aka-newsfeed-current'));
    } catch {}
  }
  function clearBatch() {
    try {
      document.querySelectorAll('[data-aka-newsfeed-batch-id]').forEach(el => {
        el.removeAttribute('data-aka-newsfeed-batch-id');
        el.removeAttribute('data-aka-newsfeed-batch-index');
        el.removeAttribute('data-aka-newsfeed-batch-raw-index');
      });
    } catch {}
  }
  function makeBatchId() {
    return 'batch-' + Date.now() + '-' + Math.floor(Math.random() * 1000000);
  }
  function findBatchPost(batchId, batchIndex) {
    return document.querySelector('[data-aka-newsfeed-batch-id="' + batchId + '"][data-aka-newsfeed-batch-index="' + batchIndex + '"]');
  }

  let batchId = batchIdArg;
  let batchIndex = batchIndexArg;
  let batchSize = batchSizeArg;
  let batchRawCount = Number(__args[6] || 0);
  let batchStartCursor = cursor;

  if (!batchId || batchIndex >= batchSize) {
    clearBatch();
    clearCurrent();
    let posts = xpathAll(selector, document);
    if (posts.length === 0) {
      return { hasPost: false, total: 0, postIndex: cursor + 1, nextCursor: cursor, batchId: '', batchIndex: 0, batchSize: 0, batchRawCount: 0, batchStartCursor: cursor };
    }

    if (cursor >= posts.length) {
      posts[posts.length - 1].scrollIntoView(true);
      await delay(loadPostDelayMs);
      posts = xpathAll(selector, document);
    }

    if (cursor >= posts.length) {
      return { hasPost: false, total: posts.length, postIndex: cursor + 1, nextCursor: cursor, batchId: '', batchIndex: 0, batchSize: 0, batchRawCount: posts.length, batchStartCursor: cursor };
    }

    batchId = makeBatchId();
    batchIndex = 0;
    batchStartCursor = cursor;
    batchRawCount = posts.length;
    batchSize = Math.max(0, posts.length - cursor);

    for (let i = cursor; i < posts.length; i++) {
      const post = posts[i];
      post.setAttribute('data-aka-newsfeed-batch-id', batchId);
      post.setAttribute('data-aka-newsfeed-batch-index', String(i - cursor));
      post.setAttribute('data-aka-newsfeed-batch-raw-index', String(i));
    }
  }

  const post = findBatchPost(batchId, batchIndex);
  const postIndex = batchStartCursor + batchIndex + 1;
  const nextBatchIndex = batchIndex + 1;
  if (!post) {
    clearCurrent();
    return {
      hasPost: true,
      readablePost: false,
      skipped: true,
      skipReason: 'Không tìm thấy post newsfeed trong batch hiện tại',
      total: batchRawCount,
      postIndex,
      nextCursor: cursor,
      batchId,
      batchIndex: nextBatchIndex,
      batchSize,
      batchRawCount,
      batchStartCursor
    };
  }
  clearCurrent();
  post.setAttribute('data-aka-newsfeed-current', '1');
  post.scrollIntoView(false);
  return {
    hasPost: true,
    total: batchRawCount,
    postIndex,
    nextCursor: cursor,
    batchId,
    batchIndex: nextBatchIndex,
    batchSize,
    batchRawCount,
    batchStartCursor
  };
`, selectors.post, state.cursor, state.newsfeedBatchId || '', state.newsfeedBatchIndex || 0, state.newsfeedBatchSize || 0, state.loadPostDelayMs, state.newsfeedBatchRawCount || 0).catch(() => ({
  hasPost: false,
  total: Number(state.lastCount || 0),
  postIndex: Number(state.cursor || 0) + 1,
  nextCursor: Number(state.cursor || 0),
  batchId: '',
  batchIndex: 0,
  batchSize: 0,
  batchRawCount: Number(state.lastCount || 0),
  batchStartCursor: Number(state.cursor || 0)
}))

state.newsfeedBatchId = String(result.batchId || '')
state.newsfeedBatchIndex = Number(result.batchIndex || 0)
state.newsfeedBatchSize = Number(result.batchSize || 0)
state.newsfeedBatchRawCount = Number(result.batchRawCount || result.total || 0)
state.newsfeedBatchStartCursor = Number(result.batchStartCursor ?? state.cursor ?? 0)
state.newsfeedCurrentBatchId = result.hasPost === true ? String(result.batchId || '') : ''
state.newsfeedCurrentBatchIndex = result.hasPost === true ? Math.max(0, Number(result.batchIndex || 1) - 1) : -1
state.lastCount = Number(result.total || state.lastCount || 0)
if (result.hasPost !== true) {
  state.shouldContinue = false
  state.currentPost = null
  helpers.log('Không có post newsfeed mới để xử lý')
}
return result
$v716$
 WHERE id = 2887 AND md5(code) = 'cc95a232175bb9e85e6a30a58a13f68d';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2701 AND e.id = 2887 AND md5(s.code) = 'cc95a232175bb9e85e6a30a58a13f68d';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '0210577bdd0ad903ec293a4c049cd999', engine_md5_at_copy = '0210577bdd0ad903ec293a4c049cd999'
 WHERE engine_block_id = 2887 AND source_block_id = 2701;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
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
    likeBtn.scrollIntoView(false);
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
  return { liked: false, skipReason }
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
$v716$
 WHERE id = 2891 AND md5(code) = 'a05d65bfccf999e7f838f8083a9d975d';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2705 AND e.id = 2891 AND md5(s.code) = 'a05d65bfccf999e7f838f8083a9d975d';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '574f7c5c2a81bae0cde37f68a0cad089', engine_md5_at_copy = '574f7c5c2a81bae0cde37f68a0cad089'
 WHERE engine_block_id = 2891 AND source_block_id = 2705;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
const state = vars.newsfeedState || {}
const elapsedMs = Date.now() - Number(state.startedAt || Date.now())
state.shouldContinue = elapsedMs < Number(state.maxMs || 0) && (Number(state.remainingLike || 0) > 0 || Number(state.remainingComment || 0) > 0)
if (state.shouldContinue === true) {
  const batchIndex = Number(state.newsfeedBatchIndex || 0)
  const batchSize = Number(state.newsfeedBatchSize || 0)
  if (batchSize > 0 && batchIndex >= batchSize) {
    const result = await page.evaluate(`
      const batchId = String(__args[0] || '');
      const batchSize = Number(__args[1] || 0);
      const batchRawCount = Number(__args[2] || 0);
      const loadPostDelayMs = Number(__args[3] || 5000);
      function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
      function clearBatch() {
        try {
          document.querySelectorAll('[data-aka-newsfeed-batch-id]').forEach(el => {
            el.removeAttribute('data-aka-newsfeed-batch-id');
            el.removeAttribute('data-aka-newsfeed-batch-index');
            el.removeAttribute('data-aka-newsfeed-batch-raw-index');
          });
        } catch {}
      }
      try {
        const lastIndex = Math.max(0, batchSize - 1);
        const lastPost = document.querySelector('[data-aka-newsfeed-batch-id="' + batchId + '"][data-aka-newsfeed-batch-index="' + lastIndex + '"]');
        if (lastPost) {
          lastPost.scrollIntoView(true);
          await delay(loadPostDelayMs);
        }
        clearBatch();
        return { cursor: batchRawCount, batchCleared: true };
      } catch {
        clearBatch();
        return { cursor: batchRawCount, batchCleared: true };
      }
    `, state.newsfeedBatchId || '', batchSize, state.newsfeedBatchRawCount || state.lastCount || state.cursor || 0, state.loadPostDelayMs).catch(() => ({
      cursor: Number(state.newsfeedBatchRawCount || state.lastCount || state.cursor || 0),
      batchCleared: true
    }))

    state.cursor = Number(result.cursor || state.cursor || 0)
    state.newsfeedBatchId = ''
    state.newsfeedBatchIndex = 0
    state.newsfeedBatchSize = 0
    state.newsfeedBatchRawCount = 0
    state.newsfeedBatchStartCursor = state.cursor
    state.newsfeedCurrentBatchId = ''
    state.newsfeedCurrentBatchIndex = -1
  }
}
return {
  shouldContinue: state.shouldContinue,
  elapsedMs,
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0),
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0)
}
$v716$
 WHERE id = 2898 AND md5(code) = '63be7f105a8547336258eea124c83505';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2712 AND e.id = 2898 AND md5(s.code) = '63be7f105a8547336258eea124c83505';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '16887a33d5593b1668af511d36ee5f0a', engine_md5_at_copy = '16887a33d5593b1668af511d36ee5f0a'
 WHERE engine_block_id = 2898 AND source_block_id = 2712;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
const state = vars.newsfeedState || {}
return {
  ok: true,
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0),
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0)
}
$v716$
 WHERE id = 2899 AND md5(code) = '871a4280722e3a9acca872d5c2a0876d';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2713 AND e.id = 2899 AND md5(s.code) = '871a4280722e3a9acca872d5c2a0876d';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = 'e50f1dae914863609917bace6b8bff8e', engine_md5_at_copy = 'e50f1dae914863609917bace6b8bff8e'
 WHERE engine_block_id = 2899 AND source_block_id = 2713;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '574f7c5c2a81bae0cde37f68a0cad089', updated_at = now()
 WHERE id = 21 AND block_id = 2891 AND reviewed_code_md5 = 'a05d65bfccf999e7f838f8083a9d975d';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2886 AND name = '[engine] fb_newsfeed_init_state' AND md5(code) = 'b37265faa06b09328f03cf396cada23f')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2700 AND name = 'fb_newsfeed_init_state' AND md5(code) = 'b37265faa06b09328f03cf396cada23f') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: block 2886 / 2700 (init_state) không đúng bản cần có (md5 b37265faa06b09328f03cf396cada23f)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2887 AND name = '[engine] fb_newsfeed_select_next_post' AND md5(code) = '0210577bdd0ad903ec293a4c049cd999')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2701 AND name = 'fb_newsfeed_select_next_post' AND md5(code) = '0210577bdd0ad903ec293a4c049cd999') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: block 2887 / 2701 (select_next_post) không đúng bản cần có (md5 0210577bdd0ad903ec293a4c049cd999)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2891 AND name = '[engine] fb_newsfeed_like_post' AND md5(code) = '574f7c5c2a81bae0cde37f68a0cad089')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2705 AND name = 'fb_newsfeed_like_post' AND md5(code) = '574f7c5c2a81bae0cde37f68a0cad089') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: block 2891 / 2705 (like_post) không đúng bản cần có (md5 574f7c5c2a81bae0cde37f68a0cad089)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2898 AND name = '[engine] fb_newsfeed_advance_cursor' AND md5(code) = '16887a33d5593b1668af511d36ee5f0a')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2712 AND name = 'fb_newsfeed_advance_cursor' AND md5(code) = '16887a33d5593b1668af511d36ee5f0a') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: block 2898 / 2712 (advance_cursor) không đúng bản cần có (md5 16887a33d5593b1668af511d36ee5f0a)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2899 AND name = '[engine] fb_newsfeed_finalize' AND md5(code) = 'e50f1dae914863609917bace6b8bff8e')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2713 AND name = 'fb_newsfeed_finalize' AND md5(code) = 'e50f1dae914863609917bace6b8bff8e') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: block 2899 / 2713 (finalize) không đúng bản cần có (md5 e50f1dae914863609917bace6b8bff8e)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 21 AND reviewed_code_md5 IS DISTINCT FROM '574f7c5c2a81bae0cde37f68a0cad089') THEN
    RAISE EXCEPTION 'Gỡ V716 postflight: danh mục bước của block thích chưa về md5 trước V716';
  END IF;
END $post$;

COMMIT;

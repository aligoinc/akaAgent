-- V716: lướt newsfeed Facebook (đợt 1 của docs/FB_NEWSFEED_LAG_PLAN.md, 03/12/2026): lượt lướt chia thành phiên lướt ngắn ngẫu nhiên, nghỉ rồi tải
-- lại trang chủ; chọn bài theo dấu trên bài thay cho số thứ tự (hết lỗi "hết bài" giả ở bài thứ 22–41 rồi quay rỗng tới hết giờ); cuộn dần;
-- không bấm Thích bài đã thích; xong lượt tải lại trang chủ. Sửa cả bản "[engine]" (2886, 2887, 2891, 2898, 2899, workflow 325) lẫn bộ cũ
-- (2700, 2701, 2705, 2712, 2713, workflow 238), hai bộ giống hệt nhau; md5 đã duyệt của dòng danh mục bước block thích (id 21).
-- SINH TỪ scripts/build-v716-sql.cjs, không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Gỡ: rollback_v716_engine_facebook_newsfeed_sessions.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration_v716_%') THEN
      RAISE EXCEPTION 'V716 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2886 AND name = '[engine] fb_newsfeed_init_state' AND md5(code) = 'b37265faa06b09328f03cf396cada23f')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2700 AND name = 'fb_newsfeed_init_state' AND md5(code) = 'b37265faa06b09328f03cf396cada23f') THEN
    RAISE EXCEPTION 'V716: block 2886 / 2700 (init_state) không đúng bản cần có (md5 b37265faa06b09328f03cf396cada23f)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2887 AND name = '[engine] fb_newsfeed_select_next_post' AND md5(code) = '0210577bdd0ad903ec293a4c049cd999')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2701 AND name = 'fb_newsfeed_select_next_post' AND md5(code) = '0210577bdd0ad903ec293a4c049cd999') THEN
    RAISE EXCEPTION 'V716: block 2887 / 2701 (select_next_post) không đúng bản cần có (md5 0210577bdd0ad903ec293a4c049cd999)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2891 AND name = '[engine] fb_newsfeed_like_post' AND md5(code) = '574f7c5c2a81bae0cde37f68a0cad089')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2705 AND name = 'fb_newsfeed_like_post' AND md5(code) = '574f7c5c2a81bae0cde37f68a0cad089') THEN
    RAISE EXCEPTION 'V716: block 2891 / 2705 (like_post) không đúng bản cần có (md5 574f7c5c2a81bae0cde37f68a0cad089)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2898 AND name = '[engine] fb_newsfeed_advance_cursor' AND md5(code) = '16887a33d5593b1668af511d36ee5f0a')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2712 AND name = 'fb_newsfeed_advance_cursor' AND md5(code) = '16887a33d5593b1668af511d36ee5f0a') THEN
    RAISE EXCEPTION 'V716: block 2898 / 2712 (advance_cursor) không đúng bản cần có (md5 16887a33d5593b1668af511d36ee5f0a)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2899 AND name = '[engine] fb_newsfeed_finalize' AND md5(code) = 'e50f1dae914863609917bace6b8bff8e')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2713 AND name = 'fb_newsfeed_finalize' AND md5(code) = 'e50f1dae914863609917bace6b8bff8e') THEN
    RAISE EXCEPTION 'V716: block 2899 / 2713 (finalize) không đúng bản cần có (md5 e50f1dae914863609917bace6b8bff8e)';
  END IF;
  IF (SELECT count(*) FROM public.auto_engine_block_copies WHERE (engine_block_id, source_block_id) IN ((2886, 2700), (2887, 2701), (2891, 2705), (2898, 2712), (2899, 2713))) <> 5 THEN
    RAISE EXCEPTION 'V716: sổ chép block engine khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 21 AND block_id = 2891 AND commit_level = 1
      AND send_ops = '[]'::jsonb AND reviewed_code_md5 = '574f7c5c2a81bae0cde37f68a0cad089')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id IN (2886, 2887, 2891, 2898, 2899) AND id <> 21) THEN
    RAISE EXCEPTION 'V716: danh mục bước của các block newsfeed khác bản đã đọc';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET updated_at = now(), code = $v716$// Số phút / số lượt không phải số (chuỗi lạ, NaN) thì dùng mặc định / 0, không để lượt không bao giờ hết giờ.
const finiteOr = (value, fallback) => { const n = Number(value); return Number.isFinite(n) ? n : fallback }
const timeMinutes = Math.max(1, Math.floor(finiteOr(vars.newsfeedTimeMinutes || input.newsfeedTimeMinutes || 20, 20)))
const likeEnabled = vars.enablePostLike === true || input.enablePostLike === true
const commentEnabled = vars.enableComment === true || input.enableComment === true
const likeKind = String(vars.newsfeedLikeKind || input.newsfeedLikeKind || '').trim()
const commentKind = String(vars.newsfeedCommentKind || input.newsfeedCommentKind || '').trim()
const likeLimit = likeEnabled ? Math.max(0, Math.floor(finiteOr(vars.newsfeedLikeLimit ?? input.newsfeedLikeLimit ?? 10, 0))) : 0
const commentLimit = commentEnabled ? Math.max(0, Math.floor(finiteOr(vars.newsfeedCommentLimit ?? input.newsfeedCommentLimit ?? 10, 0))) : 0
const allowLike = vars.allowNewsfeedLike !== false
const allowComment = vars.allowNewsfeedComment !== false
const remainingLike = allowLike ? likeLimit : 0
const remainingComment = allowComment ? commentLimit : 0

// Một lượt lướt chia thành nhiều phiên lướt ngắn: mỗi phiên dài ngẫu nhiên SESSION_POSTS bài hoặc SESSION_MINUTES phút (cái nào tới
// trước), hết phiên thì nghỉ ngẫu nhiên SESSION_REST_SECONDS rồi tải lại trang chủ (block cuối vòng). Mọi khoảng đều lấy ngẫu nhiên.
const newsfeedSession = {
  postsMin: 12,
  postsMax: 30,
  minutesMin: 8,
  minutesMax: 20,
  restSecondsMin: 20,
  restSecondsMax: 90,
  loadMoreTriesMin: 1,
  loadMoreTriesMax: 3,
  loadMoreWaitMsMin: 3000,
  loadMoreWaitMsMax: 8000,
  reloadSettleMsMin: 3000,
  reloadSettleMsMax: 6000,
  emptySessionsToStop: 2,
  seenKeysMax: 600
}
const now = Date.now()

vars.newsfeedState = {
  startedAt: now,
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
  currentPost: null,
  session: newsfeedSession,
  sessionIndex: 1,
  sessionStartedAt: now,
  sessionPostLimit: helpers.randomBetween(newsfeedSession.postsMin, newsfeedSession.postsMax),
  sessionMaxMs: helpers.randomBetween(newsfeedSession.minutesMin * 60000, newsfeedSession.minutesMax * 60000),
  sessionPosts: 0,
  sessionNoNewPost: false,
  emptySessions: 0,
  seenKeys: [],
  postsTotal: 0,
  skippedSeen: 0,
  reloads: 0,
  restMsTotal: 0,
  endReason: ''
}
helpers.log('Bắt đầu lướt newsfeed trong ' + timeMinutes + ' phút')
return {
  ok: true,
  shouldContinue: vars.newsfeedState.shouldContinue,
  remainingLike,
  remainingComment,
  sessionPostLimit: vars.newsfeedState.sessionPostLimit,
  sessionMaxMs: vars.newsfeedState.sessionMaxMs
}
$v716$
 WHERE id = 2886 AND md5(code) = 'b37265faa06b09328f03cf396cada23f';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2700 AND e.id = 2886 AND md5(s.code) = 'b37265faa06b09328f03cf396cada23f';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '8121f8775f4bdb6c193b3864c7c780d7', engine_md5_at_copy = '8121f8775f4bdb6c193b3864c7c780d7'
 WHERE engine_block_id = 2886 AND source_block_id = 2700;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$const state = vars.newsfeedState || {}
state.currentPost = null
if (state.shouldContinue !== true) return { hasPost: false, skipped: true }

// Chọn bài theo dấu gắn trên bài, không theo số thứ tự: Facebook gỡ bài cũ khỏi trang khi lướt xuống nên đếm số thứ tự sẽ lệch và báo
// "hết bài" giả ở khoảng bài thứ 22–41. Bài đã xử lý được nhớ theo khoá (link người đăng + đoạn đầu nội dung) suốt lượt, kể cả sau khi
// tải lại trang chủ ở phiên sau. Tới bài kế bằng nhiều lần cuộn ngắn. Hết bài mới: cuộn thêm vài lần, mỗi lần chờ ngẫu nhiên; vẫn không
// có thì báo để block cuối vòng kết thúc phiên (không cuộn xuống cuối trang mãi như trước).
const cfg = state.session || {}
const selectors = {
  post: await helpers.element('fb_newsfeed_post'),
  author: await helpers.element('fb_newsfeed_post_author_link'),
  content: await helpers.element('fb_newsfeed_post_content'),
  like: await helpers.element('fb_newsfeed_like_button')
}
const loadTries = helpers.randomBetween(Number(cfg.loadMoreTriesMin || 1), Number(cfg.loadMoreTriesMax || 3))
const seenKeys = Array.isArray(state.seenKeys) ? state.seenKeys : []

const result = await page.evaluate(String.raw`
  const postSelector = __args[0];
  const authorSelector = __args[1];
  const contentSelector = __args[2];
  const seen = new Set(Array.isArray(__args[3]) ? __args[3] : []);
  const loadTries = Math.max(0, Number(__args[4] || 0));
  const waitMin = Math.max(500, Number(__args[5] || 3000));
  const waitMax = Math.max(waitMin, Number(__args[6] || 8000));
  const likeSelector = __args[7];

  function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function rand(min, max) { return Math.floor(min + Math.random() * (max - min + 1)); }
  function xpathAll(xpath, root) {
    const out = [];
    const res = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < res.snapshotLength; i++) out.push(res.snapshotItem(i));
    return out.filter(Boolean);
  }
  function xpathOne(xpath, root) {
    const res = document.evaluate(xpath, root || document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    return res.singleNodeValue || null;
  }
  function norm(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }
  // Phần tử khớp XPath bài nằm trong một phần tử khớp khác (bài được chia sẻ, khung bình luận) không phải bài riêng. Phần tử không có tên
  // người đăng lẫn nút Thích của chính nó (mọi thứ nằm trong các phần tử con khớp XPath) là khung chứa nhiều bài, không phải bài.
  function analyze() {
    const all = xpathAll(postSelector, document);
    const info = new Map();
    for (const p of all) {
      const nested = all.filter(q => q !== p && p.contains(q));
      // Bình luận hiện dưới bài là role=article, có thể không khớp XPath bài: tên / nút Thích trong đó cũng không phải của bài.
      for (const a of p.querySelectorAll('[role="article"]')) if (a !== p && !nested.includes(a)) nested.push(a);
      const inNested = el => nested.some(q => q.contains(el));
      const authors = xpathAll(authorSelector, p);
      const own = authors.find(a => !inNested(a)) || null;
      const ownLike = likeSelector ? xpathAll(likeSelector, p).some(b => !inNested(b)) : false;
      info.set(p, { own, first: authors[0] || null, container: nested.length > 0 && !own && !ownLike });
    }
    const posts = all.filter(p => !info.get(p).container && !all.some(q => q !== p && !info.get(q).container && q.contains(p)));
    return { posts, info };
  }
  let analysis = { posts: [], info: new Map() };
  function authorKey(post) {
    const meta = analysis.info.get(post);
    const a = meta ? meta.own : xpathOne(authorSelector, post);
    // Tên người đăng đầu tiên trong bài phải là của chính bài (bước đọc bài lấy tên đầu tiên); chưa vậy (đầu bài chưa tải) thì chưa chọn.
    if (!a || (meta && meta.first !== a)) return '';
    const href = a.getAttribute('href') || '';
    try {
      const url = new URL(href, location.origin);
      const id = url.searchParams.get('id');
      return (url.pathname.replace(/\/+$/, '') + (id ? '?id=' + id : '')).toLowerCase();
    } catch {
      return norm(href).toLowerCase();
    }
  }
  // Chữ làm khoá: đọc bằng textContent và bỏ hết khoảng trắng. innerText đổi theo việc phần tử đang được vẽ hay chưa (bài nhiều dòng: có /
  // không có khoảng trắng giữa hai dòng) nên cùng một bài ra hai khoá và bị chọn lại sau khi tải lại trang.
  function keyText(el) { return String(el ? el.textContent : '').replace(/\s+/g, ''); }
  function postKey(post) {
    const author = authorKey(post);
    if (!author) return '';
    const text = keyText(xpathOne(contentSelector, post)).slice(0, 80);
    if (text) return author + '|' + text;
    return author + '|#' + keyText(post).slice(0, 120);
  }
  function clearCurrent() {
    try {
      document.querySelectorAll('[data-aka-newsfeed-current="1"]').forEach(el => el.removeAttribute('data-aka-newsfeed-current'));
    } catch {}
  }
  // Bài kế: bài đầu tiên (theo thứ tự trên trang) chưa xử lý, không nằm hẳn phía trên khung nhìn (bài đã lướt qua thì không quay lại).
  function pick() {
    analysis = analyze();
    const posts = analysis.posts;
    let skippedSeen = 0;
    let notReady = 0;
    let passed = 0;
    for (const post of posts) {
      if (post.getAttribute('data-aka-newsfeed-seen') === '1') continue;
      if (post.getBoundingClientRect().bottom <= 0) {
        post.setAttribute('data-aka-newsfeed-seen', '1');
        passed++;
        continue;
      }
      const key = postKey(post);
      if (!key) { notReady++; continue; }
      if (seen.has(key)) {
        post.setAttribute('data-aka-newsfeed-seen', '1');
        skippedSeen++;
        continue;
      }
      return { post, key, total: posts.length, skippedSeen, notReady, passed };
    }
    return { post: null, key: '', total: posts.length, skippedSeen, notReady, passed, last: posts[posts.length - 1] || null };
  }
  // Cuộn nhiều đoạn ngắn, khoảng cách và nhịp ngẫu nhiên. Cuộn không tác dụng (trang không cuộn bằng cửa sổ) thì nhảy thẳng như trước.
  async function scrollUntil(done, maxMs) {
    const started = Date.now();
    let steps = 0;
    let stuck = 0;
    while (steps < 80 && Date.now() - started < maxMs) {
      const delta = done();
      if (delta === 0) return { steps, jumped: false };
      const before = window.scrollY;
      window.scrollBy(0, Math.sign(delta) * Math.min(Math.abs(delta), rand(90, 340)));
      steps++;
      await delay(rand(40, 180));
      if (Math.abs(window.scrollY - before) < 1) {
        stuck++;
        if (stuck >= 2) return { steps, jumped: false, stuck: true };
      } else {
        stuck = 0;
      }
    }
    return { steps, jumped: false, timedOut: true };
  }
  async function scrollToPost(post) {
    const offset = rand(60, 160);
    const res = await scrollUntil(() => {
      if (!post.isConnected) return 0;
      const diff = post.getBoundingClientRect().top - offset;
      return Math.abs(diff) < 40 ? 0 : diff;
    }, 20000);
    if (post.isConnected) {
      const top = post.getBoundingClientRect().top;
      if (top < -200 || top > window.innerHeight - 120) { post.scrollIntoView(true); res.jumped = true; }
    }
    await delay(rand(300, 900));
    return res;
  }
  async function loadMore(last) {
    // Cuộn tới khi bài cuối đang có nằm gần đáy khung nhìn (Facebook tải thêm bài), hoặc tới đáy trang.
    // Có bài cuối thì xét theo bài cuối (trang cuộn bằng cửa sổ hay bằng khung riêng đều đúng); không có thì cuộn cửa sổ tới đáy trang.
    const res = await scrollUntil(() => {
      if (last && last.isConnected) {
        const gap = last.getBoundingClientRect().bottom - window.innerHeight * 0.9;
        return gap <= 0 ? 0 : gap;
      }
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (window.scrollY >= maxScroll - 2) return 0;
      return rand(Math.round(window.innerHeight * 0.6), Math.round(window.innerHeight * 1.2));
    }, 15000);
    if (res.stuck && last && last.isConnected) { last.scrollIntoView(true); res.jumped = true; }
    if (res.steps === 0) {
      // Bài cuối đã nằm trong khung nhìn nên không cuộn gì: cuộn lên rồi xuống một chút trên đúng khung đang cuộn để trang tải thêm bài.
      let box = last && last.isConnected ? last.parentElement : null;
      while (box && box !== document.body && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      const target = box && box !== document.body ? box : (document.scrollingElement || document.documentElement);
      const d = rand(60, 180);
      target.scrollTop = Math.max(0, target.scrollTop - d);
      await delay(rand(150, 400));
      target.scrollTop = target.scrollTop + d + rand(0, 120);
      res.nudged = true;
    }
    await delay(rand(waitMin, waitMax));
    return res;
  }

  clearCurrent();
  let found = pick();
  let tries = 0;
  let scrollSteps = 0;
  let skippedSeen = found.skippedSeen;
  let passed = found.passed;
  while (!found.post && tries < loadTries) {
    tries++;
    const res = await loadMore(found.last);
    scrollSteps += res.steps;
    found = pick();
    skippedSeen += found.skippedSeen;
    passed += found.passed;
  }
  if (!found.post && found.notReady > 0) {
    // Có bài vừa hiện mà chưa đọc được (khung đang tải): chờ thêm một chút rồi xem lại trước khi báo hết bài.
    await delay(rand(1500, 3000));
    found = pick();
    skippedSeen += found.skippedSeen;
    passed += found.passed;
  }
  if (!found.post) {
    return { hasPost: false, noNewPost: true, total: found.total, notReady: found.notReady, skippedSeen, passed, loadTries: tries, scrollSteps };
  }
  found.post.setAttribute('data-aka-newsfeed-seen', '1');
  found.post.setAttribute('data-aka-newsfeed-current', '1');
  const moved = await scrollToPost(found.post);
  scrollSteps += moved.steps;
  return {
    hasPost: true,
    key: found.key,
    total: found.total,
    notReady: found.notReady,
    skippedSeen,
    passed,
    loadTries: tries,
    scrollSteps,
    jumped: moved.jumped === true
  };
`, selectors.post, selectors.author, selectors.content, seenKeys, loadTries, cfg.loadMoreWaitMsMin, cfg.loadMoreWaitMsMax, selectors.like).catch(e => ({
  hasPost: false,
  noNewPost: true,
  error: e && e.message ? e.message : String(e)
}))

state.newsfeedBatchId = ''
state.newsfeedBatchIndex = 0
state.newsfeedBatchSize = 0
state.newsfeedCurrentBatchId = ''
state.newsfeedCurrentBatchIndex = -1
state.lastCount = Number(result.total || state.lastCount || 0)
state.skippedSeen = Number(state.skippedSeen || 0) + Number(result.skippedSeen || 0)
if (result.hasPost === true) {
  const keys = seenKeys.concat([String(result.key || '')])
  const max = Math.max(50, Number(cfg.seenKeysMax || 600))
  state.seenKeys = keys.length > max ? keys.slice(keys.length - max) : keys
  state.sessionPosts = Number(state.sessionPosts || 0) + 1
  state.postsTotal = Number(state.postsTotal || 0) + 1
} else {
  state.sessionNoNewPost = true
  helpers.log('Không có post newsfeed mới để xử lý')
}
return {
  ...result,
  key: undefined,
  postIndex: Number(state.postsTotal || 0),
  sessionIndex: Number(state.sessionIndex || 1),
  sessionPosts: Number(state.sessionPosts || 0)
}
$v716$
 WHERE id = 2887 AND md5(code) = '0210577bdd0ad903ec293a4c049cd999';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2701 AND e.id = 2887 AND md5(s.code) = '0210577bdd0ad903ec293a4c049cd999';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = 'cc95a232175bb9e85e6a30a58a13f68d', engine_md5_at_copy = 'cc95a232175bb9e85e6a30a58a13f68d'
 WHERE engine_block_id = 2887 AND source_block_id = 2701;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$
const state = vars.newsfeedState || {}
const post = state.currentPost || {}
const shouldRunLike = input.shouldLike === true || input.conditionResult === true || input.branch === 'true'
if (shouldRunLike !== true || state.remainingLike <= 0) return { liked: false }
const selectors = { like: await helpers.element('fb_newsfeed_like_button'), post: await helpers.element('fb_newsfeed_post') }
const actionGap = helpers.randomBetween(Number(state.actionGapSeconds || 4) * 600, Number(state.actionGapSeconds || 4) * 1400)

const result = await page.evaluate(`
  const selector = __args[0];
  const stepDelayMs = Number(__args[1] || 1000);
  const actionGap = Number(__args[2] || 0);
  const batchId = String(__args[3] || '');
  const batchIndex = Number(__args[4]);
  function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  const postSelector = __args[5];
  function xpathAll(xpath, root) {
    const out = [];
    const res = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < res.snapshotLength; i++) out.push(res.snapshotItem(i));
    return out.filter(Boolean);
  }
  // Chỉ nút của chính bài: bỏ nút nằm trong bài được chia sẻ / khung bình luận bên trong bài (nút Thích của bình luận).
  function nestedIn(post) {
    // XPath bài là đường dẫn tuyệt đối (//...) nên tìm cả trang: chỉ giữ phần tử nằm trong bài.
    const nested = postSelector ? xpathAll(postSelector, document).filter(q => q !== post && post.contains(q)) : [];
    for (const a of post.querySelectorAll('[role="article"]')) if (a !== post) nested.push(a);
    return el => nested.some(q => q.contains(el));
  }
  function ownLikeButton(post) {
    const inNested = nestedIn(post);
    return xpathAll(selector, post).find(b => !inNested(b)) || null;
  }
  // Bài đã được thích từ trước (nút đang ở trạng thái đã bấm) thì không bấm: bấm lần nữa là bỏ thích.
  function alreadyLiked(post, btn) {
    if (btn.getAttribute('aria-pressed') === 'true') return true;
    const own = String(btn.getAttribute('aria-label') || '').trim().toLowerCase();
    if (own.startsWith('gỡ') || own.startsWith('remove')) return true;
    const inNested = nestedIn(post);
    const buttons = Array.from(post.querySelectorAll('[role="button"][aria-label]')).filter(b => !inNested(b));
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
    const likeBtn = ownLikeButton(post);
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
`, selectors.like, state.stepDelayMs, actionGap, state.newsfeedCurrentBatchId || '', Number(state.newsfeedCurrentBatchIndex ?? -1), selectors.post).catch(e => ({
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
$v716$
 WHERE id = 2891 AND md5(code) = '574f7c5c2a81bae0cde37f68a0cad089';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2705 AND e.id = 2891 AND md5(s.code) = '574f7c5c2a81bae0cde37f68a0cad089';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = 'a05d65bfccf999e7f838f8083a9d975d', engine_md5_at_copy = 'a05d65bfccf999e7f838f8083a9d975d'
 WHERE engine_block_id = 2891 AND source_block_id = 2705;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$const state = vars.newsfeedState || {}
const cfg = state.session || {}
const startedAt = Number(state.startedAt || Date.now())
const maxMs = Number(state.maxMs || 0)
const remainingActions = () => Number(state.remainingLike || 0) > 0 || Number(state.remainingComment || 0) > 0
let elapsedMs = Date.now() - startedAt
let sessionEnd = ''
let restMs = 0
let reloaded = false
let reloadError = ''

function endRun(reason, message) {
  state.shouldContinue = false
  state.endReason = reason
  if (message) helpers.log(message)
}

// Hết thời gian đặt hoặc đủ lượt like / comment: kết thúc lượt. Không bao giờ bật lại cờ chạy tiếp mà block chọn bài đã tắt.
if (elapsedMs >= maxMs) {
  endRun('time_up', '')
} else if (!remainingActions()) {
  endRun('limit_reached', '')
} else if (state.shouldContinue === true && state.session) {
  const now = Date.now()
  if (state.sessionNoNewPost === true) sessionEnd = 'no_new_post'
  else if (Number(state.sessionPosts || 0) >= Number(state.sessionPostLimit || 0)) sessionEnd = 'post_limit'
  else if (now - Number(state.sessionStartedAt || startedAt) >= Number(state.sessionMaxMs || 0)) sessionEnd = 'session_time'

  if (sessionEnd) {
    // Phiên không có bài mới nào: đếm phiên rỗng liên tiếp; đủ số phiên rỗng thì kết thúc lượt (không cuộn rỗng tới hết giờ).
    state.emptySessions = Number(state.sessionPosts || 0) > 0 ? 0 : Number(state.emptySessions || 0) + 1
    if (state.emptySessions >= Math.max(1, Number(cfg.emptySessionsToStop || 2))) {
      endRun('no_more_posts', 'Không còn bài newsfeed mới, kết thúc lượt lướt')
    } else {
      // Hết phiên: nghỉ ngẫu nhiên rồi tải lại trang chủ, bắt đầu phiên mới (trang về trạng thái nhẹ như lúc mới mở).
      restMs = Math.max(0, Math.min(
        helpers.randomBetween(Number(cfg.restSecondsMin || 20) * 1000, Number(cfg.restSecondsMax || 90) * 1000),
        maxMs - elapsedMs
      ))
      await helpers.sleep(restMs, signal)
      state.restMsTotal = Number(state.restMsTotal || 0) + restMs
      elapsedMs = Date.now() - startedAt
      if (elapsedMs >= maxMs - 15000) {
        endRun('time_up', '')
      } else {
        // Mở trang hỏng (mạng chập chờn) thì chờ ngắn rồi thử lại một lần trước khi kết thúc lượt.
        for (let attempt = 0; attempt < 2 && !reloaded; attempt++) {
          if (attempt > 0) await helpers.sleep(helpers.randomBetween(5000, 10000), signal)
          try {
            await page.navigate('https://www.facebook.com/')
            reloaded = true
            reloadError = ''
          } catch (e) {
            reloadError = e && e.message ? e.message : String(e)
          }
        }
        // Sau lệnh mở trang luôn nghỉ rồi mới làm việc kế.
        await helpers.sleep(helpers.randomBetween(Number(cfg.reloadSettleMsMin || 3000), Number(cfg.reloadSettleMsMax || 6000)), signal)
        if (reloadError) {
          endRun('reload_failed', 'Không tải lại được trang chủ Facebook: ' + reloadError)
        } else {
          state.reloads = Number(state.reloads || 0) + 1
          state.sessionIndex = Number(state.sessionIndex || 1) + 1
          state.sessionStartedAt = Date.now()
          state.sessionPostLimit = helpers.randomBetween(Number(cfg.postsMin || 12), Number(cfg.postsMax || 30))
          state.sessionMaxMs = helpers.randomBetween(Number(cfg.minutesMin || 8) * 60000, Number(cfg.minutesMax || 20) * 60000)
          state.sessionPosts = 0
        }
      }
    }
  }
}
state.sessionNoNewPost = false
elapsedMs = Date.now() - startedAt
return {
  shouldContinue: state.shouldContinue,
  elapsedMs,
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0),
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0),
  sessionIndex: Number(state.sessionIndex || 1),
  sessionPosts: Number(state.sessionPosts || 0),
  sessionEnd,
  restMs,
  reloaded,
  reloadError,
  emptySessions: Number(state.emptySessions || 0),
  postsTotal: Number(state.postsTotal || 0),
  skippedSeen: Number(state.skippedSeen || 0),
  reloads: Number(state.reloads || 0),
  endReason: state.endReason || ''
}
$v716$
 WHERE id = 2898 AND md5(code) = '16887a33d5593b1668af511d36ee5f0a';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2712 AND e.id = 2898 AND md5(s.code) = '16887a33d5593b1668af511d36ee5f0a';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '63be7f105a8547336258eea124c83505', engine_md5_at_copy = '63be7f105a8547336258eea124c83505'
 WHERE engine_block_id = 2898 AND source_block_id = 2712;
UPDATE public.auto_blocks SET updated_at = now(), code = $v716$const state = vars.newsfeedState || {}
// Xong lượt: tải lại trang chủ để cửa sổ chạy ngầm không giữ trang đã lướt lâu (nặng) tới lượt sau. Lượt không lướt bài nào thì bỏ qua.
let finalReload = false
let finalReloadError = ''
if (Number(state.postsTotal || 0) > 0 || Number(state.reloads || 0) > 0) {
  try {
    await page.navigate('https://www.facebook.com/')
    finalReload = true
  } catch (e) {
    finalReloadError = e && e.message ? e.message : String(e)
  }
  // Sau lệnh mở trang luôn nghỉ rồi mới làm việc kế.
  await helpers.sleep(helpers.randomBetween(1500, 3000), signal)
}
return {
  ok: true,
  likeDone: Number(state.likeDone || 0),
  commentDone: Number(state.commentDone || 0),
  remainingLike: Number(state.remainingLike || 0),
  remainingComment: Number(state.remainingComment || 0),
  endReason: state.endReason || '',
  sessions: Number(state.sessionIndex || 1),
  reloads: Number(state.reloads || 0),
  postsTotal: Number(state.postsTotal || 0),
  skippedSeen: Number(state.skippedSeen || 0),
  restMsTotal: Number(state.restMsTotal || 0),
  finalReload,
  finalReloadError
}
$v716$
 WHERE id = 2899 AND md5(code) = 'e50f1dae914863609917bace6b8bff8e';
UPDATE public.auto_blocks s SET updated_at = now(), code = e.code FROM public.auto_blocks e
 WHERE s.id = 2713 AND e.id = 2899 AND md5(s.code) = 'e50f1dae914863609917bace6b8bff8e';
UPDATE public.auto_engine_block_copies SET source_md5_at_copy = '871a4280722e3a9acca872d5c2a0876d', engine_md5_at_copy = '871a4280722e3a9acca872d5c2a0876d'
 WHERE engine_block_id = 2899 AND source_block_id = 2713;
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'a05d65bfccf999e7f838f8083a9d975d', updated_at = now()
 WHERE id = 21 AND block_id = 2891 AND reviewed_code_md5 = '574f7c5c2a81bae0cde37f68a0cad089';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2886 AND name = '[engine] fb_newsfeed_init_state' AND md5(code) = '8121f8775f4bdb6c193b3864c7c780d7')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2700 AND name = 'fb_newsfeed_init_state' AND md5(code) = '8121f8775f4bdb6c193b3864c7c780d7') THEN
    RAISE EXCEPTION 'V716 postflight: block 2886 / 2700 (init_state) không đúng bản cần có (md5 8121f8775f4bdb6c193b3864c7c780d7)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2887 AND name = '[engine] fb_newsfeed_select_next_post' AND md5(code) = 'cc95a232175bb9e85e6a30a58a13f68d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2701 AND name = 'fb_newsfeed_select_next_post' AND md5(code) = 'cc95a232175bb9e85e6a30a58a13f68d') THEN
    RAISE EXCEPTION 'V716 postflight: block 2887 / 2701 (select_next_post) không đúng bản cần có (md5 cc95a232175bb9e85e6a30a58a13f68d)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2891 AND name = '[engine] fb_newsfeed_like_post' AND md5(code) = 'a05d65bfccf999e7f838f8083a9d975d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2705 AND name = 'fb_newsfeed_like_post' AND md5(code) = 'a05d65bfccf999e7f838f8083a9d975d') THEN
    RAISE EXCEPTION 'V716 postflight: block 2891 / 2705 (like_post) không đúng bản cần có (md5 a05d65bfccf999e7f838f8083a9d975d)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2898 AND name = '[engine] fb_newsfeed_advance_cursor' AND md5(code) = '63be7f105a8547336258eea124c83505')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2712 AND name = 'fb_newsfeed_advance_cursor' AND md5(code) = '63be7f105a8547336258eea124c83505') THEN
    RAISE EXCEPTION 'V716 postflight: block 2898 / 2712 (advance_cursor) không đúng bản cần có (md5 63be7f105a8547336258eea124c83505)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2899 AND name = '[engine] fb_newsfeed_finalize' AND md5(code) = '871a4280722e3a9acca872d5c2a0876d')
     OR NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2713 AND name = 'fb_newsfeed_finalize' AND md5(code) = '871a4280722e3a9acca872d5c2a0876d') THEN
    RAISE EXCEPTION 'V716 postflight: block 2899 / 2713 (finalize) không đúng bản cần có (md5 871a4280722e3a9acca872d5c2a0876d)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 21 AND reviewed_code_md5 IS DISTINCT FROM 'a05d65bfccf999e7f838f8083a9d975d') THEN
    RAISE EXCEPTION 'V716 postflight: danh mục bước của block thích chưa ghi md5 bản mới';
  END IF;
END $post$;

COMMIT;

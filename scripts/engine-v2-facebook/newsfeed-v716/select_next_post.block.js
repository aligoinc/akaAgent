const state = vars.newsfeedState || {}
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

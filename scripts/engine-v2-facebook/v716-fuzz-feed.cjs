// Trang newsfeed Facebook giả cho scripts/engine-v2-facebook/v716-fuzz.cjs: sinh kịch bản ngẫu nhiên theo hạt giống (kiểu DOM, cách Facebook
// gỡ bài cũ, tải thêm bài, bài lặp lại sau khi tải lại trang, trạng thái đã thích, khung bình luận...), có cả kiểu sai lệch cố ý.
// Nội dung bài / tên người đăng / link lấy từ mẫu thật (tệp ngoài repo) nếu có, không thì sinh giả.
'use strict'

function rng(seed) {
  let s = (Number(seed) >>> 0) || 1
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const pick = (r, list) => list[Math.floor(r() * list.length)]
const between = (r, lo, hi) => Math.floor(lo + r() * (hi - lo + 1))
const chance = (r, p) => r() < p

const FAKE_NAMES = ['Lan Anh', 'Minh Tuấn', 'Nhóm Mua Bán Đồ Cũ Q7', 'Cafe Sáng', 'Hội Bất Động Sản Bình Dương', 'Thu Trang', 'Trần Văn Bình', 'Shop Gấu Bông']
const FAKE_TEXTS = [
  'Hôm nay trời đẹp quá mọi người ơi 🌞',
  'Cần bán căn hộ 2PN view sông, giá thương lượng, liên hệ chính chủ.',
  'Tuyển nhân viên bán hàng part-time, lương thưởng hấp dẫn, ưu tiên sinh viên.',
  'Ai biết quán phở nào ngon gần đây không ạ?',
  '😂😂😂',
  'Chia sẻ công thức làm bánh flan mềm mịn không bị rỗ: 4 quả trứng, 400ml sữa tươi, 80g đường...'
]

// Nội dung thật: cắt bỏ khoảng trắng hai đầu; giữ nguyên emoji, xuống dòng, chuỗi dài.
function normalizePool(posts) {
  const out = []
  for (const p of Array.isArray(posts) ? posts : []) {
    if (!p || p.ok !== true) continue
    const name = String(p.name || '').trim()
    const href = String(p.href || '').trim()
    if (!name || !href) continue
    out.push({ name, href, content: String(p.content || '') })
  }
  return out
}

// Cấu hình chiến dịch: lấy mẫu thật (configs.json) hoặc sinh; có ca sai lệch cố ý (chuỗi, NaN, 0, âm, cực lớn).
function makeVars(r, configs, opts) {
  const real = Array.isArray(configs) && configs.length && chance(r, 0.8) ? pick(r, configs) : null
  let minutes = real ? real.t : pick(r, [20, 60, 30, 110, 10, 1, 3])
  const likeKinds = ['vui vẻ', 'bất động sản, nấu ăn, đồng hồ', 'bán hàng', '']
  const v = {
    newsfeedTimeMinutes: minutes ?? 20,
    enablePostLike: real ? real.like === true : chance(r, 0.95),
    newsfeedLikeKind: real ? String(real.lk || '') : pick(r, likeKinds),
    newsfeedLikeLimit: real ? (real.ll ?? 10) : pick(r, [10, 5, 100, 3, 0]),
    enableComment: real ? real.cm === true : chance(r, 0.5),
    newsfeedCommentKind: real ? String(real.ck || '') : pick(r, ['', 'tư vấn', 'hỏi mua sản phẩm']),
    newsfeedCommentLimit: real ? (real.cl ?? 10) : pick(r, [10, 5, 2, 0]),
    newsfeedCommentContent: real ? String(real.cc || '') : pick(r, ['Hay quá|Tuyệt vời|👍', '', 'Cảm ơn bạn đã chia sẻ']),
    newsfeedCommentUseAI: real ? real.ai === true : chance(r, 0.25),
    allowNewsfeedLike: !chance(r, 0.08),
    allowNewsfeedComment: !chance(r, 0.08)
  }
  // Ca sai lệch cố ý.
  if (opts.wrong && chance(r, 0.25)) {
    const k = between(r, 0, 6)
    if (k === 0) v.newsfeedTimeMinutes = 'abc'
    if (k === 1) v.newsfeedTimeMinutes = -5
    if (k === 2) v.newsfeedTimeMinutes = 200000
    if (k === 3) v.newsfeedLikeLimit = 'mười'
    if (k === 4) v.newsfeedLikeLimit = -3
    if (k === 5) v.newsfeedTimeMinutes = 0
    if (k === 6) v.newsfeedTimeMinutes = 2.7
  }
  // Giữ thời gian chạy thử vừa phải: lượt dài hơn trần thử thì rút về trần (trừ khi giá trị là ca sai lệch cố ý).
  const n = Number(v.newsfeedTimeMinutes)
  if (Number.isFinite(n) && n > opts.maxMinutes && n !== 200000) v.newsfeedTimeMinutes = opts.maxMinutes
  return v
}

function makeScenario(seed, { pool = [], configs = [], wrong = true, maxMinutes = 45 } = {}) {
  const r = rng(seed)
  const posts = normalizePool(pool)
  const feed = {
    layout: pick(r, ['article', 'article', 'x1', 'x1nested', 'x1wrapper']),
    scroll: chance(r, 0.25) ? 'inner' : 'window',
    postHeight: [between(r, 280, 520), between(r, 600, 1400)],
    initial: between(r, 2, 8),
    batch: between(r, 2, 6),
    loadDelay: [between(r, 150, 600), pick(r, [between(r, 800, 2500), between(r, 800, 6000)])],
    loadFail: pick(r, [0, 0, 0.1, 0.35]),
    supply: pick(r, ['endless', 'endless', 'finite', 'finite', 'dead', 'trickle']),
    finiteTotal: between(r, 10, 140),
    topRepeat: between(r, 0, 10),
    prune: pick(r, ['remove', 'remove', 'hide', 'none']),
    pruneDistance: between(r, 800, 4000),
    authorless: pick(r, [0.05, 0.12, 0.3]),
    skeleton: pick(r, [0, 0.08, 0.2]),
    textless: pick(r, [0.03, 0.1, 0.25]),
    seeMore: pick(r, [0.1, 0.3]),
    noLike: pick(r, [0, 0.05, 0.2]),
    likedBefore: pick(r, [0.05, 0.15, 0.4]),
    likeStyle: pick(r, ['label', 'label', 'pressed', 'reactionLabel', 'mixed', 'colorOnly']),
    nestedComments: pick(r, [0, 0.2, 0.6]),
    commentHeading: pick(r, [0, 0, 0.15]),
    shared: pick(r, [0, 0.1, 0.25]),
    dupInLoad: pick(r, [0, 0.05, 0.15]),
    repost: pick(r, [0, 0.05, 0.15]),
    commentStyle: pick(r, ['inline', 'dialog', 'dialog', 'none']),
    freqLimit: pick(r, [0, 0, 0, 0.15]),
    loadTrigger: pick(r, ['scroll', 'observer']),
    checkpointLoad: pick(r, [0, 0, 0, 0.15]),
    navFail: pick(r, [0, 0, 0, 0.12]),
    aiYes: pick(r, [0.2, 0.6, 0.9]),
    aiError: pick(r, [0, 0.05, 0.2]),
    prepared: chance(r, 0.6),
    // Nội dung bài nhiều dòng (mỗi dòng một khối: chữ đọc theo innerText có khoảng trắng giữa hai dòng, theo textContent thì không) và
    // phần nội dung chỉ được vẽ khi bài gần khung nhìn (bài chưa vẽ thì innerText trả như textContent). Thấy trên DOM Facebook thật 04/12.
    contentLines: pick(r, [0, 0.5, 0.9]),
    lazyRender: chance(r, 0.4)
  }
  return { seed, feed, vars: makeVars(r, configs, { wrong, maxMinutes }), posts }
}

// Thuộc tính một bài (cố định theo hạt giống + mã bài).
function postProps(scn, id) {
  const r = rng(scn.seed * 100003 + id * 7919)
  const f = scn.feed
  const src = scn.posts.length ? scn.posts[id % scn.posts.length] : { name: pick(r, FAKE_NAMES), href: '/user' + (id % 23), content: pick(r, FAKE_TEXTS) + ' #' + id }
  const head = chance(r, f.authorless) ? null : pick(r, ['h2', 'h3', 'h3', 'h4'])
  return {
    id,
    name: src.name,
    href: (src.href.includes('?') ? src.href + '&' : src.href + '?') + '__cft__[0]=' + Math.floor(r() * 1e9),
    head,
    content: chance(r, f.textless) ? '' : src.content,
    skeleton: head !== null && chance(r, f.skeleton),
    seeMore: chance(r, f.seeMore),
    lines: chance(r, f.contentLines || 0),
    noLike: chance(r, f.noLike),
    likedBefore: chance(r, f.likedBefore),
    likeStyle: f.likeStyle === 'mixed' ? pick(r, ['label', 'pressed', 'reactionLabel']) : f.likeStyle,
    comments: chance(r, f.nestedComments) ? between(r, 1, 3) : 0,
    commentHeading: chance(r, f.commentHeading),
    shared: chance(r, f.shared) ? { name: pick(r, FAKE_NAMES), href: '/shared' + id, content: 'Bài được chia sẻ ' + id } : null,
    height: between(r, f.postHeight[0], f.postHeight[1])
  }
}

// Máy chủ giả: danh sách bài cho mỗi lần tải trang; giữ trạng thái đã thích / đã bình luận qua các lần tải (như Facebook).
function createFeedServer(scn) {
  const r = rng(scn.seed * 31 + 5)
  const f = scn.feed
  const st = { loads: 0, nextId: 1, budget: f.finiteTotal, lists: [], liked: new Set(), commented: new Map(), events: [], navFails: 0, checkpoints: 0 }
  function nextIds(load) {
    const prev = st.lists[st.lists.length - 1] || []
    const ids = prev.slice(0, Math.min(f.topRepeat, prev.length))
    let fresh = 0
    if (f.supply === 'endless') fresh = 60
    else if (f.supply === 'finite') fresh = Math.min(st.budget, 60)
    else if (f.supply === 'dead') fresh = load === 0 ? between(r, 3, 15) : 0
    else if (f.supply === 'trickle') fresh = between(r, 0, 6)
    if (f.supply === 'finite') st.budget -= fresh
    for (let i = 0; i < fresh; i++) {
      let id = st.nextId++
      // Bài đăng lại: cùng người, cùng nội dung bài khác. Bài lặp trong cùng lần tải là bản sao của đúng bài vừa thêm (kể cả bài đăng lại).
      const raw = id > 3 && chance(r, f.repost) ? -id : id
      if (raw < 0) st.reposts = (st.reposts || 0) + 1
      ids.push(raw)
      if (chance(r, f.dupInLoad)) ids.push(raw)
    }
    return ids
  }
  function page() {
    const load = st.loads++
    if (load > 0 && chance(r, f.navFail)) { st.navFails++; return { fail: true } }
    if (load > 0 && chance(r, f.checkpointLoad)) {
      st.checkpoints++
      st.lists.push([])
      return { html: '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Facebook</title>' + speedScript(Number(scn.speed || 1)) + '</head><body><div role="main"><h2>Bạn tạm thời bị chặn</h2></div></body></html>' }
    }
    const ids = nextIds(load)
    st.lists.push(ids.map(Math.abs))
    const posts = ids.map(raw => {
      const id = Math.abs(raw)
      const p = postProps(scn, raw < 0 ? Math.max(1, id - 3) : id)
      const own = { ...p, id }
      if (raw < 0) own.repostOf = p.id
      own.liked = (p.likedBefore && !st.unliked?.has(id)) || st.liked.has(id)
      own.myComment = st.commented.get(id) || null
      return own
    })
    return { html: feedHtml(load, posts, scn) }
  }
  function event(ev) {
    st.events.push(ev)
    if (ev.t === 'like') st.liked.add(ev.id)
    if (ev.t === 'unlike') { st.liked.delete(ev.id); (st.unliked ||= new Set()).add(ev.id) }
    if (ev.t === 'comment') st.commented.set(ev.id, ev.text)
  }
  return { st, page, event }
}

// Đồng hồ và hẹn giờ của trang trôi nhanh SPEED lần (mọi trang giả, kể cả trang chặn, phải có: không thì block chờ theo giờ thật).
function speedScript(SPEED) {
  return `<script>
(() => {
  const st = window.setTimeout.bind(window);
  const si = window.setInterval.bind(window);
  window.setTimeout = (fn, ms, ...a) => st(fn, Math.max(0, Number(ms || 0) / ${SPEED}), ...a);
  window.setInterval = (fn, ms, ...a) => si(fn, Math.max(1, Number(ms || 0) / ${SPEED}), ...a);
  // Giờ đọc được trong trang cũng trôi nhanh ${SPEED} lần như hẹn giờ (hạn chờ tính bằng Date.now trong code block giữ đúng tỉ lệ).
  const RD = Date, p0 = performance.now(), w0 = RD.now(), pn = performance.now.bind(performance);
  const vnow = () => w0 + (pn() - p0) * ${SPEED};
  window.Date = class extends RD { constructor(...a) { if (a.length === 0) super(vnow()); else super(...a) } static now() { return Math.round(vnow()) } };
  performance.now = () => p0 + (pn() - p0) * ${SPEED};
})();
</script>`
}

function feedHtml(load, posts, scn) {
  const f = scn.feed
  const SPEED = Number(scn.speed || 1)
  const data = JSON.stringify({ load, posts, f }).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Facebook</title>
<style>
body{margin:0;font:14px sans-serif;${f.scroll === 'inner' ? 'overflow:hidden;height:100vh' : ''}}
#scroller{${f.scroll === 'inner' ? 'height:100vh;overflow-y:auto' : ''}}
.p{border-bottom:1px solid #ccc;box-sizing:border-box;padding:8px;overflow:hidden}
.liked{color:#1877f2}
</style>
${speedScript(SPEED)}</head><body>
<div role="navigation"><a href="/">Trang chủ</a></div>
<div id="scroller" role="main"><div id="spacer"></div><div id="feedwrap"></div><div id="loading" style="height:220px">Đang tải...</div></div>
<script>
(() => {
  const D = ${data};
  const f = D.f;
  const scroller = f.scroll === 'inner' ? document.getElementById('scroller') : window;
  const viewH = () => window.innerHeight;
  function send(ev) { try { fetch('https://www.facebook.com/__ev', { method: 'POST', body: JSON.stringify(Object.assign({ load: D.load }, ev)), keepalive: true }); } catch (e) {} }
  let container;
  const wrap = document.getElementById('feedwrap');
  if (f.layout === 'article') { container = document.createElement('div'); container.setAttribute('role', 'feed'); wrap.appendChild(container); }
  else if (f.layout === 'x1wrapper') { const a = document.createElement('div'); a.className = 'x1lliihq'; container = document.createElement('div'); container.className = 'x1lliihq'; a.appendChild(container); wrap.appendChild(a); }
  else { container = document.createElement('div'); container.className = 'x1lliihq'; wrap.appendChild(container); }
  const isArticle = f.layout === 'article';
  function postShell() { const el = document.createElement('div'); if (isArticle) el.setAttribute('role', 'article'); else el.className = 'x1lliihq'; return el; }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function headerHtml(p) { return '<' + p.head + ' class="html-' + p.head + '"><span><a href="' + esc(p.href) + '">' + esc(p.name) + '</a></span></' + p.head + '>'; }
  function likeButton(p, el) {
    if (p.noLike) return;
    const b = document.createElement('div');
    b.setAttribute('role', 'button');
    b.setAttribute('tabindex', '0');
    const style = p.likeStyle;
    function render() {
      if (style === 'label') { b.textContent = 'Thích'; b.setAttribute('aria-label', p.liked ? 'Gỡ Thích' : 'Thích'); }
      else if (style === 'pressed') { b.textContent = 'Thích'; b.setAttribute('aria-pressed', p.liked ? 'true' : 'false'); }
      else if (style === 'reactionLabel') { b.textContent = ''; b.setAttribute('aria-label', p.liked ? 'Gỡ Thích' : 'Bày tỏ cảm xúc Thích'); if (p.liked) b.textContent = 'Thích'; }
      else { b.textContent = 'Thích'; b.className = p.liked ? 'liked' : ''; }
    }
    render();
    b.addEventListener('click', () => {
      const was = p.liked;
      p.liked = !p.liked;
      render();
      const cur = document.querySelector('[data-aka-newsfeed-current="1"]');
      send({ t: was ? 'unlike' : 'like', id: p.id, current: cur ? Number(cur.dataset.fakeId || 0) : null, name: p.name, content: String(p.content || '').slice(0, 60) });
    });
    el.appendChild(b);
  }
  function commentUi(p, el) {
    if (f.commentStyle === 'none') return;
    const b = document.createElement('div');
    b.setAttribute('role', 'button');
    b.textContent = 'Bình luận';
    el.appendChild(b);
    b.addEventListener('click', () => {
      if (f.commentStyle === 'inline') { openBox(p, el, false); return; }
      if (document.querySelector('[role=dialog][data-fake-id="' + p.id + '"]')) return;
      document.querySelectorAll('[role=dialog]').forEach(d => d.remove());
      const d = document.createElement('div');
      d.setAttribute('role', 'dialog');
      d.dataset.fakeId = String(p.id);
      d.style.cssText = 'position:fixed;top:40px;left:40px;width:600px;background:#fff;border:1px solid #333;z-index:9';
      d.innerHTML = '<div role="button" aria-label="Đóng">x</div><div>' + esc(p.name) + '</div><div>' + esc(String(p.content).slice(0, 200)) + '</div>';
      const cb = document.createElement('div'); cb.setAttribute('role', 'button'); cb.textContent = 'Bình luận'; d.appendChild(cb);
      cb.addEventListener('click', () => openBox(p, d, true));
      d.querySelector('[aria-label="Đóng"]').addEventListener('click', () => d.remove());
      document.body.appendChild(d);
    });
  }
  function openBox(p, root, inDialog) {
    if (root.querySelector('[role=textbox]')) return;
    const t = document.createElement('div');
    t.setAttribute('role', 'textbox');
    t.setAttribute('contenteditable', 'true');
    t.setAttribute('aria-label', inDialog ? 'Viết bình luận công khai...' : 'Viết bình luận...');
    t.style.minHeight = '20px';
    t.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const text = t.innerText || t.textContent || '';
      const cur = document.querySelector('[data-aka-newsfeed-current="1"]');
      send({ t: 'comment', id: p.id, text, current: cur ? Number(cur.dataset.fakeId || 0) : null });
      t.textContent = '';
      if (Math.random() < f.freqLimit) {
        const w = document.createElement('div'); w.textContent = ['Facebook đang giới hạn', 'tần suất bạn đăng bài.', 'Vui lòng thử lại sau.'].join(' '); document.body.appendChild(w);
      }
    });
    root.appendChild(t);
  }
  function make(p) {
    const el = postShell();
    if (isArticle) el.classList.add('p');
    if (!isArticle) el.setAttribute('style', 'border-bottom:1px solid #ccc;padding:8px;overflow:hidden');
    el.dataset.fakeId = String(p.id);
    if (p.repostOf) el.dataset.fakeSrc = String(p.repostOf); // bài đăng lại: mang mã riêng nhưng người đăng + nội dung của bài gốc
    el.style.height = p.height + 'px';
    if (p.head && !p.skeleton) el.insertAdjacentHTML('beforeend', headerHtml(p));
    else if (p.head) {
      el.insertAdjacentHTML('beforeend', '<div class="sk">...</div>');
      setTimeout(() => { if (!el.isConnected || el.dataset.hidden) return; el.insertAdjacentHTML('afterbegin', headerHtml(p)); const s = el.querySelector('.sk'); s && s.remove(); }, 1200);
    }
    if (p.content) {
      const short = p.seeMore && p.content.length > 120;
      const msg = document.createElement('div');
      msg.setAttribute('data-ad-rendering-role', 'story_message');
      msg.textContent = short ? p.content.slice(0, 120) + '… ' : p.content;
      if (short) {
        const sm = document.createElement('div'); sm.setAttribute('role', 'button'); sm.textContent = 'Xem thêm';
        sm.addEventListener('click', () => { msg.textContent = p.content; });
        msg.appendChild(sm);
      }
      if (p.lines && !short && p.content.length > 50) {
        // Dòng đầu 34–60 ký tự (30 ký tự đầu vẫn liền nhau), các dòng sau ngắt ở khoảng trắng.
        const words = p.content.split(' ');
        const chunks = []; let curLine = '';
        for (const w of words) {
          if (curLine && (curLine + ' ' + w).length > (chunks.length ? 40 : 34 + (p.id % 20))) { chunks.push(curLine); curLine = w; } else curLine = curLine ? curLine + ' ' + w : w;
        }
        if (curLine) chunks.push(curLine);
        msg.innerHTML = chunks.map(c => '<div>' + esc(c) + '</div>').join('');
      }
      const outer = document.createElement('div'); outer.setAttribute('dir', 'auto'); outer.appendChild(msg); el.appendChild(outer);
      if (f.lazyRender) { outer.style.display = 'none'; outer.dataset.lazy = '1'; }
    } else {
      el.insertAdjacentHTML('beforeend', '<div class="img">[ảnh]</div>');
    }
    if (p.shared) {
      const s = postShell();
      s.innerHTML = '<h3 class="html-h3"><a href="' + esc(p.shared.href) + '">' + esc(p.shared.name) + '</a></h3><div dir="auto"><div data-ad-rendering-role="story_message">' + esc(p.shared.content) + '</div></div>';
      el.appendChild(s);
    }
    likeButton(p, el);
    commentUi(p, el);
    const nc = p.comments + (p.myComment ? 1 : 0);
    for (let i = 0; i < nc; i++) {
      const c = document.createElement('div');
      if (f.layout === 'x1nested') c.className = 'x1lliihq'; else c.setAttribute('role', 'article');
      const who = p.commentHeading ? '<h4 class="html-h4"><a href="/c' + i + '">Người bình luận ' + i + '</a></h4>' : '<span><a href="/c' + i + '">Người bình luận ' + i + '</a></span>';
      const txt = i === p.comments && p.myComment ? p.myComment : 'Bình luận số ' + i;
      c.innerHTML = who + '<div dir="auto"><div data-ad-rendering-role="story_message">' + esc(txt) + '</div></div><div role="button">Thích</div>';
      c.querySelector('[role=button]').addEventListener('click', () => send({ t: 'commentLike', id: p.id }));
      el.appendChild(c);
    }
    return el;
  }
  let next = 0;
  let removed = 0;
  let loading = false;
  window.__maxPosts = 0;
  function append(n) {
    for (let i = 0; i < n && next < D.posts.length; i++) container.appendChild(make(D.posts[next++]));
    window.__maxPosts = Math.max(window.__maxPosts, container.children.length);
    send({ t: 'dom', n: container.querySelectorAll('*').length, posts: container.children.length });
    document.getElementById('loading').style.display = next >= D.posts.length ? 'none' : 'block';
  }
  function prune() {
    if (f.prune === 'none') return;
    for (const el of Array.from(container.children)) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom >= -f.pruneDistance) break;
      if (f.prune === 'remove') { removed += rect.height; el.remove(); }
      else if (!el.dataset.hidden) { el.dataset.hidden = '1'; el.innerHTML = ''; }
    }
    document.getElementById('spacer').style.height = removed + 'px';
  }
  function renderNear() {
    if (!f.lazyRender) return;
    for (const o of container.querySelectorAll('[data-lazy]')) {
      const host = o.closest('[data-fake-id]');
      if (!host) continue;
      const r = host.getBoundingClientRect();
      o.style.display = r.bottom > -100 && r.top < viewH() * 0.6 ? '' : 'none';
    }
  }
  if (f.lazyRender) setInterval(renderNear, 400);
  // Báo mỗi lần một bài được đánh dấu là bài đang xử lý (để bắt bài bị chọn lại).
  new MutationObserver(list => {
    for (const m of list) {
      const el = m.target;
      if (el.getAttribute && el.getAttribute('data-aka-newsfeed-current') === '1' && el.dataset.fakeId) send({ t: 'current', id: Number(el.dataset.fakeId), src: Number(el.dataset.fakeSrc || el.dataset.fakeId) });
    }
  }).observe(container, { subtree: true, attributes: true, attributeFilter: ['data-aka-newsfeed-current'] });
  function onScroll() {
    prune();
    renderNear();
    const last = container.lastElementChild;
    if (!loading && next < D.posts.length && (!last || last.getBoundingClientRect().bottom < viewH() + 800)) {
      loading = true;
      const delay = f.loadDelay[0] + Math.random() * (f.loadDelay[1] - f.loadDelay[0]);
      setTimeout(() => {
        loading = false;
        if (Math.random() < f.loadFail) return;
        append(f.batch);
      }, delay);
    }
  }
  scroller.addEventListener('scroll', onScroll, { passive: true });
  if (f.loadTrigger === 'observer') setInterval(onScroll, 1000);
  append(f.initial);
  renderNear();
})();
</script></body></html>`
}

module.exports = { rng, makeScenario, createFeedServer, postProps, normalizePool }

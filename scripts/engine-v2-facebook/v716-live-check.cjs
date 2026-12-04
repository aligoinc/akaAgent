#!/usr/bin/env node
// Thử THẬT V716 (lướt newsfeed Facebook) trên facebook.com bằng một tài khoản Facebook THỬ, không chạm DB, không cần app akaAgent:
// chạy đúng bộ chạy workflow của app (WorkflowEngineV2 + BlockExecutor + PageController thật) với workflow 325 và code block production
// đọc 03/12 (scripts/fixtures/engine-v2-facebook/v716-workflow325-20261203.json); 5 block V716 lấy ở newsfeed-v716/*.block.js. Cửa sổ chạy
// ngầm cấu hình như BackgroundPageManager của app (ẩn, offscreen, cùng UA). Đồng hồ thật, không tăng tốc.
//
//   node scripts/engine-v2-facebook/v716-live-check.cjs [--minutes 12] [--likes 2] [--like-every 5] [--code v716|live] [--profile <thư mục>]
//        [--show] [--out <tệp kết quả .json>]
// Lần đầu: một cửa sổ Facebook hiện ra, đăng nhập tài khoản THỬ trong đó (phiên lưu ở --profile, mặc định ~/.aka-agent-v716-live, lần sau
// không hỏi lại). Lượt thử BẤM THÍCH THẬT tối đa --likes bài trên bảng tin của tài khoản đó (0 = chỉ lướt), cách nhau ít nhất --like-every bài
// đọc được, không bình luận; lượt luôn lướt đủ --minutes phút (một phiên lướt dài 12–30 bài hoặc 8–20 phút nên đặt từ 25 phút để thấy lần
// nghỉ + tải lại trang chủ).
// --code live chạy bản đang chạy trên production để đối chứng (sẽ thấy "không có bài" từ khoảng bài 22–41).
// --show dùng cửa sổ thường để nhìn (khác cửa sổ ẩn của app; kết quả chính thức lấy ở chế độ mặc định).
// Cần Electron 33 của repo (node_modules/electron) và máy có màn hình. Mã thoát 1 khi có vi phạm.
// Kết quả chỉ ghi số đếm và mã băm của bài (không ghi tên người đăng / nội dung bài).
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '../..')
const FIXTURE = path.join(ROOT, 'scripts/fixtures/engine-v2-facebook/v716-workflow325-20261203.json')
const V716_KEYS = { 2886: 'init_state', 2887: 'select_next_post', 2891: 'like_post', 2898: 'advance_cursor', 2899: 'finalize' }

function args(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'; out[k] = v }
  }
  return out
}

// ------------------------------------------------------------------ launcher (Node)
async function launcher() {
  const a = args(process.argv.slice(2))
  const { build } = require('esbuild')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v716-live-'))
  const bundle = path.join(dir, 'runtime.cjs')
  const STUBS = {
    blockRepository: 'module.exports = { getBlock: async () => null }',
    workflowV2Repository: 'module.exports = { getWorkflow: async () => null }',
    runV2Repository: 'module.exports = { createRun: async () => 1, updateRun: async () => {}, createRunStep: async () => 1, updateRunStep: async () => {} }',
    elementV2Repository: 'module.exports = { resolveXpathByName: async name => (globalThis.__v716Elements || {})[name] || null }'
  }
  await build({
    stdin: {
      contents: "export { WorkflowEngineV2 } from './src/main/v2/runtime/workflowEngine'\nexport { PageController } from './src/main/v2/runtime/pageController'\nexport { DEFAULT_USER_AGENT } from './src/main/v2/runtime/backgroundPageManager'\n",
      resolveDir: ROOT, loader: 'ts'
    },
    outfile: bundle, bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning', external: ['electron'],
    plugins: [{ name: 'v716-stubs', setup(p) {
      p.onResolve({ filter: /repositories\/(blockRepository|workflowV2Repository|runV2Repository|elementV2Repository)$/ }, x => ({ path: x.path.split('/').pop(), namespace: 'stub' }))
      p.onLoad({ filter: /.*/, namespace: 'stub' }, x => ({ contents: STUBS[x.path], loader: 'js' }))
    } }]
  })
  const cfg = {
    bundle, fixture: FIXTURE, codeDir: path.join(__dirname, 'newsfeed-v716'), code: a.code || 'v716',
    minutes: Number(a.minutes || 12), likes: Math.max(0, Math.floor(Number(a.likes ?? 2))), likeEvery: Math.max(1, Math.floor(Number(a['like-every'] || 5))), show: a.show === 'true',
    profile: path.resolve(a.profile || path.join(os.homedir(), '.aka-agent-v716-live')),
    url: a.url || '', loginTimeoutMinutes: Number(a['login-minutes'] || 20),
    out: path.resolve(a.out || path.join(dir, 'result.json'))
  }
  if (!Number.isFinite(cfg.minutes) || cfg.minutes < 1) throw new Error('--minutes phải là số phút từ 1')
  const cfgFile = path.join(dir, 'cfg.json')
  fs.writeFileSync(cfgFile, JSON.stringify(cfg))
  const bin = process.env.ELECTRON_BIN || require('electron') // đường dẫn tệp chạy Electron của repo (đúng cho cả macOS / Windows)
  const env = { ...process.env, V716_LIVE_CFG: cfgFile }
  if (process.platform === 'linux') env.ELECTRON_DISABLE_SANDBOX = '1'
  const r = spawnSync(bin, [__filename], { stdio: 'inherit', env })
  if (r.error) throw r.error
  const result = fs.existsSync(cfg.out) ? JSON.parse(fs.readFileSync(cfg.out, 'utf8')) : null
  console.log(`Kết quả: ${cfg.out}`)
  process.exit(result && result.violations.length === 0 ? 0 : 1)
}

// ------------------------------------------------------------------ Electron main
function electronMain() {
  const { app, BrowserWindow, session } = require('electron')
  const cfg = JSON.parse(fs.readFileSync(process.env.V716_LIVE_CFG, 'utf8'))
  fs.mkdirSync(cfg.profile, { recursive: true })
  app.setPath('userData', cfg.profile)
  const fixture = JSON.parse(fs.readFileSync(cfg.fixture, 'utf8'))
  globalThis.__v716Elements = fixture.elements
  const B = require(cfg.bundle)
  const PART = 'persist:v716-live'
  const HOME = cfg.url || 'https://www.facebook.com'
  const END_REASONS = new Set(['time_up', 'limit_reached', 'no_more_posts', 'reload_failed'])
  const isV716 = cfg.code === 'v716'
  const sha = text => crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12)
  const stamp = () => new Date().toLocaleTimeString('vi-VN', { hour12: false })
  const say = line => console.log(`${stamp()} ${line}`)

  const blocks = new Map()
  for (const b of fixture.blocks) {
    const key = V716_KEYS[b.id]
    const code = isV716 && key ? fs.readFileSync(path.join(cfg.codeDir, `${key}.block.js`), 'utf8') : b.code
    blocks.set(b.id, { id: b.id, name: b.name.replace(/^\[engine\] /, ''), code, category: 'custom', kind: 'custom', configSchema: [], outputSchema: [], defaultConfig: {}, isBuiltin: true })
  }
  // Workflow 325 mở "https://www.facebook.com"; --url chỉ để thử script này trên trang giả.
  const nodes = fixture.workflow.nodes.map(n => (cfg.url && n.id === 'nav_home' ? { ...n, config: { ...(n.config || {}), url: cfg.url } } : n))

  // Chạy trong trang sau mỗi lần tải: ghi cú bấm vào nút kiểu Thích (trước / sau 2,5 giây) và trả ảnh chụp số đếm. Báo ra tiến trình chính
  // qua console.debug có dấu riêng (sống qua các lần tải lại trang).
  const SPY = `(() => {
    if (window.__akaSpy) return;
    const E = ${JSON.stringify({ post: fixture.elements.fb_newsfeed_post, author: fixture.elements.fb_newsfeed_post_author_link, content: fixture.elements.fb_newsfeed_post_content })};
    const all = (xp, root) => { const o = []; try { const r = document.evaluate(xp, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); for (let i = 0; i < r.snapshotLength; i++) o.push(r.snapshotItem(i)); } catch {} return o };
    const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
    const emit = o => { try { console.debug('__AKA_V716__' + JSON.stringify(o)); } catch {} };
    const likeLabel = b => norm(b.getAttribute('aria-label') || b.textContent).slice(0, 40);
    const likedNow = b => b.getAttribute('aria-pressed') === 'true' || /^(gỡ|remove)/i.test(norm(b.getAttribute('aria-label')));
    const isLikeBtn = b => /^(thích|like|gỡ thích|remove like)$/i.test(norm(b.textContent)) || /bày tỏ cảm xúc|gỡ thích|gỡ cảm xúc|remove like|remove reaction|^like$|^thích$/i.test(norm(b.getAttribute('aria-label')));
    const current = () => document.querySelector('[data-aka-newsfeed-current="1"]');
    document.addEventListener('click', ev => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[role="button"]') : null;
      if (!btn || !isLikeBtn(btn)) return;
      const cur = current();
      const nestedArticle = cur ? Array.from(cur.querySelectorAll('[role="article"]')).some(a => a !== cur && a.contains(btn)) : false;
      const rec = { t: 'click', trusted: ev.isTrusted, label: likeLabel(btn), likedBefore: likedNow(btn), inCurrent: cur ? cur.contains(btn) : false, inNestedArticle: nestedArticle };
      setTimeout(() => {
        const cur2 = current() || cur;
        const btns = cur2 && cur2.isConnected ? Array.from(cur2.querySelectorAll('[role="button"]')).filter(isLikeBtn) : [];
        rec.connected = btn.isConnected; rec.labelAfter = btn.isConnected ? likeLabel(btn) : ''; rec.likedAfter = btn.isConnected ? likedNow(btn) : btns.some(likedNow);
        emit(rec);
      }, 2500);
    }, true);
    window.__akaSpy = {
      snapshot() {
        const posts = all(E.post);
        const cur = current();
        // Khoá của bài đang xử lý, tính độc lập với block: người đăng + TOÀN BỘ chữ của phần nội dung (bỏ khoảng trắng). Hai lần chọn có cùng
        // khoá này chắc chắn là cùng một bài; chỉ trùng 80 ký tự đầu thì có thể là hai bài cùng mẫu của một người (ghi chú, không tính lỗi).
        let key = '';
        let key80 = '';
        if (cur) {
          const a = all(E.author, cur)[0];
          const c = all(E.content, cur)[0];
          const who = a ? (a.getAttribute('href') || '').split('?')[0] : '';
          const text = String((c || cur).textContent || '').replace(/\\s+/g, '');
          key = who + '|' + text;
          key80 = who + '|' + text.slice(0, 80);
        }
        const videos = Array.from(document.querySelectorAll('video'));
        return {
          path: location.pathname, posts: posts.length, articles: document.querySelectorAll('[role="article"]').length, nodes: document.getElementsByTagName('*').length,
          videos: videos.length, playing: videos.filter(v => !v.paused && !v.ended).length, unmuted: videos.filter(v => !v.paused && !v.muted).length,
          scrollY: Math.round(window.scrollY), height: document.documentElement.scrollHeight, key, key80, hasCurrent: Boolean(cur),
          heapMb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null
        };
      }
    };
  })()`

  async function ensureLogin() {
    if (cfg.url) return
    const ses = session.fromPartition(PART)
    const has = async () => (await ses.cookies.get({ url: 'https://www.facebook.com', name: 'c_user' })).length > 0
    if (await has()) return
    say('Chưa đăng nhập Facebook trong hồ sơ thử. Đăng nhập tài khoản Facebook THỬ trong cửa sổ vừa mở (script tự chạy tiếp sau khi đăng nhập xong).')
    const win = new BrowserWindow({ width: 1200, height: 900, webPreferences: { partition: PART, sandbox: false, contextIsolation: true, nodeIntegration: false } })
    win.webContents.setUserAgent(B.DEFAULT_USER_AGENT)
    win.loadURL('https://www.facebook.com/').catch(() => {})
    const until = Date.now() + cfg.loginTimeoutMinutes * 60000
    while (Date.now() < until) {
      await new Promise(r => setTimeout(r, 2000))
      if (win.isDestroyed()) break
      if (await has()) break
    }
    if (!(await has())) throw new Error('Chưa đăng nhập Facebook (hết thời gian chờ hoặc cửa sổ bị đóng)')
    say('Đã đăng nhập. Chờ 8 giây cho Facebook lưu phiên rồi bắt đầu lướt.')
    await new Promise(r => setTimeout(r, 8000))
    await ses.cookies.flushStore().catch(() => {})
    if (!win.isDestroyed()) win.destroy()
  }

  function createWindow() {
    const win = cfg.show
      ? new BrowserWindow({ width: 1920, height: 1080, webPreferences: { partition: PART, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
      : new BrowserWindow({
        width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
        webPreferences: { partition: PART, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
      })
    win.setMenuBarVisibility(false)
    win.webContents.setUserAgent(B.DEFAULT_USER_AGENT)
    win.webContents.setBackgroundThrottling(false)
    return win
  }

  async function run() {
    await ensureLogin()
    const win = createWindow()
    const wc = win.webContents
    const clicks = []
    const pageErrors = []
    wc.on('console-message', (_e, level, message) => {
      const text = String(message)
      if (text.startsWith('__AKA_V716__')) { try { clicks.push({ at: Date.now(), ...JSON.parse(text.slice(12)) }) } catch {} }
    })
    wc.on('dom-ready', () => { wc.mainFrame.executeJavaScript(SPY, true).catch(error => pageErrors.push('không gắn được bộ theo dõi: ' + String(error).slice(0, 120))) })
    wc.on('render-process-gone', (_e, d) => pageErrors.push('trang bị sập: ' + (d && d.reason)))
    const snapshot = async () => {
      try { return await Promise.race([wc.mainFrame.executeJavaScript('window.__akaSpy ? window.__akaSpy.snapshot() : null', true), new Promise(r => setTimeout(() => r(null), 4000))]) } catch { return null }
    }
    const metrics = () => {
      const list = app.getAppMetrics()
      const pid = wc.getOSProcessId()
      const pick = m => (m ? { cpu: +m.cpu.percentCPUUsage.toFixed(1), memMb: Math.round(m.memory.workingSetSize / 1024) } : null)
      return { page: pick(list.find(m => m.pid === pid)), main: pick(list.find(m => m.type === 'Browser')), gpu: pick(list.find(m => m.type === 'GPU')) }
    }
    const navs = []
    class TracedPC extends B.PageController {
      async navigate(url) {
        const t0 = Date.now()
        let error = ''
        // --url (thử script trên trang giả): block tải lại "https://www.facebook.com" cũng phải về trang giả.
        if (cfg.url && /^https:\/\/www\.facebook\.com\/?$/.test(String(url))) url = cfg.url
        try { return await super.navigate(url) } catch (e) { error = String(e && e.message || e); throw e } finally { navs.push({ at: t0, ms: Date.now() - t0, error }) }
      }
    }
    const pc = new TracedPC(wc)
    const iterations = []
    const timeline = []
    let cur = null
    const t0 = Date.now()
    const sample = async () => {
      const s = await snapshot()
      timeline.push({ sec: Math.round((Date.now() - t0) / 1000), ...metrics(), ...(s ? { posts: s.posts, nodes: s.nodes, videos: s.videos, playing: s.playing, unmuted: s.unmuted, heapMb: s.heapMb } : {}) })
    }
    const sampler = setInterval(sample, 30000)
    setTimeout(sample, 8000)
    const pending = []
    const onStepProgress = step => {
      if (step.status === 'running') return
      const id = step.nodeId
      const o = step.output || {}
      const ms = step.durationMs != null ? step.durationMs : (step.startedAt && step.finishedAt ? Date.parse(step.finishedAt) - Date.parse(step.startedAt) : null)
      if (id === 'select_post') {
        cur = { n: iterations.length + 1, at: Date.now(), selectMs: ms, hasPost: o.hasPost === true, total: o.total, notReady: o.notReady, loadTries: o.loadTries, scrollSteps: o.scrollSteps, jumped: o.jumped, session: o.sessionIndex, error: step.status === 'error' ? String(step.error).slice(0, 200) : (o.error || '') }
        iterations.push(cur)
        const it = cur
        pending.push(snapshot().then(s => { if (s) { it.key = s.key && s.hasCurrent ? sha(s.key) : ''; it.key80 = s.key80 && s.hasCurrent ? sha(s.key80) : ''; it.domPosts = s.posts; it.nodes = s.nodes; it.videos = s.videos; it.playing = s.playing; it.unmuted = s.unmuted; it.scrollY = s.scrollY; it.path = s.path } Object.assign(it, { mem: metrics() }) }))
      } else if (cur) {
        if (id === 'read_post') { cur.nameLen = String(o.targetName || o.authorName || '').length; cur.contentLen = String(o.postContent || o.content || '').length }
        if (id === 'wait_read') { cur.readable = o.readablePost === true; cur.readMs = ms }
        if (id === 'like_post') { cur.liked = o.liked === true; cur.alreadyLiked = o.alreadyLiked === true; cur.likeSkip = o.skipReason || '' }
        if (id === 'advance_cursor') {
          cur.sessionEnd = o.sessionEnd ? String(o.sessionEnd) : ''; cur.reloaded = o.reloaded === true; cur.restMs = o.restMs; cur.sessionPosts = o.sessionPosts; cur.endReason = o.endReason || ''; cur.advanceMs = ms
          const it = cur
          const line = it.hasPost
            ? `bài ${it.n} (phiên ${it.session ?? '-'}): chọn ${it.selectMs} ms, trang có ${it.domPosts ?? '?'} bài / ${it.nodes ?? '?'} phần tử, đọc được ${it.readable === true}${it.liked ? ', ĐÃ THÍCH' : ''}${it.alreadyLiked ? ', đã thích từ trước' : ''}${it.likeSkip && !it.alreadyLiked ? ' [' + it.likeSkip + ']' : ''}`
            : `vòng ${it.n}: KHÔNG CÓ BÀI (chọn ${it.selectMs} ms, trang có ${it.total ?? '?'} bài${it.notReady ? ', ' + it.notReady + ' bài chưa đọc được' : ''})`
          say(line + (it.sessionEnd ? ` → hết phiên (${it.sessionEnd}, ${it.sessionPosts} bài)${it.reloaded ? ', nghỉ ' + Math.round((it.restMs || 0) / 1000) + ' giây rồi tải lại trang chủ' : ''}${it.endReason ? ', kết thúc: ' + it.endReason : ''}` : ''))
        }
      }
      if (step.status === 'error') say(`  ✗ bước ${id} lỗi: ${String(step.error).slice(0, 200)}`)
    }
    const vars = {
      // Block chỉ lướt khi còn lượt thích / bình luận và chỉ thích khi có "tính chất bài" + AI trả lời có. Hạn thích đặt dư 1 lượt để lượt
      // lướt đủ thời gian (qua cả lần tải lại trang chủ); AI giả chỉ trả lời "có" cho tới khi đủ --likes bài, cách nhau --like-every bài.
      newsfeedTimeMinutes: cfg.minutes, enablePostLike: true, newsfeedLikeKind: 'bất kỳ', newsfeedLikeLimit: cfg.likes + 1,
      enableComment: false, newsfeedCommentKind: '', newsfeedCommentLimit: 0, newsfeedCommentContent: '', newsfeedCommentUseAI: false,
      allowNewsfeedLike: true, allowNewsfeedComment: false
    }
    let aiCalls = 0
    let lastYes = -cfg.likeEvery
    const runtimeHelpers = {
      async callAIUsing() {
        aiCalls++
        const yes = iterations.filter(i => i.liked).length < cfg.likes && aiCalls - lastYes >= cfg.likeEvery
        if (yes) lastYes = aiCalls
        return { ok: true, content: yes ? 'Có' : 'Không' }
      }
    }
    const ctrl = new AbortController()
    const killer = setTimeout(() => ctrl.abort(), (cfg.minutes * 1.6 + 15) * 60000)
    process.on('SIGINT', () => { say('Nhận lệnh dừng, đang kết thúc lượt…'); ctrl.abort() })
    say(`Bắt đầu lướt ${cfg.minutes} phút bằng code ${isV716 ? 'V716' : 'đang chạy trên production'}, tối đa ${cfg.likes} lượt thích, cửa sổ ${cfg.show ? 'hiện' : 'ẩn như app'}.`)
    const engine = new B.WorkflowEngineV2()
    let res
    try {
      res = await engine.run({ id: fixture.workflow.id, nodes, edges: fixture.workflow.edges }, vars, pc,
        { persist: false, preparedBlocks: blocks, runtimeHelpers, signal: ctrl.signal, onStepProgress })
    } catch (error) {
      res = { status: 'thrown', error: String(error && error.stack || error), steps: [] }
    }
    clearTimeout(killer)
    clearInterval(sampler)
    await Promise.all(pending).catch(() => {})
    await new Promise(r => setTimeout(r, 3500))
    await sample().catch(() => {})
    const elapsedMs = Date.now() - t0
    const url = wc.getURL()
    if (!win.isDestroyed()) win.destroy()
    return evaluate({ res, vars, iterations, clicks, navs, timeline, elapsedMs, aborted: ctrl.signal.aborted, pageErrors, url })
  }

  function evaluate({ res, vars, iterations, clicks, navs, timeline, elapsedMs, aborted, pageErrors, url }) {
    const v = []
    const notes = []
    const st = vars.newsfeedState || {}
    const steps = res.steps || []
    if (res.status !== 'completed') v.push(`bộ chạy kết thúc ${res.status}: ${String(res.error || '').slice(0, 300)}${aborted ? ' (bị dừng)' : ''}`)
    const errSteps = steps.filter(s => s.status === 'error')
    if (errSteps.length) v.push('bước lỗi: ' + errSteps.slice(0, 5).map(s => `${s.nodeId}: ${String(s.error).slice(0, 160)}`).join(' | '))
    for (const m of pageErrors) v.push(m)
    if (/\/(checkpoint|login)/.test(url)) v.push('Facebook đưa tài khoản tới trang xác minh / đăng nhập: ' + url.split('?')[0])

    const withPost = iterations.filter(i => i.hasPost)
    const noPost = iterations.filter(i => !i.hasPost)
    const sessions = Number(st.sessionIndex || 1)
    const likesOut = iterations.filter(i => i.liked).length
    const realClicks = clicks.filter(c => c.t === 'click')
    if (iterations.length === 0) v.push('không lướt được bài nào')
    if (withPost.length > 0 && withPost.filter(i => i.readable).length === 0) v.push('không bài nào đọc được tên người đăng / nội dung')
    // Bấm Thích.
    for (const c of realClicks) {
      if (c.likedBefore) v.push(`bấm vào nút đang ở trạng thái đã thích ("${c.label}") = bỏ thích`)
      if (!c.inCurrent) v.push(`bấm nút "${c.label}" ngoài bài đang xử lý`)
      if (c.inNestedArticle) v.push(`bấm nút "${c.label}" của bình luận / bài lồng bên trong`)
      if (!c.likedAfter) notes.push(`sau khi bấm "${c.label}" 2,5 giây, nút chưa chuyển sang trạng thái đã thích (nhãn sau: "${c.labelAfter}"): cần nhìn lại bằng mắt`)
    }
    if (realClicks.length !== likesOut) v.push(`số cú bấm Thích trên trang (${realClicks.length}) khác số dòng "đã like" (${likesOut})`)
    if (likesOut > Math.max(0, cfg.likes)) v.push(`like ${likesOut} > hạn ${cfg.likes}`)
    if (cfg.likes === 0 && realClicks.length) v.push(`chế độ chỉ lướt mà có ${realClicks.length} cú bấm Thích`)
    // Bài bị chọn lại.
    const count = field => { const m = new Map(); for (const i of withPost) if (i[field]) m.set(i[field], (m.get(i[field]) || 0) + 1); return [...m.values()].filter(n => n > 1).length }
    const dup = count('key')
    const dup80 = count('key80')
    if (isV716 && dup) v.push(`${dup} bài bị chọn lại trong cùng lượt`)
    if (isV716 && dup80 > dup) notes.push(`${dup80 - dup} cặp bài cùng người đăng, trùng 80 ký tự đầu nhưng nội dung khác nhau (bài cùng mẫu), không tính là chọn lại`)
    if (isV716) {
      if (res.status === 'completed' && !END_REASONS.has(st.endReason)) v.push(`kết thúc không có lý do (endReason "${st.endReason}")`)
      if (noPost.length > sessions + 2) v.push(`${noPost.length} vòng không có bài / ${sessions} phiên (quay rỗng)`)
      for (const i of iterations) {
        if (i.sessionEnd && Number(i.sessionPosts) > 30) v.push(`phiên ${i.session} có ${i.sessionPosts} bài (> 30)`)
        if (i.reloaded && (i.restMs < 20000 || i.restMs > 90000)) v.push(`nghỉ ${i.restMs} ms trước khi tải lại, ngoài 20–90 giây`)
      }
      const maxMs = Number(st.maxMs)
      const longest = Math.max(0, ...iterations.map((i, k) => (k ? i.at - iterations[k - 1].at : 0)))
      if (Number.isFinite(maxMs) && elapsedMs > maxMs + longest + 4 * 60000) v.push(`lượt chạy ${(elapsedMs / 60000).toFixed(1)} phút > đặt ${(maxMs / 60000).toFixed(1)} phút`)
      if (st.endReason === 'no_more_posts' && withPost.length < 5) v.push(`báo hết bài khi mới lướt ${withPost.length} bài`)
      if (st.endReason === 'reload_failed') v.push('tải lại trang chủ hỏng cả hai lần')
    }
    const sel = iterations.map(i => Number(i.selectMs) || 0).sort((a, b) => a - b)
    const q = p => (sel.length ? sel[Math.min(sel.length - 1, Math.floor(sel.length * p))] : 0)
    const firstEmpty = iterations.findIndex(i => !i.hasPost)
    const summary = {
      code: cfg.code, minutes: cfg.minutes, hidden: !cfg.show, status: res.status, endReason: st.endReason || '', elapsedMinutes: +(elapsedMs / 60000).toFixed(1),
      iterations: iterations.length, withPost: withPost.length, noPost: noPost.length, firstEmptyAt: firstEmpty >= 0 ? firstEmpty + 1 : null,
      sessions, reloads: Number(st.reloads || 0), navs: navs.length, navFails: navs.filter(n => n.error).length,
      likes: likesOut, likeClicks: realClicks.length, alreadyLiked: iterations.filter(i => i.alreadyLiked).length, duplicatePicks: dup,
      selectMs: { p50: q(0.5), p90: q(0.9), max: sel[sel.length - 1] || 0 },
      maxDomPosts: Math.max(0, ...iterations.map(i => i.domPosts || 0)), maxNodes: Math.max(0, ...iterations.map(i => i.nodes || 0)),
      maxVideosPlaying: Math.max(0, ...timeline.map(t => t.playing || 0), ...iterations.map(i => i.playing || 0)),
      maxVideosUnmuted: Math.max(0, ...timeline.map(t => t.unmuted || 0), ...iterations.map(i => i.unmuted || 0)),
      pageMemMb: { first: (timeline[0] || {}).page ? timeline[0].page.memMb : null, max: Math.max(0, ...timeline.map(t => (t.page ? t.page.memMb : 0))), last: timeline.length && timeline[timeline.length - 1].page ? timeline[timeline.length - 1].page.memMb : null },
      pageCpuAvg: timeline.length ? +(timeline.reduce((a, t) => a + (t.page ? t.page.cpu : 0), 0) / timeline.length).toFixed(1) : null,
      mainCpuAvg: timeline.length ? +(timeline.reduce((a, t) => a + (t.main ? t.main.cpu : 0), 0) / timeline.length).toFixed(1) : null
    }
    return { summary, violations: v, notes: [...new Set(notes)], iterations, clicks: realClicks, navs, timeline }
  }

  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    let out
    try { out = await run() } catch (error) { out = { summary: { code: cfg.code }, violations: ['lỗi bộ thử: ' + String(error && error.stack || error)], notes: [], iterations: [], clicks: [], navs: [], timeline: [] } }
    fs.writeFileSync(cfg.out, JSON.stringify(out, null, 1))
    const s = out.summary
    console.log('\n===== Tổng kết =====')
    console.log(`Code ${s.code}, đặt ${s.minutes} phút, chạy ${s.elapsedMinutes} phút, kết thúc: ${s.status} / ${s.endReason || '-'}`)
    console.log(`${s.iterations} vòng: ${s.withPost} có bài, ${s.noPost} không có bài${s.firstEmptyAt ? ' (lần đầu ở vòng ' + s.firstEmptyAt + ')' : ''}; ${s.sessions} phiên, ${s.reloads} lần tải lại trang chủ (${s.navFails} lần mở trang lỗi)`)
    console.log(`Thích: ${s.likes} bài (${s.likeClicks} cú bấm trên trang), ${s.alreadyLiked} bài đã thích từ trước được bỏ qua; ${s.duplicatePicks} bài bị chọn lại`)
    console.log(`Bước chọn bài: giữa ${s.selectMs && s.selectMs.p50} ms, 90% dưới ${s.selectMs && s.selectMs.p90} ms, lâu nhất ${s.selectMs && s.selectMs.max} ms`)
    console.log(`Trang: nhiều nhất ${s.maxDomPosts} bài / ${s.maxNodes} phần tử; video đang phát cùng lúc nhiều nhất ${s.maxVideosPlaying} (có tiếng ${s.maxVideosUnmuted})`)
    console.log(`Bộ nhớ trang: đầu ${s.pageMemMb && s.pageMemMb.first} MB, cao nhất ${s.pageMemMb && s.pageMemMb.max} MB, cuối ${s.pageMemMb && s.pageMemMb.last} MB; CPU trung bình: trang ${s.pageCpuAvg}%, tiến trình chính ${s.mainCpuAvg}%`)
    for (const x of out.notes) console.log('~ ' + x)
    for (const x of out.violations) console.log('✗ ' + x)
    console.log(out.violations.length ? `\n${out.violations.length} vi phạm` : '\nKhông có vi phạm')
    app.exit(0)
  })
}

if (process.versions.electron) electronMain()
else launcher().catch(error => { console.error(error); process.exit(1) })

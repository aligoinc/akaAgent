#!/usr/bin/env node
// Kiểm thử lặp V716 (lướt newsfeed Facebook) trên giao diện: chạy ĐÚNG bộ chạy workflow của app (WorkflowEngineV2 + BlockExecutor +
// PageController thật, trong cửa sổ chạy ngầm của Electron cấu hình như BackgroundPageManager) với workflow 325 và code mọi block đọc từ
// production 03/12 (scripts/fixtures/engine-v2-facebook/v716-workflow325-20261203.json); 5 block V716 lấy ở newsfeed-v716/*.block.js.
// Trang www.facebook.com là trang giả sinh ngẫu nhiên theo hạt giống (v716-fuzz-feed.cjs): kiểu DOM, gỡ bài cũ, tải thêm, bài lặp lại sau
// khi tải lại trang, trạng thái đã thích, khung bình luận, trang lỗi / trang chặn, mở trang hỏng, cấu hình chiến dịch sai lệch cố ý.
// Đồng hồ của bộ chạy và của trang tăng tốc SPEED lần (v716-fuzz-clock.mjs).
//
//   node scripts/engine-v2-facebook/v716-fuzz.cjs --seed 1 --n 12 [--code v716|live] [--posts <posts.json>] [--configs <configs.json>]
//        [--speed 60] [--parallel 3] [--max-minutes 45] [--only <hạt giống,...>] [--out <tệp kết quả>]
// Cần Electron 33 (ELECTRON_BIN hoặc node_modules/electron/dist/electron) và máy có màn hình (Linux không màn hình: xvfb-run -a).
// Mã thoát 1 khi có vi phạm.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-v716-fuzz-'))
  const bundle = path.join(dir, 'runtime.cjs')
  const STUBS = {
    blockRepository: 'module.exports = { getBlock: async () => null }',
    workflowV2Repository: 'module.exports = { getWorkflow: async () => null }',
    runV2Repository: 'module.exports = { createRun: async () => 1, updateRun: async () => {}, createRunStep: async () => 1, updateRunStep: async () => {} }',
    elementV2Repository: 'module.exports = { resolveXpathByName: async name => (globalThis.__v716Elements || {})[name] || null }'
  }
  await build({
    stdin: {
      contents: "export { WorkflowEngineV2 } from './src/main/v2/runtime/workflowEngine'\nexport { PageController } from './src/main/v2/runtime/pageController'\nexport { vnow, wallNow } from './scripts/engine-v2-facebook/v716-fuzz-clock.mjs'\n",
      resolveDir: ROOT, loader: 'ts'
    },
    outfile: bundle, bundle: true, platform: 'node', format: 'cjs', logLevel: 'warning', external: ['electron'],
    inject: [path.join(__dirname, 'v716-fuzz-clock.mjs')],
    plugins: [{ name: 'v716-stubs', setup(p) {
      p.onResolve({ filter: /repositories\/(blockRepository|workflowV2Repository|runV2Repository|elementV2Repository)$/ }, x => ({ path: x.path.split('/').pop(), namespace: 'stub' }))
      p.onLoad({ filter: /.*/, namespace: 'stub' }, x => ({ contents: STUBS[x.path], loader: 'js' }))
    } }]
  })
  const seed = Number(a.seed || 1)
  const n = Number(a.n || 10)
  const seeds = a.only ? a.only.split(',').map(Number) : Array.from({ length: n }, (_, i) => seed * 1000 + i)
  const cfg = {
    bundle, fixture: FIXTURE, codeDir: path.join(__dirname, 'newsfeed-v716'), code: a.code || 'v716', seeds,
    speed: Number(a.speed || 60), parallel: Number(a.parallel || 3), maxMinutes: Number(a['max-minutes'] || 45),
    posts: a.posts ? JSON.parse(fs.readFileSync(a.posts, 'utf8')) : [], configs: a.configs ? JSON.parse(fs.readFileSync(a.configs, 'utf8')).configs || [] : [],
    wrong: a.wrong !== 'false', dump: a.dump === 'true', out: a.out || path.join(dir, 'result.json')
  }
  const cfgFile = path.join(dir, 'cfg.json')
  fs.writeFileSync(cfgFile, JSON.stringify(cfg))
  const bin = process.env.ELECTRON_BIN || require('electron') // đường dẫn tệp chạy Electron của repo (đúng cho cả macOS / Windows)
  const r = spawnSync(bin, [__filename], { stdio: 'inherit', env: { ...process.env, V716_FUZZ_CFG: cfgFile, ELECTRON_DISABLE_SANDBOX: '1' } })
  if (r.error) throw r.error
  const result = fs.existsSync(cfg.out) ? JSON.parse(fs.readFileSync(cfg.out, 'utf8')) : null
  fs.rmSync(path.join(dir, 'cfg.json'), { force: true })
  process.exit(result && result.violations === 0 ? 0 : 1)
}

// ------------------------------------------------------------------ Electron main
function electronMain() {
  const { app, BrowserWindow, session } = require('electron')
  const cfg = JSON.parse(fs.readFileSync(process.env.V716_FUZZ_CFG, 'utf8'))
  globalThis.__V716_SPEED = cfg.speed
  const fixture = JSON.parse(fs.readFileSync(cfg.fixture, 'utf8'))
  globalThis.__v716Elements = fixture.elements
  const B = require(cfg.bundle)
  const { makeScenario, createFeedServer, rng, postProps } = require('./v716-fuzz-feed.cjs')
  const FAIL_REASONS = new Set(['time_up', 'limit_reached', 'no_more_posts', 'reload_failed'])

  const blocks = new Map()
  for (const b of fixture.blocks) {
    const key = V716_KEYS[b.id]
    const code = cfg.code === 'v716' && key ? fs.readFileSync(path.join(cfg.codeDir, `${key}.block.js`), 'utf8') : b.code
    blocks.set(b.id, { id: b.id, name: b.name.replace(/^\[engine\] /, ''), code, category: 'custom', kind: 'custom', configSchema: [], outputSchema: [], defaultConfig: {}, isBuiltin: true })
  }

  class TracedPC extends B.PageController {
    constructor(wc, trace) { super(wc); this.trace = trace }
    async navigate(url) {
      const t0 = B.vnow()
      try { return await super.navigate(url) } finally { this.trace.push({ op: 'navigate', t0, t1: B.vnow(), url }) }
    }
    async evaluate(code, ...a) { this.trace.push({ op: 'evaluate', t0: B.vnow() }); return super.evaluate(code, ...a) }
    async waitForSelector(sel, o) { this.trace.push({ op: 'wait', t0: B.vnow() }); return super.waitForSelector(sel, o) }
  }

  async function runScenario(seed) {
    const scn = makeScenario(seed, { pool: cfg.posts, configs: cfg.configs, wrong: cfg.wrong, maxMinutes: cfg.maxMinutes })
    scn.speed = cfg.speed
    const server = createFeedServer(scn)
    const part = `v716fz-${seed}-${process.pid}`
    const ses = session.fromPartition(part)
    ses.protocol.handle('https', async req => {
      const u = new URL(req.url)
      if (u.hostname !== 'www.facebook.com') return new Response('', { status: 404 })
      if (u.pathname === '/__ev') {
        try { server.event(JSON.parse(await req.text())) } catch {}
        return new Response(null, { status: 204 })
      }
      if (u.pathname === '/' || u.pathname === '') {
        const pg = server.page()
        if (pg.fail) throw new Error('mất mạng giả')
        return new Response(pg.html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      }
      return new Response('', { status: 404 })
    })
    const win = new BrowserWindow({
      width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
      webPreferences: { partition: part, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true }
    })
    win.webContents.setBackgroundThrottling(false)
    const pageErrors = []
    win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && pageErrors.length < 5) pageErrors.push(String(message).slice(0, 200)) })
    const trace = []
    const pc = new TracedPC(win.webContents, trace)
    const ai = rng(seed * 17 + 3)
    let aiCalls = 0
    const runtimeHelpers = {
      async callAIUsing(code, payload) {
        aiCalls++
        if (ai() < scn.feed.aiError) return { ok: false, error: 'AI lỗi giả' }
        const q = String(payload && payload.question || '')
        if (q.startsWith('Bài viết sau có tính chất')) return { ok: true, content: ai() < scn.feed.aiYes ? 'Có' : 'Không' }
        return { ok: true, content: 'Bình luận AI ' + aiCalls }
      }
    }
    if (scn.feed.prepared) {
      let n = 0
      runtimeHelpers.prepareCampaignContent = async () => {
        const vs = String(scn.vars.newsfeedCommentContent || '').split('|').map(s => s.trim()).filter(Boolean)
        const content = vs.length ? vs[n % vs.length] : ''
        return { content, variantIndex: n++ }
      }
    }
    const vars = { ...scn.vars }
    const engine = new B.WorkflowEngineV2()
    const ctrl = new AbortController()
    const minutes = Number(vars.newsfeedTimeMinutes)
    const capMinutes = Number.isFinite(minutes) && minutes > 0 && minutes < cfg.maxMinutes ? minutes : cfg.maxMinutes
    const realCapMs = (capMinutes * 60000 * 1.6 + 25 * 60000) / cfg.speed + 60000
    const killer = setTimeout(() => ctrl.abort(), realCapMs)
    const v0 = B.vnow()
    let res
    try {
      res = await engine.run({ id: fixture.workflow.id, nodes: fixture.workflow.nodes, edges: fixture.workflow.edges }, vars, pc,
        { persist: false, preparedBlocks: blocks, runtimeHelpers, signal: ctrl.signal })
    } catch (error) {
      res = { status: 'thrown', error: String(error && error.stack || error), steps: [] }
    } finally {
      clearTimeout(killer)
    }
    const v1 = B.vnow()
    await new Promise(r => setTimeout(r, 400))
    const maxPosts = await win.webContents.executeJavaScript('window.__maxPosts || 0').catch(() => -1)
    win.destroy()
    const r = evaluate({ seed, scn, server, res, vars, trace, elapsedMs: v1 - v0, aborted: ctrl.signal.aborted, maxPosts })
    // --dump: ghi sự kiện của trang giả và đầu ra các bước chính để soi một kịch bản (chứa nội dung bài mẫu: để ngoài repo).
    if (cfg.dump) fs.writeFileSync(`${cfg.out}.${seed}.dump.json`, JSON.stringify({ events: server.st.events.filter(e => e.t !== 'dom'), lists: server.st.lists,
      steps: (res.steps || []).filter(s => ['select_post', 'read_post', 'like_post', 'advance_cursor'].includes(s.nodeId)).map(s => ({ n: s.nodeId, k: s.stepKey, o: s.output })) }, null, 1))
    for (const m of pageErrors) r.violations.push('lỗi JS trên trang giả: ' + m)
    r.ok = r.violations.length === 0
    return r
  }

  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim() }

  function evaluate({ seed, scn, server, res, vars, trace, elapsedMs, aborted, maxPosts }) {
    const v = []
    const known = []
    const st = vars.newsfeedState || {}
    const steps = res.steps || []
    const out = id => steps.filter(s => s.nodeId === id && s.status === 'success').map(s => s.output || {})
    const selects = out('select_post')
    const advances = out('advance_cursor')
    const likes = out('like_post').filter(o => o.liked === true)
    const comments = out('comment_submit').filter(o => o.commented === true)
    const finals = out('finalize')
    const events = server.st.events
    const f = scn.feed
    const freqLimited = res.status === 'failed' && /giới hạn tần suất/.test(String(res.error || ''))
    const isV716 = cfg.code === 'v716'

    if (res.status !== 'completed' && !freqLimited) v.push(`bộ chạy kết thúc ${res.status}: ${String(res.error || '').slice(0, 300)}${aborted ? ' (bị cắt vì quá giờ thử)' : ''}`)
    const errSteps = steps.filter(s => s.status === 'error')
    if (errSteps.length && !freqLimited) v.push('bước lỗi: ' + errSteps.map(s => `${s.stepKey || s.nodeId}: ${String(s.error).slice(0, 160)}`).join(' | '))

    // Thích / bỏ thích.
    const byPost = new Map()
    for (const e of events) {
      if (!['like', 'unlike', 'comment', 'commentLike'].includes(e.t)) continue
      const k = e.id
      if (!byPost.has(k)) byPost.set(k, [])
      byPost.get(k).push(e.t)
    }
    const colorOnly = f.likeStyle === 'colorOnly'
    for (const [id, types] of byPost) {
      const lk = types.filter(t => t === 'like').length
      const un = types.filter(t => t === 'unlike').length
      if (un) (colorOnly ? known : v).push(`bài ${id}: bỏ thích ${un} lần (${types.join(',')})`)
      if (lk > 1) (colorOnly ? known : v).push(`bài ${id}: bấm Thích ${lk} lần`)
      if (types.includes('commentLike')) v.push(`bài ${id}: bấm Thích vào bình luận`)
      if (types.filter(t => t === 'comment').length > 1) v.push(`bài ${id}: bình luận ${types.filter(t => t === 'comment').length} lần`)
    }
    const likeEvents = events.filter(e => e.t === 'like' || e.t === 'unlike')
    for (const e of likeEvents) if (e.current !== e.id) v.push(`bấm Thích bài ${e.id} trong khi bài đang xử lý là ${e.current}`)
    for (const e of events.filter(e => e.t === 'comment')) if (e.current !== e.id) v.push(`bình luận bài ${e.id} trong khi bài đang xử lý là ${e.current}`)
    // Một bài (cùng người đăng + nội dung) chỉ được chọn làm bài đang xử lý một lần trong cả lượt, kể cả sau khi tải lại trang chủ, bài lặp
    // trong cùng lần tải và bài đăng lại (mã riêng, người đăng + nội dung của bài gốc: src).
    if (isV716) {
      const picked = new Map()
      for (const e of events) if (e.t === 'current') picked.set(e.src ?? e.id, (picked.get(e.src ?? e.id) || 0) + 1)
      const again = [...picked].filter(([id, n]) => n > 1 && postProps(scn, id).content)
      if (again.length) v.push(`${again.length} bài bị chọn lại: ${again.slice(0, 5).map(([id, n]) => id + '×' + n).join(', ')}`)
    }
    // Dòng lịch sử (đầu ra block thích) phải đúng bài đã bấm.
    const okLikeEvents = likeEvents.filter(e => e.t === 'like' || colorOnly)
    if (okLikeEvents.length !== likes.length) v.push(`số lần bấm Thích (${okLikeEvents.length}) khác số dòng "đã like" (${likes.length})`)
    for (let i = 0; i < Math.min(okLikeEvents.length, likes.length); i++) {
      const e = okLikeEvents[i]
      const o = likes[i]
      if (norm(o.targetName) !== norm(e.name)) v.push(`like ${i}: dòng lịch sử ghi người đăng "${o.targetName}" mà bấm bài của "${e.name}"`)
      // So bỏ khoảng trắng: bài nhiều dòng đọc lúc phần nội dung chưa được vẽ thì hai dòng dính liền nhau (bước đọc bài không thuộc bản sửa này).
      const tight = x => norm(x).replace(/\s/g, '')
      const head = tight(e.content).slice(0, 26)
      if (head && !tight(o.postContent).startsWith(head)) v.push(`like ${i}: nội dung dòng lịch sử khác bài đã bấm`)
    }
    const commentEvents = events.filter(e => e.t === 'comment')
    // Báo giới hạn tần suất: block gửi bình luận ném lỗi SAU khi đã gửi nên bình luận cuối không có dòng lịch sử (có từ trước V716).
    if (commentEvents.length !== comments.length + (freqLimited ? 1 : 0)) v.push(`số bình luận gửi (${commentEvents.length}) khác số dòng "đã comment" (${comments.length})`)
    for (let i = 0; i < Math.min(commentEvents.length, comments.length); i++) {
      if (norm(commentEvents[i].text) !== norm(comments[i].text)) v.push(`comment ${i}: chữ đã gửi khác chữ ghi lịch sử`)
    }
    // Hạn mức.
    const fin = Number(st.likeDone || 0)
    const toNum = x => { const n = Math.floor(Number(x)); return Number.isFinite(n) ? Math.max(0, n) : 0 }
    const likeCap = vars.enablePostLike === true && vars.allowNewsfeedLike !== false ? toNum(vars.newsfeedLikeLimit ?? 10) : 0
    const commentCap = vars.enableComment === true && vars.allowNewsfeedComment !== false ? toNum(vars.newsfeedCommentLimit ?? 10) : 0
    if (likes.length > likeCap) v.push(`like ${likes.length} > hạn ${likeCap}`)
    if (comments.length > commentCap) v.push(`comment ${comments.length} > hạn ${commentCap}`)
    if (fin !== likes.length && !freqLimited) v.push(`likeDone ${fin} khác số like ${likes.length}`)

    // Mọi bài đều có nút Thích của chính nó mà block thích báo không thấy nút: chọn nút sai chỗ.
    const likeOuts = out('like_post')
    if (f.noLike === 0 && f.likeStyle !== 'english') {
      const miss = likeOuts.filter(o => /Không tìm thấy nút Thích/.test(String(o.skipReason || '')))
      if (miss.length) v.push(`${miss.length} lần không thấy nút Thích dù mọi bài đều có`)
    }
    const iterations = selects.length
    const noPost = selects.filter(o => o.hasPost !== true).length
    const sessions = Number(st.sessionIndex || 1)
    const maxMs = Number(st.maxMs)
    let longestIter = 0
    const iterStarts = steps.filter(s => s.nodeId === 'select_post').map(s => Date.parse(s.startedAt || '') || 0)
    for (let i = 1; i < iterStarts.length; i++) longestIter = Math.max(longestIter, iterStarts[i] - iterStarts[i - 1])
    if (iterations === 0 && res.status === 'completed' && (likeCap > 0 || commentCap > 0)) v.push(`không lướt bài nào dù còn lượt (like ${likeCap}, comment ${commentCap})`)
    if (isV716 && res.status === 'completed') {
      if (!finals.length) v.push('không chạy bước kết thúc lượt')
      const started = st.shouldContinue !== undefined
      if (started && iterations > 0 && !FAIL_REASONS.has(st.endReason) && iterations < 1000) v.push(`kết thúc không có lý do (endReason "${st.endReason}")`)
      if (noPost > sessions + 2) v.push(`${noPost} vòng không có bài / ${sessions} phiên (quay rỗng)`)
      // Feed không bao giờ hết, tải thêm nhanh và không lỗi: không được có phiên "không có bài mới" (báo hết bài giả).
      const falseEmpty = selects.filter(o => o.hasPost !== true && !o.notReady)
      if (f.supply === 'endless' && f.loadFail === 0 && f.loadDelay[1] <= 2500 && !server.st.checkpoints && falseEmpty.length > 0)
        v.push(`feed không hết mà ${noPost} lần báo không có bài mới: ${JSON.stringify(selects.filter(o => o.hasPost !== true)[0]).slice(0, 220)}`)
      if (iterations >= 1000) known.push('chạm trần 1.000 vòng của node vòng lặp')
      if (!Number.isFinite(maxMs) || maxMs <= 0) v.push(`thời gian lượt không hợp lệ: maxMs ${st.maxMs}`)
      else if (elapsedMs > maxMs + longestIter + 4 * 60000) v.push(`lượt chạy ${(elapsedMs / 60000).toFixed(1)} phút > đặt ${(maxMs / 60000).toFixed(1)} phút + vòng dài nhất ${(longestIter / 60000).toFixed(1)}`)
      if (Array.isArray(st.seenKeys) && st.seenKeys.length > 600) v.push(`nhớ ${st.seenKeys.length} khoá bài (> 600)`)
      for (const o of advances) {
        if (o.sessionEnd && Number(o.sessionPosts) > 30) v.push(`phiên ${o.sessionIndex} có ${o.sessionPosts} bài (> 30)`)
        if (o.restMs > 90000 || o.restMs < 0 || !Number.isFinite(Number(o.restMs))) v.push(`nghỉ ${o.restMs} ms ngoài khoảng`)
        if (o.reloaded && o.restMs < 20000) v.push(`nghỉ ${o.restMs} ms < 20 giây trước khi tải lại`)
      }
      if (Number.isFinite(Number(st.restMsTotal)) === false) v.push(`tổng nghỉ không hợp lệ ${st.restMsTotal}`)
      // Sau mỗi lần mở trang phải nghỉ rồi mới thao tác trang tiếp.
      for (let i = 0; i < trace.length; i++) {
        if (trace[i].op !== 'navigate') continue
        const next = trace.slice(i + 1).find(t => t.op !== 'navigate')
        if (next && next.t0 - trace[i].t1 < 1400) v.push(`thao tác trang ${Math.round(next.t0 - trace[i].t1)} ms sau khi mở trang`)
      }
    }
    const bad = v.length
    return {
      seed, ok: bad === 0, violations: v, known,
      metrics: {
        code: cfg.code, layout: f.layout, scroll: f.scroll, trigger: f.loadTrigger, supply: f.supply, prune: f.prune, likeStyle: f.likeStyle, comment: f.commentStyle,
        lines: f.contentLines, lazy: f.lazyRender, minutes: vars.newsfeedTimeMinutes, likeLimit: vars.newsfeedLikeLimit, likeKind: Boolean(vars.newsfeedLikeKind), commentOn: vars.enableComment,
        status: res.status, endReason: st.endReason, iterations, noPost, sessions, reloads: st.reloads, likes: likes.length, comments: comments.length,
        skippedSeen: st.skippedSeen, loads: server.st.loads, navFails: server.st.navFails, checkpoints: server.st.checkpoints,
        virtualMinutes: +(elapsedMs / 60000).toFixed(1), stateMinutes: advances.length ? +(Number(advances[advances.length - 1].elapsedMs) / 60000).toFixed(1) : null,
        stepMinutes: Object.fromEntries(Object.entries(steps.reduce((m, s) => { m[s.nodeId] = (m[s.nodeId] || 0) + (Number(s.durationMs) || 0); return m }, {})).map(([k, x]) => [k, +(x / 60000).toFixed(1)]).filter(([, x]) => x >= 0.3)), maxPosts: Math.max(0, ...events.filter(e => e.t === 'dom').map(e => e.posts)),
        firstSelect: selects[0] ? JSON.stringify(selects[0]).slice(0, 200) : '',
        emptySelects: selects.filter(o => o.hasPost !== true).slice(0, 6)
      }
    }
  }

  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    const results = []
    const queue = cfg.seeds.slice()
    async function worker() {
      while (queue.length) {
        const s = queue.shift()
        let r
        try { r = await runScenario(s) } catch (error) { r = { seed: s, ok: false, violations: ['lỗi bộ thử: ' + (error && error.stack || error)], known: [], metrics: {} } }
        results.push(r)
        const m = r.metrics || {}
        console.log(`${r.ok ? 'OK  ' : 'FAIL'} seed ${s} [${m.code} ${m.layout}/${m.scroll}/${m.trigger}/${m.supply}/${m.prune}/${m.likeStyle}/${m.comment}${m.lazy ? '/vẽ trễ' : ''}] ${m.minutes} phút: `
          + `${m.status} ${m.endReason || '-'}, ${m.iterations} vòng (${m.noPost} rỗng), ${m.sessions} phiên, ${m.likes} like, ${m.comments} comment, `
          + `${m.virtualMinutes} phút ảo, ${m.loads} lần tải trang, DOM tối đa ${m.maxPosts}`)
        if (m.iterations <= 2 || !r.ok) console.log('     chọn bài lần đầu: ' + m.firstSelect)
        for (const x of r.violations) console.log('     ✗ ' + x)
        for (const x of r.known) console.log('     ~ ' + x)
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, cfg.parallel) }, worker))
    const violations = results.reduce((n, r) => n + r.violations.length, 0)
    fs.writeFileSync(cfg.out, JSON.stringify({ code: cfg.code, seeds: cfg.seeds, violations, results }, null, 1))
    console.log(`\n${results.length} kịch bản, ${results.filter(r => r.ok).length} sạch, ${violations} vi phạm (${cfg.code})`)
    app.exit(0)
  })
}

if (process.versions.electron) electronMain()
else launcher().catch(error => { console.error(error); process.exit(1) })

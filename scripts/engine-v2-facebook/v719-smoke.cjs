#!/usr/bin/env node
// Kiểm V719 (đăng fanpage: video, Reels, dùng lại mã Business, nick không quản lý Page; docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026),
// không chạm DB thật, không gọi Facebook:
//   CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v719-smoke.cjs     (V719_ONLY=code|sql chạy một phần)
// 1. Code block 2878: chạy nguyên code (bản đang chạy và bản V719) trong sandbox như BlockExecutor; page.apiCall / page.fileInfo là code thật
//    của PageController (esbuild), gọi một máy chủ Graph giả trên máy (graph, graph-video, rupload): kiểm từng byte video nhận được, gửi lại phần
//    dở khi rớt mạng, chờ xử lý (đồng hồ ảo), mọi mã lỗi mới, ảnh đi y bản đang chạy.
// 2. PostgreSQL cục bộ: DB engine như production (bootstrap + V556–V559, V563, V575, V591, V597) + block 2878 / 2669 / bước 18 đúng bản đọc
//    04/12; chạy nguyên văn migration: chỉ block 2878 / bước 18 / 5 mã / 5 chính sách đổi, chính sách và tín hiệu ra đúng, không apply lại
//    được, bản gỡ trả về như cũ.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const V = require('../build-v719-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const ONLY = process.env.V719_ONLY || ''
let passed = 0
let failed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}: ${error.stack || error.message}`) }
}

// ---------------------------------------------------------------- PageController thật (chỉ phần mạng / tệp)
let PageControllerClass = null
async function loadPageController() {
  if (PageControllerClass) return PageControllerClass
  const esbuild = require(path.join(ROOT, 'node_modules/esbuild'))
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main/v2/runtime/pageController.ts')], bundle: true, platform: 'node', format: 'cjs', write: false,
    target: 'node20', logLevel: 'silent', plugins: [{
      name: 'electron-stub',
      setup(build) {
        build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
      }
    }]
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  PageControllerClass = mod.exports.PageController
  if (!PageControllerClass) throw new Error('Không nạp được PageController')
  return PageControllerClass
}

// ---------------------------------------------------------------- Máy chủ Graph giả
const PAGE = '123456789012345'
const USER_TOKEN = 'EAAG-user-token'
const NEW_USER_TOKEN = 'EAAG-user-token-new'
const PAGE_TOKEN = 'EAAG-page-token'
const BUSINESS = 'https://business.facebook.com/content_management'

function graphServer(opts) {
  const state = { requests: [], videoBytes: null, reelsBytes: null, reelsReceived: 0, finish: null, statusPolls: 0, transferCount: 0, dropped: 0 }
  const json = (res, status, body, contentType = 'application/json; charset=UTF-8') => {
    res.writeHead(status, { 'content-type': contentType })
    res.end(JSON.stringify(body))
  }
  const err = (res, code, message, extra = {}) => json(res, 400, { error: { message, type: 'OAuthException', code, ...extra, fbtrace_id: 'TRACE' } })
  const readBody = (req, limit) => new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', c => {
      chunks.push(c)
      size += c.length
      if (limit !== undefined && size >= limit) { req.pause(); resolve({ buf: Buffer.concat(chunks), cut: true }) }
    })
    req.on('end', () => resolve({ buf: Buffer.concat(chunks), cut: false }))
    req.on('error', reject)
  })
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const entry = { method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, form: null }
    state.requests.push(entry)
    try {
      // ---- rupload (Reels)
      if (url.pathname.startsWith('/rupload/')) {
        const offset = Number(req.headers.offset)
        const total = Number(req.headers.file_size)
        entry.form = { offset, total, auth: req.headers.authorization }
        const dropAt = opts.reelsDropAfter && state.dropped < (opts.reelsDropTimes ?? 1) ? opts.reelsDropAfter : undefined
        const { buf, cut } = await readBody(req, dropAt)
        if (!state.reelsBytes) state.reelsBytes = Buffer.alloc(total)
        buf.copy(state.reelsBytes, offset)
        if (cut) {
          state.reelsReceived = offset + buf.length
          state.dropped++
          req.socket.destroy()
          return
        }
        state.reelsReceived = offset + buf.length
        return json(res, 200, { success: true }, 'text/javascript; charset=UTF-8')
      }
      // ---- graph-video (video thường, tải theo phần)
      if (url.pathname === `/gv/${PAGE}/videos`) {
        const ct = String(req.headers['content-type'] || '')
        const { buf } = await readBody(req)
        let form
        if (ct.startsWith('multipart/form-data')) {
          const fd = await new Request('http://x/', { method: 'POST', headers: { 'content-type': ct }, body: buf }).formData()
          form = {}
          for (const [k, v] of fd.entries()) form[k] = typeof v === 'string' ? v : Buffer.from(await v.arrayBuffer())
        } else {
          form = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        }
        entry.form = { ...form, video_file_chunk: form.video_file_chunk ? `<${form.video_file_chunk.length} byte>` : undefined }
        if (form.access_token !== PAGE_TOKEN) return err(res, 190, 'Invalid OAuth access token')
        if (form.upload_phase === 'start') {
          if (opts.videoStartError) return err(res, ...opts.videoStartError)
          const size = Number(form.file_size)
          state.videoSize = size
          state.videoBytes = Buffer.alloc(size)
          return json(res, 200, { upload_session_id: 'SESSION1', video_id: 'VIDEO1', start_offset: '0', end_offset: String(Math.min(size, opts.chunk)) })
        }
        if (form.upload_phase === 'transfer') {
          state.transferCount++
          if (opts.transferDrop && state.dropped < opts.transferDrop) { state.dropped++; req.socket.destroy(); return }
          if (opts.transferError) return err(res, ...opts.transferError)
          const start = Number(form.start_offset)
          const chunk = form.video_file_chunk
          chunk.copy(state.videoBytes, start)
          const next = start + chunk.length
          return json(res, 200, { start_offset: String(next), end_offset: String(Math.min(state.videoSize, next + opts.chunk)) })
        }
        if (form.upload_phase === 'finish') {
          state.finish = form
          if (opts.finishError) return err(res, ...opts.finishError)
          return json(res, 200, { success: true })
        }
        return err(res, 100, 'bad phase')
      }
      // ---- graph thường
      const parts = url.pathname.split('/').filter(Boolean)
      if (req.method === 'GET' && parts.length === 1 && parts[0] === PAGE && url.searchParams.get('fields') === 'access_token') {
        const token = url.searchParams.get('access_token')
        if (opts.pageToken === 'network') { req.socket.destroy(); return }
        if (opts.pageToken === 'http500') return json(res, 500, { error: { message: 'An unexpected error has occurred. Please retry your request later.', code: 2 } })
        if (token === 'STALE') return err(res, 190, 'Error validating access token: Session has expired')
        if (token !== USER_TOKEN && token !== NEW_USER_TOKEN) return err(res, 190, 'Invalid OAuth access token')
        if (opts.pageToken === 'missing') return json(res, 200, { id: PAGE })
        if (opts.pageToken === 'no-permission') {
          return err(res, 100, `Unsupported get request. Object with ID '${PAGE}' does not exist, cannot be loaded due to missing permissions`,
            { type: 'GraphMethodException', error_subcode: 33 })
        }
        if (opts.pageToken === 'other') return err(res, 10, 'Application does not have permission for this action')
        return json(res, 200, { access_token: PAGE_TOKEN, id: PAGE })
      }
      if (req.method === 'GET' && parts.length === 1 && (parts[0] === 'VIDEO1' || parts[0] === 'REEL1')) {
        state.statusPolls++
        const fields = url.searchParams.get('fields')
        if (fields === 'status') {
          return json(res, 200, { id: parts[0], status: { uploading_phase: { status: 'in_progress', bytes_transferred: state.reelsReceived } } })
        }
        const script = opts.status || (() => 'published')
        const kind = script(state.statusPolls)
        if (kind === 'processing') {
          return json(res, 200, { id: parts[0], status: { video_status: 'processing', uploading_phase: { status: 'complete' },
            processing_phase: { status: 'in_progress' }, publishing_phase: { status: 'not_started' } } })
        }
        if (kind === 'error') {
          return json(res, 200, { id: parts[0], status: { video_status: 'error', processing_phase: { status: 'error',
            error: { message: 'Video resolution too low' } } } })
        }
        if (kind === 'http500') return json(res, 500, { error: { message: 'temporary', code: 2 } })
        return json(res, 200, { id: parts[0], permalink_url: opts.permalink === undefined ? `/watch/?v=${parts[0]}` : opts.permalink,
          status: { video_status: 'ready', processing_phase: { status: 'complete' }, publishing_phase: { status: 'complete', publish_status: 'published' } } })
      }
      if (req.method === 'POST' && parts.length === 2 && parts[0] === PAGE && parts[1] === 'video_reels') {
        const { buf } = await readBody(req)
        const form = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        entry.form = form
        if (form.access_token !== PAGE_TOKEN) return err(res, 190, 'Invalid OAuth access token')
        if (form.upload_phase === 'start') {
          if (opts.reelsStartError) return err(res, ...opts.reelsStartError)
          return json(res, 200, { video_id: 'REEL1', upload_url: `${opts.base}/rupload/video-upload/v27.0/REEL1` })
        }
        if (form.upload_phase === 'finish') {
          state.finish = form
          if (opts.reelsFinishError) return err(res, ...opts.reelsFinishError)
          return json(res, 200, { success: true })
        }
      }
      if (req.method === 'POST' && parts.length === 2 && parts[0] === PAGE && parts[1] === 'photos') {
        const ct = String(req.headers['content-type'] || '')
        const { buf } = await readBody(req)
        state.photoCalls = (state.photoCalls || 0) + 1
        if (opts.photoFail && state.photoCalls <= opts.photoFail.times) {
          if (opts.photoFail.mode === 'drop') { req.socket.destroy(); return }
          return json(res, 500, { error: { message: "Please reduce the amount of data you're asking for, then retry your request", code: 1 } })
        }
        const fd = await new Request('http://x/', { method: 'POST', headers: { 'content-type': ct }, body: buf }).formData()
        entry.form = { access_token: fd.get('access_token') === PAGE_TOKEN ? 'PAGE' : 'other', published: fd.get('published'),
          sourceBytes: (await fd.get('source').arrayBuffer()).byteLength }
        state.photoCount = (state.photoCount || 0) + 1
        return json(res, 200, { id: `PHOTO${state.photoCount}` })
      }
      if (req.method === 'POST' && parts.length === 2 && parts[0] === PAGE && parts[1] === 'feed') {
        const { buf } = await readBody(req)
        const form = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        entry.form = { ...form, access_token: form.access_token === PAGE_TOKEN ? 'PAGE' : 'other' }
        if (opts.feedDrop) { state.feedDropped = (state.feedDropped || 0) + 1; req.socket.destroy(); return }
        if (opts.feedError) return json(res, 500, { error: { message: 'Đã xảy ra lỗi với yêu cầu này.', code: 1357005 } })
        return json(res, 200, { id: `${PAGE}_9988776655` })
      }
      json(res, 404, { error: { message: `no route ${req.method} ${url.pathname}`, code: 803 } })
    } catch (error) {
      json(res, 500, { error: { message: String(error && error.message), code: 1 } })
    }
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}`
    opts.base = base
    resolve({ base, state, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()) }) })
  }))
}

// ---------------------------------------------------------------- Chạy block
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'v719-smoke-'))
function makeFile(name, size, seed = 7) {
  const file = path.join(TMP, name)
  const buf = Buffer.alloc(size)
  let x = seed
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; buf[i] = x & 0xff }
  fs.writeFileSync(file, buf)
  return { file, buf }
}
function sparseFile(name, size) {
  const file = path.join(TMP, name)
  fs.closeSync(fs.openSync(file, 'w'))
  fs.truncateSync(file, size)
  return file
}

async function runBlock(code, opts) {
  const server = await graphServer(opts.server || {})
  const PageController = await loadPageController()
  const ops = []
  let url = opts.url ?? 'https://www.facebook.com/'
  const tokens = [...(opts.tokens || [USER_TOKEN])]
  const page = Object.create(PageController.prototype)
  Object.assign(page, {
    getURL() { return url },
    async navigate(target) { ops.push(['navigate', target]); if (opts.navigateError) throw new Error(opts.navigateError); url = target },
    async evaluate() { ops.push(['evaluate']); return tokens.length > 1 ? tokens.shift() : tokens[0] },
    async getCookieHeader() { return 'c_user=1; xs=2' }
  })
  if (opts.noFileInfo) page.fileInfo = undefined
  let clock = Date.UTC(2026, 11, 4, 3, 0, 0)
  const sleeps = []
  const logs = []
  const progress = []
  const helpers = {
    log(line) { logs.push(String(line)) },
    async sleep(ms) { sleeps.push(ms); clock += ms },
    ...(opts.noProgress ? {} : { async campaignProgress(line) { progress.push(String(line)) } })
  }
  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(clock) }
    static now() { return clock }
  }
  const vars = {
    inputDataId: 777, pageUid: PAGE, pageName: 'Shop Hoa Mai', campaignContent: 'Nội dung bài #1', images: [], pagePostMode: 'api',
    graphBaseUrl: server.base, graphVideoBaseUrl: `${server.base}/gv`, ruploadBaseUrl: `${server.base}/rupload`, ...(opts.vars || {})
  }
  const sandbox = vm.createContext({ input: {}, vars, page, helpers, signal: { aborted: false },
    setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, JSON, Math, Date: FakeDate, RegExp, Array, Object, String, Number, Boolean, Map, Set, Symbol, Error, URL, URLSearchParams })
  let output
  let thrown = null
  try {
    output = await vm.runInContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 60_000 })
    output = JSON.parse(JSON.stringify(output))
  } catch (error) {
    thrown = String(error && error.message || error)
  } finally {
    await server.close()
  }
  return { output, thrown, ops, logs, progress, sleeps, state: server.state, requests: server.state.requests, elapsedMs: clock - Date.UTC(2026, 11, 4, 3, 0, 0) }
}

const pathsOf = r => r.requests.map(q => `${q.method} ${q.path}${q.form && q.form.upload_phase ? `:${q.form.upload_phase}` : ''}`)

async function codeChecks() {
  await check('bộ sinh: file migration / bản gỡ khớp; code mới giữ nguyên phần đầu và phần ảnh của bản đang chạy', async () => {
    const { execFileSync } = require('node:child_process')
    execFileSync(process.execPath, [require.resolve('../build-v719-sql.cjs'), '--check'], { stdio: 'pipe' })
    const head = V.OLD_CODE.slice(0, V.OLD_CODE.indexOf("helpers.log('Mở Business/Facebook để lấy phiên đăng nhập')"))
    assert.ok(V.NEW_CODE.startsWith(head.slice(0, head.indexOf('async function callGraph('))))
    // Phần ảnh: chỉ đổi bước tải ảnh tạm (gửi lại + chưa gửi); bước đăng bài (/feed) giữ y bản đang chạy (anh đồng ý 04/12/2026).
    const oldImage = V.OLD_CODE.slice(V.OLD_CODE.indexOf('const mediaFbids = []'))
    const wantImage = oldImage.replace('  const uploadResponse = await callGraph(phase, {', '  const uploadResponse = await callGraphRetry(phase, {')
      .replace('  if (!uploadResponse.ok) {\n    return fail(', "  if (!uploadResponse.ok) {\n    if (isTransientFailure(uploadResponse)) return postRetryLater(uploadResponse, 'photo_upload')\n    return fail(")
    assert.notEqual(wantImage, oldImage)
    assert.ok(V.NEW_CODE.endsWith(wantImage))
    const feedPart = oldImage.slice(oldImage.indexOf("helpers.log('Đang đăng bài lên fanpage '"))
    assert.ok(V.NEW_CODE.endsWith(feedPart))
    assert.ok(!V.migration.includes('\r') && !V.rollback.includes('\r'))
    assert.equal(V.NEW_CODE.includes('__TOKEN_SCRIPT__'), false)
  })

  const img1 = makeFile('a.jpg', 30_000, 1)
  const img2 = makeFile('b.png', 12_345, 2)

  await check('ảnh (trang chưa ở Business): V719 gọi đúng như bản đang chạy, kết quả giống hệt', async () => {
    const vars = { images: [img1.file, img2.file] }
    const now = await runBlock(V.OLD_CODE, { vars })
    const r = await runBlock(V.NEW_CODE, { vars })
    assert.equal(now.thrown, null)
    assert.equal(r.thrown, null)
    assert.deepEqual(r.output, now.output)
    assert.deepEqual(pathsOf(r), pathsOf(now))
    assert.deepEqual(r.ops, now.ops)
    assert.deepEqual(r.sleeps, now.sleeps)
    assert.deepEqual(r.requests.map(q => q.form), now.requests.map(q => q.form))
    assert.equal(r.output.postUrl, `https://www.facebook.com/${PAGE}/posts/9988776655`)
    assert.deepEqual(r.requests.filter(q => q.path.endsWith('/photos')).map(q => q.form.sourceBytes), [30_000, 12_345])
  })

  await check('việc 3: trang đang ở Business (Page trước của cùng nick) thì dùng lại mã, không mở lại trang, không chờ 4 giây', async () => {
    const r = await runBlock(V.NEW_CODE, { url: BUSINESS + '?nav_ref=x', vars: { images: [img1.file] } })
    assert.equal(r.thrown, null)
    assert.equal(r.output.posted, true)
    assert.deepEqual(r.ops, [['evaluate']])
    assert.deepEqual(r.sleeps, [])
    assert.ok(r.logs.includes('Dùng lại mã Business trên trang đang mở'))
    const now = await runBlock(V.OLD_CODE, { url: BUSINESS + '?nav_ref=x', vars: { images: [img1.file] } })
    assert.deepEqual(now.ops, [['navigate', BUSINESS], ['evaluate']])
    assert.deepEqual(now.sleeps, [4000])
  })

  await check('việc 3: mã trên trang đang mở hết hạn (190) thì mở lại trang lấy mã mới, đăng được; trang Business không có mã thì mở lại trang', async () => {
    const r = await runBlock(V.NEW_CODE, { url: BUSINESS, tokens: ['STALE', NEW_USER_TOKEN], vars: { images: [img1.file] } })
    assert.equal(r.thrown, null)
    assert.equal(r.output.posted, true)
    assert.deepEqual(r.ops, [['evaluate'], ['navigate', BUSINESS], ['evaluate']])
    assert.deepEqual(r.sleeps, [4000])
    const pageTokenCalls = r.requests.filter(q => q.query.fields === 'access_token').map(q => q.query.access_token)
    assert.deepEqual(pageTokenCalls, ['STALE', NEW_USER_TOKEN])
    const empty = await runBlock(V.NEW_CODE, { url: BUSINESS, tokens: ['', USER_TOKEN], vars: { images: [img1.file] } })
    assert.equal(empty.output.posted, true)
    assert.deepEqual(empty.ops, [['evaluate'], ['navigate', BUSINESS], ['evaluate']])
    // Mã cũ chưa từng dùng lại (trang không ở Business) mà Facebook trả 190: như bản đang chạy, không thử lại.
    const fresh = await runBlock(V.NEW_CODE, { tokens: ['STALE'], vars: { images: [img1.file] } })
    const freshNow = await runBlock(V.OLD_CODE, { tokens: ['STALE'], vars: { images: [img1.file] } })
    assert.deepEqual(fresh.output, freshNow.output)
    assert.equal(fresh.output.ok, false)
  })

  await check('không lấy được mã Business: báo câu mã xác minh như bản đang chạy', async () => {
    const r = await runBlock(V.NEW_CODE, { tokens: [''], vars: { images: [img1.file] } })
    const now = await runBlock(V.OLD_CODE, { tokens: [''], vars: { images: [img1.file] } })
    assert.match(r.thrown, /Facebook đang yêu cầu nhập mã xác minh/)
    assert.equal(r.thrown, now.thrown)
  })

  await check('việc 1: Facebook trả Page không kèm access_token / lỗi 100-33 → FB58 "Nick này không quản lý Page", chưa gửi; lỗi khác như cũ', async () => {
    for (const mode of ['missing', 'no-permission']) {
      const r = await runBlock(V.NEW_CODE, { server: { pageToken: mode }, vars: { images: [img1.file] } })
      assert.equal(r.thrown, null, mode)
      assert.equal(r.output.ok, false, mode)
      assert.deepEqual(r.output.actionResult, { actionCode: 'fb_post_page', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_not_managed',
        inputDataId: 777, operationState: 'not_committed', message: 'Nick này không quản lý Page "Shop Hoa Mai"',
        data: { source: 'fb_page_post_api', pageUid: PAGE, mediaKind: 'image', stage: 'page_token' } }, mode)
      assert.equal(r.requests.some(q => q.path.endsWith('/photos')), false, mode)
    }
    for (const mode of ['other']) {
      const r = await runBlock(V.NEW_CODE, { server: { pageToken: mode }, vars: { images: [img1.file] } })
      const now = await runBlock(V.OLD_CODE, { server: { pageToken: mode }, vars: { images: [img1.file] } })
      assert.deepEqual(r.output, now.output, mode)
      assert.equal(r.output.actionResult, undefined, mode)
    }
  })

  const video = makeFile('clip.mp4', 2_621_440 + 777, 3)

  await check('việc 2 video: tải theo phần Facebook chỉ định, từng byte đúng, tải xong mới đăng (finish), tiến trình 0–100%, chờ xử lý rồi có link', async () => {
    const r = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576, status: n => (n < 3 ? 'processing' : 'published') },
      vars: { images: [video.file], campaignContent: 'Video mới' } })
    assert.equal(r.thrown, null)
    assert.ok(r.state.videoBytes.equals(video.buf), 'byte video Facebook nhận khác tệp')
    assert.equal(r.state.transferCount, 3)
    assert.deepEqual(pathsOf(r).filter(p => !p.startsWith('GET /' + PAGE)), [
      `POST /gv/${PAGE}/videos:start`, `POST /gv/${PAGE}/videos:transfer`, `POST /gv/${PAGE}/videos:transfer`, `POST /gv/${PAGE}/videos:transfer`,
      `POST /gv/${PAGE}/videos:finish`, 'GET /VIDEO1', 'GET /VIDEO1', 'GET /VIDEO1'])
    assert.equal(r.state.finish.published, 'true')
    assert.equal(r.state.finish.description, 'Video mới')
    assert.deepEqual(r.progress, [
      '⏳ Đang tải video lên Page "Shop Hoa Mai": 0% (0/2,5 MB)',
      '⏳ Đang tải video lên Page "Shop Hoa Mai": 25% (1/2,5 MB)',
      '⏳ Đang tải video lên Page "Shop Hoa Mai": 75% (2/2,5 MB)',
      '⏳ Đang tải video lên Page "Shop Hoa Mai": 100% (2,5/2,5 MB)',
      '⏳ Facebook đang xử lý video ở Page "Shop Hoa Mai"'])
    assert.deepEqual({ ok: r.output.ok, posted: r.output.posted, mediaKind: r.output.mediaKind, postId: r.output.postId, postUrl: r.output.postUrl,
      videoProcessing: r.output.videoProcessing, videoSizeBytes: r.output.videoSizeBytes, processingSeconds: r.output.processingSeconds },
    { ok: true, posted: true, mediaKind: 'video', postId: 'VIDEO1', postUrl: 'https://www.facebook.com/watch/?v=VIDEO1', videoProcessing: false,
      videoSizeBytes: video.buf.length, processingSeconds: 20 })
    assert.equal(JSON.stringify(r.output).includes('EAAG'), false, 'kết quả không được chứa mã')
  })

  await check('video: rớt mạng một lần khi gửi một phần thì gửi lại đúng phần đó; bản app chưa có helpers.campaignProgress vẫn chạy', async () => {
    const r = await runBlock(V.NEW_CODE, { noProgress: true, server: { chunk: 1_048_576, transferDrop: 1 }, vars: { images: [video.file] } })
    assert.equal(r.thrown, null)
    assert.equal(r.output.posted, true)
    assert.ok(r.state.videoBytes.equals(video.buf))
    assert.equal(r.state.transferCount, 4)
    assert.deepEqual(r.sleeps, [4000, 2000])
    assert.ok(r.logs.some(l => l.includes('⏳ Đang tải video lên Page')))
  })

  await check('video: mất mạng hẳn khi tải → NET01 chưa gửi, không gọi finish; Facebook từ chối video (351) → FB59 chưa gửi, không thử lại', async () => {
    const net = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576, transferDrop: 99 }, vars: { images: [video.file] } })
    assert.equal(net.thrown, null)
    assert.deepEqual(net.output.actionResult, { actionCode: 'fb_post_page', statusCode: 'campaign_detail_error', errorCode: 'err_network_offline',
      inputDataId: 777, operationState: 'not_committed',
      message: 'Tải video lên Page "Shop Hoa Mai" bị gián đoạn vì mất mạng. Chưa đăng, Page này chạy lại sau.',
      data: { source: 'fb_page_post_api', pageUid: PAGE, mediaKind: 'video', stage: 'video_transfer' } })
    assert.equal(net.state.finish, null)
    assert.deepEqual(net.sleeps, [4000, 2000, 10000, 30000])
    const bad = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576, transferError: [351, 'There was a problem with your video file'] },
      vars: { images: [video.file] } })
    assert.equal(bad.output.actionResult.errorCode, 'err_fb_page_video_failed')
    assert.equal(bad.output.actionResult.operationState, 'not_committed')
    assert.equal(bad.output.actionResult.statusCode, 'campaign_detail_failed')
    assert.match(bad.output.actionResult.message, /^Facebook không nhận video ở Page "Shop Hoa Mai": There was a problem with your video file/)
    assert.equal(bad.state.transferCount, 1)
    assert.equal(bad.state.finish, null)
    // Lỗi tạm thời của Facebook (6000) gửi lại 3 lần, vẫn lỗi thì data về hàng đợi như mất mạng (kiểm thử lặp 04/12/2026).
    const start = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576, videoStartError: [6000, 'Problem uploading video'] }, vars: { images: [video.file] } })
    assert.deepEqual([start.output.actionResult.errorCode, start.output.actionResult.operationState, start.output.actionResult.data.stage],
      ['err_network_offline', 'not_committed', 'video_start'])
    assert.equal(start.output.actionResult.message, 'Facebook đang lỗi tạm thời khi nhận video ở Page "Shop Hoa Mai". Chưa đăng, Page này chạy lại sau.')
    assert.deepEqual(start.sleeps, [4000, 2000, 10000, 30000])
  })

  await check('video: quá 10 phút Facebook vẫn xử lý → thành công, chưa có link, "Facebook đang xử lý video"; Facebook báo lỗi xử lý → FB59 đã gửi', async () => {
    const slow = await runBlock(V.NEW_CODE, { server: { chunk: 4_000_000, status: () => 'processing' }, vars: { images: [video.file] } })
    assert.equal(slow.thrown, null)
    assert.deepEqual({ ok: slow.output.ok, posted: slow.output.posted, postUrl: slow.output.postUrl, videoProcessing: slow.output.videoProcessing,
      videoId: slow.output.videoId, processingSeconds: slow.output.processingSeconds },
    { ok: true, posted: true, postUrl: '', videoProcessing: true, videoId: 'VIDEO1', processingSeconds: 600 })
    assert.equal(slow.state.statusPolls, 61)
    const broken = await runBlock(V.NEW_CODE, { server: { chunk: 4_000_000, status: n => (n < 2 ? 'processing' : 'error') }, vars: { images: [video.file] } })
    assert.deepEqual(broken.output.actionResult, { actionCode: 'fb_post_page', statusCode: 'campaign_detail_failed', errorCode: 'err_fb_page_video_failed',
      inputDataId: 777, operationState: 'committed', message: 'Facebook không xử lý được video ở Page "Shop Hoa Mai": Video resolution too low',
      data: { source: 'fb_page_post_api', pageUid: PAGE, mediaKind: 'video', stage: 'processing', videoId: 'VIDEO1', videoSizeBytes: video.buf.length,
        processingSeconds: 10 } })
    // Đọc trạng thái lỗi tạm (HTTP 500) không làm hỏng lượt: hỏi lại tới khi xong.
    const flaky = await runBlock(V.NEW_CODE, { server: { chunk: 4_000_000, status: n => (n === 1 ? 'http500' : 'published'), permalink: '' },
      vars: { images: [video.file] } })
    assert.equal(flaky.output.postUrl, 'https://www.facebook.com/VIDEO1')
  })

  await check('video trên 100 MB → CFG22 chưa gửi, không gọi Facebook để tải; giới hạn đọc từ vars.pageVideoMaxBytes', async () => {
    const big = sparseFile('big.mp4', 100 * 1024 * 1024 + 1)
    const r = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576 }, vars: { images: [big] } })
    assert.deepEqual(r.output.actionResult, { actionCode: 'fb_post_page', statusCode: 'campaign_detail_error', errorCode: 'err_media_video_too_large',
      inputDataId: 777, operationState: 'not_committed', message: 'Video "big.mp4" nặng 100 MB. Video đăng fanpage tối đa 100 MB.',
      data: { source: 'fb_page_post_api', pageUid: PAGE, mediaKind: 'video', stage: 'size_check', videoSizeBytes: 100 * 1024 * 1024 + 1 } })
    assert.equal(r.requests.some(q => q.path.startsWith('/gv/')), false)
    const exact = sparseFile('exact.mp4', 100 * 1024 * 1024)
    const ok = await runBlock(V.NEW_CODE, { server: { chunk: 60 * 1024 * 1024 }, vars: { images: [exact] } })
    assert.equal(ok.output.posted, true)
    const small = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576 }, vars: { images: [video.file], pageVideoMaxBytes: 1_000_000 } })
    assert.equal(small.output.actionResult.errorCode, 'err_media_video_too_large')
    assert.equal(small.output.actionResult.message, 'Video "clip.mp4" nặng 2,5 MB. Video đăng fanpage tối đa 100 MB.')
  })

  const reel = makeFile('reel.mov', 1_500_001, 9)

  await check('Reels: start → tải cả tệp lên rupload (OAuth, offset, file_size) → finish PUBLISHED kèm nội dung → link Reels', async () => {
    const r = await runBlock(V.NEW_CODE, { server: { status: () => 'published', permalink: '' },
      vars: { images: [reel.file], pagePostAsReels: true, campaignContent: 'Reels mới' } })
    assert.equal(r.thrown, null)
    assert.ok(r.state.reelsBytes.equals(reel.buf))
    const up = r.requests.find(q => q.path.startsWith('/rupload/'))
    assert.deepEqual(up.form, { offset: 0, total: reel.buf.length, auth: `OAuth ${PAGE_TOKEN}` })
    assert.equal(up.headers['content-type'], 'video/quicktime')
    assert.deepEqual({ phase: r.state.finish.upload_phase, id: r.state.finish.video_id, state: r.state.finish.video_state, d: r.state.finish.description },
      { phase: 'finish', id: 'REEL1', state: 'PUBLISHED', d: 'Reels mới' })
    assert.deepEqual({ mediaKind: r.output.mediaKind, postId: r.output.postId, postUrl: r.output.postUrl, posted: r.output.posted },
      { mediaKind: 'reels', postId: 'REEL1', postUrl: 'https://www.facebook.com/reel/REEL1', posted: true })
    assert.equal(r.progress[r.progress.length - 1], '⏳ Facebook đang xử lý video ở Page "Shop Hoa Mai"')
  })

  await check('Reels: rớt mạng giữa lúc tải → hỏi Facebook đã nhận tới đâu rồi gửi tiếp phần còn lại, tệp nhận đủ', async () => {
    const r = await runBlock(V.NEW_CODE, { server: { reelsDropAfter: 600_000, reelsDropTimes: 1 }, vars: { images: [reel.file], pagePostAsReels: true } })
    assert.equal(r.thrown, null)
    assert.equal(r.output.posted, true)
    assert.ok(r.state.reelsBytes.equals(reel.buf))
    const ups = r.requests.filter(q => q.path.startsWith('/rupload/')).map(q => q.form.offset)
    assert.equal(ups.length, 2)
    assert.equal(ups[0], 0)
    assert.ok(ups[1] >= 600_000 && ups[1] < reel.buf.length, `offset lần 2 ${ups[1]}`)
  })

  await check('Reels: Facebook từ chối quy cách (1363128) → FB60; đủ 30 Reels / 24 giờ → FB61; cả hai chưa gửi', async () => {
    const spec = await runBlock(V.NEW_CODE, { server: { reelsFinishError: [1363128, 'Video duration is not supported'] },
      vars: { images: [reel.file], pagePostAsReels: true } })
    assert.equal(spec.output.actionResult.errorCode, 'err_fb_page_reels_invalid')
    assert.equal(spec.output.actionResult.operationState, 'not_committed')
    assert.equal(spec.output.actionResult.message, 'Reels chưa đúng quy cách: video phải dài 3–90 giây')
    const limit = await runBlock(V.NEW_CODE, { server: { reelsStartError: [4, 'Application request limit reached'] },
      vars: { images: [reel.file], pagePostAsReels: true } })
    assert.equal(limit.output.actionResult.errorCode, 'err_fb_page_reels_daily_limit')
    assert.equal(limit.output.actionResult.message, 'Page "Shop Hoa Mai" đã đăng đủ 30 Reels trong 24 giờ, sẽ đăng lại sau')
    assert.equal(limit.requests.some(q => q.path.startsWith('/rupload/')), false)
    // Video thường không bao giờ ra mã Reels.
    const plain = await runBlock(V.NEW_CODE, { server: { chunk: 1_048_576, videoStartError: [4, 'Application request limit reached'] },
      vars: { images: [video.file] } })
    assert.equal(plain.output.actionResult.errorCode, 'err_fb_page_video_failed')
  })

  await check('ảnh: mất mạng / Facebook lỗi tạm thời trước bước đăng bài → gửi lại, vẫn lỗi thì NET01 chưa gửi; lỗi ở bước đăng bài như cũ', async () => {
    const want = (message, stage, extra) => ({ actionCode: 'fb_post_page', statusCode: 'campaign_detail_error', errorCode: 'err_network_offline',
      inputDataId: 777, operationState: 'not_committed', message, data: { source: 'fb_page_post_api', pageUid: PAGE, mediaKind: 'image', stage, ...(extra || {}) } })
    // Lấy mã Page mất mạng mãi: 4 lần gọi (nghỉ 2, 10, 30 giây), rồi về hàng đợi; bản đang chạy đóng "thất bại".
    const net = await runBlock(V.NEW_CODE, { server: { pageToken: 'network' }, vars: { images: [img1.file] } })
    assert.equal(net.thrown, null)
    assert.deepEqual(net.output.actionResult, want('Đăng bài lên Page "Shop Hoa Mai" bị gián đoạn vì mất mạng. Chưa đăng, Page này chạy lại sau.', 'page_token'))
    assert.equal(net.requests.filter(q => q.query.fields === 'access_token').length, 4)
    assert.deepEqual(net.sleeps, [4000, 2000, 10000, 30000])
    assert.equal(net.requests.some(q => q.path.endsWith('/photos') || q.path.endsWith('/feed')), false)
    const netNow = await runBlock(V.OLD_CODE, { server: { pageToken: 'network' }, vars: { images: [img1.file] } })
    assert.equal(netNow.output.ok, false)
    assert.equal(netNow.output.actionResult, undefined)
    // Facebook lỗi tạm thời (mã 2) khi lấy mã Page, bài chỉ có chữ.
    const busy = await runBlock(V.NEW_CODE, { server: { pageToken: 'http500' }, vars: { images: [] } })
    assert.deepEqual(busy.output.actionResult, { ...want('Facebook đang lỗi tạm thời khi nhận bài ở Page "Shop Hoa Mai". Chưa đăng, Page này chạy lại sau.',
      'page_token', { graphCode: 2, httpStatus: 500 }) })
    // Tải ảnh tạm rớt một lần: gửi lại, đăng được; bản đang chạy đóng "thất bại" ngay.
    const once = await runBlock(V.NEW_CODE, { server: { photoFail: { times: 1, mode: 'drop' } }, vars: { images: [img1.file, img2.file] } })
    assert.equal(once.output.posted, true)
    assert.deepEqual(once.requests.filter(q => q.path.endsWith('/photos') && q.form).map(q => q.form.sourceBytes), [30_000, 12_345])
    assert.equal(once.requests.filter(q => q.path.endsWith('/feed')).length, 1)
    const onceNow = await runBlock(V.OLD_CODE, { server: { photoFail: { times: 1, mode: 'drop' } }, vars: { images: [img1.file, img2.file] } })
    assert.equal(onceNow.output.ok, false)
    // Tải ảnh tạm Facebook lỗi mãi (mã 1): NET01, không gọi bước đăng bài.
    const photo = await runBlock(V.NEW_CODE, { server: { photoFail: { times: 99, mode: 'http500' } }, vars: { images: [img1.file] } })
    assert.deepEqual(photo.output.actionResult, want('Facebook đang lỗi tạm thời khi nhận bài ở Page "Shop Hoa Mai". Chưa đăng, Page này chạy lại sau.',
      'photo_upload', { graphCode: 1, httpStatus: 500 }))
    assert.equal(photo.state.photoCalls, 4)
    assert.equal(photo.requests.some(q => q.path.endsWith('/feed')), false)
    // Bước đăng bài: mạng rớt / Facebook lỗi → như bản đang chạy (đóng "thất bại", không gửi lại: Facebook có thể đã đăng).
    for (const server of [{ feedDrop: true }, { feedError: true }]) {
      const r = await runBlock(V.NEW_CODE, { server, vars: { images: [img1.file] } })
      const now = await runBlock(V.OLD_CODE, { server, vars: { images: [img1.file] } })
      assert.deepEqual(r.output, now.output, JSON.stringify(server))
      assert.equal(r.output.actionResult, undefined)
      assert.equal(r.requests.filter(q => q.path.endsWith('/feed')).length, 1)
    }
    // Mở trang Business lỗi mạng → NET01 chưa gửi, không gọi Facebook; lỗi khác của trang ngầm ném như cũ.
    const nav = await runBlock(V.NEW_CODE, { navigateError: "ERR_FAILED (-2) loading 'https://business.facebook.com/content_management'", vars: { images: [img1.file] } })
    assert.deepEqual(nav.output.actionResult, { ...want('Không mở được trang Facebook Business vì mất mạng. Chưa đăng lên Page "Shop Hoa Mai", Page này chạy lại sau.',
      'business', { navigateError: "ERR_FAILED (-2) loading 'https://business.facebook.com/content_management'" }) })
    assert.equal(nav.requests.length, 0)
    const lost = await runBlock(V.NEW_CODE, { navigateError: 'Browser page is not connected', vars: { images: [img1.file] } })
    const lostNow = await runBlock(V.OLD_CODE, { navigateError: 'Browser page is not connected', vars: { images: [img1.file] } })
    assert.equal(lost.thrown, 'Browser page is not connected')
    assert.equal(lost.thrown, lostNow.thrown)
  })

  await check('bài sai: ảnh + video, 2 video, Reels không có video → ném lỗi trước khi gọi Facebook; tệp mất → CFG20; app cũ chưa có fileInfo → ném lỗi', async () => {
    const mixed = await runBlock(V.NEW_CODE, { vars: { images: [img1.file, video.file] } })
    assert.match(mixed.thrown, /chỉ có nhiều ảnh hoặc đúng 1 video/)
    assert.equal(mixed.requests.length, 0)
    const two = await runBlock(V.NEW_CODE, { vars: { images: [video.file, reel.file] } })
    assert.match(two.thrown, /chỉ có nhiều ảnh hoặc đúng 1 video/)
    const reelsImg = await runBlock(V.NEW_CODE, { vars: { images: [img1.file], pagePostAsReels: true } })
    assert.match(reelsImg.thrown, /Đăng Reels lên fanpage cần đúng 1 video/)
    // Tệp video không còn trên máy: CFG20 chưa gửi, không gọi Facebook lần nào (kiểm thử lặp 04/12/2026).
    const missing = await runBlock(V.NEW_CODE, { vars: { images: [path.join(TMP, 'khong-co.mp4')] } })
    assert.equal(missing.thrown, null)
    assert.deepEqual([missing.output.actionResult.errorCode, missing.output.actionResult.statusCode, missing.output.actionResult.operationState],
      ['err_media_local_file_missing', 'campaign_detail_error', 'not_committed'])
    assert.equal(missing.output.actionResult.message, 'Video "khong-co.mp4" không còn trên máy')
    assert.equal(missing.requests.length, 0)
    const old = await runBlock(V.NEW_CODE, { noFileInfo: true, vars: { images: [video.file] } })
    assert.match(old.thrown, /Bản app chưa hỗ trợ đăng video lên fanpage/)
  })
}

// ---------------------------------------------------------------- 2. SQL
async function sqlChecks() {
  const { startCluster } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
  const { buildFacebookFixture, applyFacebookMigrations, FACEBOOK_POLICY_MIGRATIONS, applyV563, applyV575, applyV591, applyV597, readMigration } = require('./fixture.cjs')
  const MIGRATION = readMigration(`${V.NAME}.sql`)
  const ROLLBACK = readMigration(`${V.ROLLBACK_NAME}.sql`)
  const cluster = startCluster({ port: Number(process.env.ENGINE_FB_V719_PORT || 55719), label: 'aka-fb-v719-', timeoutMs: 600_000 })
  const db = await cluster.connect()
  const rejects = async (sql, pattern) => {
    try { await db.query(sql) } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined)
      assert.match(String(error.message), pattern)
      return
    }
    assert.fail('câu lệnh phải bị từ chối')
  }
  const dump = async () => {
    const q = async sql => (await db.query(sql)).rows.map(r => r.row)
    return {
      blocks: await q(`SELECT jsonb_build_object('id', id, 'md5', md5(code)) AS row FROM public.auto_blocks ORDER BY id`),
      steps: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_engine_block_steps t ORDER BY id`),
      auto_error: await q(`SELECT to_jsonb(t) - 'updated_at' AS row FROM public.auto_error t ORDER BY id`),
      auto_outcome_policies: await q(`SELECT to_jsonb(t) - 'updated_at' - 'updated_by' - 'revision' AS row FROM public.auto_outcome_policies t ORDER BY id`),
      settings: await q(`SELECT jsonb_build_object('key', key, 'value', value::jsonb) AS row FROM public.auto_system_settings WHERE key = 'engine.error_watch'`)
    }
  }
  const resolve = async (code, phase) => (await db.query(`SELECT public.aka_agent_engine_resolve_policy($1, NULL, $2, $3, 'desktop', $4)
    - 'policy_ids' - 'revisions' AS p`, [code, V.ACTION, V.CAMPAIGN_ACTION, phase])).rows[0].p
  const classify = async sig => (await db.query(`SELECT c.error_code FROM public.aka_agent_engine_classify_signal('facebook', $1, 'before_send', $2::jsonb) c`,
    [V.ACTION, JSON.stringify(sig)])).rows[0]?.error_code ?? null
  try {
    await buildFacebookFixture(db)
    await applyFacebookMigrations(db)
    for (const name of FACEBOOK_POLICY_MIGRATIONS) await db.query(readMigration(name))
    await applyV563(db)
    await applyV575(db)
    await applyV591(db)
    await applyV597(db)
    const live = V.LIVE
    // DB thử chưa có block đăng fanpage: thêm đúng bản production đọc 04/12 (bộ cũ 2669, bản "[engine]" 2878, sổ chép, dòng danh mục bước 18).
    await db.query(`INSERT INTO public.auto_blocks (id, name, code, category) VALUES ($1, $2, $3, 'facebook'), ($4, $5, $6, 'facebook')`,
      [V.BLOCK.sourceId, live.sourceBlock.name, live.sourceBlock.code ?? live.block.code, V.BLOCK.id, V.BLOCK.name, live.block.code])
    await db.query(`INSERT INTO public.auto_engine_block_copies (engine_block_id, source_block_id, source_md5_at_copy, engine_md5_at_copy) VALUES ($1, $2, $3, $3)`,
      [V.BLOCK.id, V.BLOCK.sourceId, V.BLOCK.oldMd5])
    const s = live.step
    await db.query(`INSERT INTO public.auto_engine_block_steps (id, block_id, step_kind, action_code, commit_level, send_ops, result_mode, reviewed_code_md5, note)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [s.id, s.block_id, s.step_kind, s.action_code, s.commit_level, JSON.stringify(s.send_ops), s.result_mode, s.reviewed_code_md5, s.note])
    // DB thử chưa có thiết lập bộ kiểm lỗi (V574): thêm để kiểm knownCodes.
    await db.query(`INSERT INTO public.auto_system_settings (key, value) VALUES ('engine.error_watch', '{"enabled":true,"knownCodes":["err_fb_group_post_blocked"]}')
      ON CONFLICT (key) DO NOTHING`)

    await check('DB thử khớp production đọc 04/12: block 2878 / 2669, bước 18, CFG20 + NET01, trạng thái 21', async () => {
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].m, V.BLOCK.oldMd5)
      assert.equal((await db.query(`SELECT md5(code) AS m FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.sourceId])).rows[0].m, V.BLOCK.sourceMd5)
      const step = (await db.query(`SELECT reviewed_code_md5, commit_level, action_code FROM public.auto_engine_block_steps WHERE id = $1`, [V.STEP.id])).rows[0]
      assert.deepEqual(step, { reviewed_code_md5: V.BLOCK.oldMd5, commit_level: 1, action_code: V.ACTION })
      const codes = (await db.query(`SELECT error_code, public_code FROM public.auto_error WHERE error_code IN ('err_media_local_file_missing', 'err_network_offline')
        ORDER BY error_code`)).rows
      assert.deepEqual(codes, [{ error_code: 'err_media_local_file_missing', public_code: 'CFG20' }, { error_code: 'err_network_offline', public_code: 'NET01' }])
      assert.equal((await db.query(`SELECT code FROM public.auto_status WHERE id = 21`)).rows[0].code, 'campaign_detail_failed')
    })

    const before = await dump()
    const signalsBefore = {}
    for (const c of V.CODES) signalsBefore[c.code] = await classify({ kind: 'block', code: c.code, errorCode: c.code, message: c.title })
    await check('bản gỡ từ chối khi V719 chưa apply', async () => { await rejects(ROLLBACK, /Gỡ V719: block 2878 khác bản V719/) })

    await db.query(MIGRATION)
    const after = await dump()
    await check('apply: chỉ đổi block 2878 và bước 18, thêm 5 mã và 5 chính sách, thêm mã vào knownCodes; bộ cũ 2669 và mọi dòng khác giữ nguyên', async () => {
      assert.deepEqual(after.blocks.filter(b => b.id !== V.BLOCK.id), before.blocks.filter(b => b.id !== V.BLOCK.id))
      assert.equal((await db.query(`SELECT code FROM public.auto_blocks WHERE id = $1`, [V.BLOCK.id])).rows[0].code, V.NEW_CODE)
      assert.equal(after.steps.find(x => x.id === V.STEP.id).reviewed_code_md5, V.NEW_MD5)
      assert.deepEqual(after.steps.filter(x => x.id !== V.STEP.id), before.steps.filter(x => x.id !== V.STEP.id))
      assert.deepEqual(after.auto_error.slice(0, before.auto_error.length), before.auto_error)
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.public_code, e.error_class, e.customer_title,
        e.customer_help, e.counts_toward_limit, e.counts_toward_bad_target, e.is_active]),
      V.CODES.map(c => [c.code, c.pub, c.cls, c.title, c.help, false, false, true]))
      // Cột của bộ chạy cũ (tài khoản "Chạy ngẫu nhiên" chạy block mới qua bản "[engine]" của workflow): FB58–FB61 "thất bại" không tính lượt,
      // CFG22 tạm dừng chiến dịch; không đặt input_effect / detail_status (cách khai chưa dùng trên production).
      assert.deepEqual(after.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.detail_mode, e.update_status_campaign, e.noti_campaign,
        e.input_effect ?? null, e.detail_status ?? null, e.detail_status_id ?? null]),
      V.CODES.map(c => [c.code, V.legacyOf(c).detailMode, V.legacyOf(c).statusCampaign, V.legacyOf(c).notiCampaign, null, null, null]))
      assert.deepEqual(after.auto_outcome_policies.slice(0, before.auto_outcome_policies.length), before.auto_outcome_policies)
      assert.deepEqual(after.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.action_code, p.source, p.is_active]),
        V.CODES.map(c => [c.code, V.ACTION, V.SOURCE, true]))
      assert.deepEqual(after.settings[0].value.knownCodes, ['err_fb_group_post_blocked', ...V.CODES.map(c => c.code)])
    })

    await check('chính sách (mọi pha): FB58/59/60 thất bại, không tính lượt, không cộng chuỗi, chạy tiếp; FB61 hẹn 24 giờ; CFG22 như CFG20', async () => {
      for (const c of V.CODES) {
        for (const phase of ['before_send', 'in_flight', 'after_send']) {
          const p = await resolve(c.code, phase)
          const expect = V.EXPECT(c)
          for (const [k, v] of Object.entries(expect)) assert.equal(p[k] == null ? null : String(p[k]), v, `${c.pub} ${phase} ${k}`)
        }
      }
      const cfg22 = await resolve('err_media_video_too_large', 'before_send')
      const cfg20 = await resolve('err_media_local_file_missing', 'before_send')
      for (const k of ['target_effect', 'quota_effect', 'target_streak_effect', 'campaign_effect', 'run_effect', 'detail_mode', 'remaining_steps']) {
        assert.equal(cfg22[k], cfg20[k], `CFG22 ${k}`)
      }
      // Block trả CFG20 khi tệp video không còn trên máy: chính sách chung có sẵn (V575), data về hàng đợi, tạm dừng chiến dịch.
      assert.equal(await classify({ kind: 'block', code: 'err_media_local_file_missing', errorCode: 'err_media_local_file_missing', message: 'x' }),
        'err_media_local_file_missing')
      assert.equal(cfg20.target_effect, 'requeue')
      const fb61 = await resolve('err_fb_page_reels_daily_limit', 'before_send')
      assert.deepEqual([fb61.target_effect, String(fb61.requeue_after_minutes), fb61.campaign_effect], ['requeue_after', '1440', 'none'])
    })

    await check('tín hiệu block mang mã mới ra đúng mã (trước V719 thì không)', async () => {
      for (const c of V.CODES) {
        assert.notEqual(signalsBefore[c.code], c.code, c.pub)
        assert.equal(await classify({ kind: 'block', code: c.code, errorCode: c.code, message: c.title }), c.code, c.pub)
      }
    })

    await check('apply lần hai bị từ chối; sổ migration có V719 cũng bị từ chối', async () => {
      await rejects(MIGRATION, /V719: block 2878 khác bản đã đọc/)
      await db.query(`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204999997', '${V.NAME}')`)
      await rejects(MIGRATION, /V719: sổ migration đã có/)
      await db.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261204999997'`)
    })

    await db.query(ROLLBACK)
    const restored = await dump()
    await check('bản gỡ: block và bước về bản trước; 5 mã và chính sách nguồn v719 tắt, không xoá; knownCodes về như cũ; apply lại bị chặn vì mã đã có', async () => {
      for (const key of ['blocks', 'steps', 'settings']) assert.deepEqual(restored[key], before[key], key)
      assert.deepEqual(restored.auto_error.slice(before.auto_error.length).map(e => [e.error_code, e.is_active]), V.CODES.map(c => [c.code, false]))
      assert.deepEqual(restored.auto_outcome_policies.slice(before.auto_outcome_policies.length).map(p => [p.error_code, p.is_active]),
        V.CODES.map(c => [c.code, false]))
      await rejects(MIGRATION, /V719: đã có một trong các mã mới/)
    })
  } finally {
    await db.end().catch(() => undefined)
    cluster.stop()
  }
}

async function main() {
  try {
    if (!ONLY || ONLY === 'code') await codeChecks()
    if (!ONLY || ONLY === 'sql') await sqlChecks()
  } finally {
    fs.rmSync(TMP, { recursive: true, force: true })
  }
  console.log(`\n${passed} nhóm kiểm tra đạt${failed ? `, ${failed} hỏng` : ''}`)
  if (failed) process.exitCode = 1
}
main().catch(error => { console.error(error); process.exitCode = 1 })

#!/usr/bin/env node
// Kiểm thử lặp block "[engine] fb_page_post_api" bản V719 (docs/FANPAGE_PLAN.md bản 3, mục 0; bỏ video / Reels 07/12/2026): chạy nguyên code block
// trong sandbox như BlockExecutor, page.apiCall là code thật của PageController, gọi một Facebook giả trên máy có lỗi cố ý theo hạt giống
// (rớt mạng trước / sau khi Facebook nhận, 5xx, mã lỗi thật đọc từ lịch sử production, câu trả lời sai lệch).
// Bất biến: chưa đăng mà báo "chưa gửi" thì Facebook thật sự chưa đăng (không gửi trùng khi chạy lại); chỉ đăng một lần; không lộ mã; chỉ ra mã
// lỗi đã biết; nick không quản lý Page ra FB58; tệp video lẫn trong danh sách ảnh và ảnh không còn trên máy đi y bản đang chạy; ảnh đi y bản
// đang chạy khi không có lỗi tạm thời trước bước đăng bài.
//   node scripts/fanpage-fuzz/block-fuzz.cjs --seed N [--cases 160] [--real <thư mục mẫu thật>]
'use strict'
const vm = require('node:vm')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { ROOT, rng, argValue } = require('./common.cjs')

const SEED = Number(argValue('--seed', '1'))
const CASES = Number(argValue('--cases', '160'))
const REAL = argValue('--real', '')
const V = require('../build-v719-sql.cjs')
const { createLegacyContract } = require('./legacy-contract.cjs')
// Bộ chạy cũ (tài khoản bật "Chạy ngẫu nhiên" chạy block này qua bản "[engine]" của workflow): mọi kết quả lỗi của block phải đúng hợp đồng
// của bộ chạy cũ (sai là chiến dịch bị tạm dừng) và ra đúng cách xử lý đã chốt.
const LEGACY = createLegacyContract()

const USER_TOKEN = 'EAAGuserTOKENabc123'
const NEW_USER_TOKEN = 'EAAGuserTOKENfresh456'
const PAGE_TOKEN = 'EAAGpageTOKENxyz789'
const BUSINESS = 'https://business.facebook.com/content_management'
const ERROR_CODES = new Set(['err_fb_page_not_managed', 'err_network_offline'])
// Câu block được phép ném (bộ lập lịch xếp mã theo câu); câu lạ là lỗi code.
const ALLOWED_THROWS = [/^Facebook đang yêu cầu nhập mã xác minh/, /^Thiếu Page ID/, /^Không có nội dung hoặc ảnh để đăng fanpage$/,
  /^Browser page is not connected$/]

// ---------------------------------------------------------------- PageController thật
let PageControllerClass = null
async function loadPageController() {
  if (PageControllerClass) return PageControllerClass
  const esbuild = require(path.join(ROOT, 'node_modules/esbuild'))
  const out = await esbuild.build({ entryPoints: [path.join(ROOT, 'src/main/v2/runtime/pageController.ts')], bundle: true, platform: 'node', format: 'cjs',
    write: false, target: 'node20', logLevel: 'silent', plugins: [{ name: 'electron-stub', setup(build) {
      build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }))
    } }] })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  PageControllerClass = mod.exports.PageController
  return PageControllerClass
}

// ---------------------------------------------------------------- Lỗi Facebook thật (đọc từ lịch sử production, chỉ đọc)
function realGraphErrors(dir) {
  const fallback = [
    { status: 403, code: 200, message: '(#200) Unpublished posts must be posted to a page as the page itself.' },
    { status: 500, code: 1, message: "Please reduce the amount of data you're asking for, then retry your request" },
    { status: 500, code: 1357005, message: 'Đã xảy ra lỗi với yêu cầu này. Chúng tôi đang cố gắng sửa lỗi sớm nhất có thể.' },
    { status: 400, code: 368, sub: 1404078, message: 'Bạn tạm thời bị chặn thực hiện thao tác này.' },
    { status: 400, code: 100, message: '(#100) Tried accessing nonexisting field (access_token)' }
  ]
  if (!dir) return fallback
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'errors-contents.json'), 'utf8'))
    const rows = data.errors.filter(e => e.code).map(e => ({ status: Number(e.st) || 400, code: Number(e.code), sub: e.sub ? Number(e.sub) : undefined,
      message: String(e.msg || '') }))
    return rows.length ? rows : fallback
  } catch { return fallback }
}
function realContents(dir) {
  if (!dir) return []
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'errors-contents.json'), 'utf8')).contents.filter(Boolean) } catch { return [] }
}
function realPageNames(dir) {
  if (!dir) return []
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8')).map(p => ({ uid: String(p.uid), name: String(p.name || '') })) } catch { return [] }
}

// ---------------------------------------------------------------- Facebook giả theo hạt giống
function fakeFacebook(fr, plan) {
  const st = { requests: [], published: false, publishCount: 0, photos: 0, feed: 0, lastPageToken: null, photoVideo: 0 }
  const json = (res, status, body, ct = 'application/json; charset=UTF-8') => { res.writeHead(status, { 'content-type': ct }); res.end(JSON.stringify(body)) }
  const gerr = (res, e) => json(res, e.status || 400, { error: { message: e.message, type: 'OAuthException', code: e.code, ...(e.sub ? { error_subcode: e.sub } : {}), fbtrace_id: 'T' } })
  const drop = res => { res.socket.destroy() }
  const readBody = req => new Promise((resolve, reject) => { const c = []; req.on('data', x => c.push(x)); req.on('end', () => resolve(Buffer.concat(c))); req.on('error', reject) })
  // Mức lỗi theo ca (0 = Facebook không lỗi, 0,25 = ít lỗi, 1 = nhiều lỗi): đủ ca đăng thành công lẫn ca hỏng.
  const roll = (weights) => {
    const scaled = weights.map(([k, w]) => [k, k === 'ok' ? w : w * plan.faultScale])
    let x = fr.next() * scaled.reduce((a, [, w]) => a + w, 0)
    for (const [k, w] of scaled) { if ((x -= w) < 0) return k }
    return 'ok'
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const entry = { method: req.method, path: url.pathname, fields: url.searchParams.get('fields') }
    st.requests.push(entry)
    try {
      const parts = url.pathname.split('/').filter(Boolean)
      // ---- mã Page
      if (req.method === 'GET' && parts.length === 1 && parts[0] === plan.pageUid && url.searchParams.get('fields') === 'access_token') {
        const token = url.searchParams.get('access_token')
        entry.phase = 'page_token'
        const mode = plan.pageTokenMode
        st.lastPageToken = null
        if (mode === 'network') return drop(res)
        if (token === 'STALE') return gerr(res, { status: 400, code: 190, message: 'Error validating access token: Session has expired' })
        if (token !== USER_TOKEN && token !== NEW_USER_TOKEN) return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' })
        st.lastPageToken = mode
        if (mode === 'missing') return json(res, 200, { id: plan.pageUid })
        if (mode === 'no-permission') return gerr(res, { status: 400, code: 100, sub: 33, message: `Unsupported get request. Object with ID '${plan.pageUid}' does not exist, cannot be loaded due to missing permissions` })
        if (mode === 'nonexisting-field') return gerr(res, { status: 400, code: 100, message: '(#100) Tried accessing nonexisting field (access_token)' })
        if (mode === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1 } })
        if (mode === 'html') { res.writeHead(503, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><html><title>Facebook | Error</title></html>') }
        return json(res, 200, { access_token: PAGE_TOKEN, id: plan.pageUid })
      }
      // ---- ảnh / bài
      if (req.method === 'POST' && parts.length === 2 && parts[0] === plan.pageUid && parts[1] === 'photos') {
        const body = (await readBody(req)).toString('latin1')
        entry.phase = 'photo'
        // Facebook từ chối tệp video gửi vào /photos (như lúc đăng ảnh bằng bản đang chạy).
        if (/filename="[^"]*\.(mp4|mov|m4v|webm|mkv|avi)"/i.test(body)) {
          st.photoVideo++
          return gerr(res, { status: 400, code: 324, message: '(#324) Requires upload file' })
        }
        const f = roll([['ok', 88], ['drop', 3], ['real', 6], ['html', 3]])
        if (f === 'drop') return drop(res)
        if (f === 'real') return gerr(res, fr.pick(plan.realErrors))
        if (f === 'html') { res.writeHead(503, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html>\n<html lang="en" id="facebook"><head><title>Facebook | Error</title>') }
        st.photos++
        return json(res, 200, { id: 'PHOTO' + st.photos })
      }
      if (req.method === 'POST' && parts.length === 2 && parts[0] === plan.pageUid && parts[1] === 'feed') {
        await readBody(req)
        entry.phase = 'feed'
        const f = roll([['ok', 88], ['drop_after', 3], ['real', 9]])
        if (f === 'real') return gerr(res, fr.pick(plan.realErrors))
        st.feed++
        st.published = true
        st.publishCount++
        if (f === 'drop_after') return drop(res)
        return json(res, 200, { id: `${plan.pageUid}_99887766` })
      }
      json(res, 404, { error: { message: `no route ${req.method} ${url.pathname}`, code: 803 } })
    } catch (error) {
      json(res, 500, { error: { message: String(error && error.message), code: 1 } })
    }
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    plan.base = `http://127.0.0.1:${server.address().port}`
    resolve({ state: st, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()) }) })
  }))
}

// ---------------------------------------------------------------- Chạy block
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fanpage-block-fuzz-'))
function makeFile(name, size, seed) {
  const file = path.join(TMP, name)
  const buf = Buffer.alloc(size)
  let x = seed || 7
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; buf[i] = x & 0xff }
  fs.writeFileSync(file, buf)
  return { file, buf }
}
async function runBlock(code, plan, serverSeed) {
  const fr = rng(serverSeed)
  const server = await fakeFacebook(fr, plan)
  const PageController = await loadPageController()
  const ops = []
  let url = plan.startUrl
  const tokens = [...plan.tokens]
  const page = Object.create(PageController.prototype)
  Object.assign(page, {
    getURL() { return url },
    async navigate(target) { ops.push(['navigate', target]); if (plan.navigateError) throw new Error(plan.navigateError); url = target },
    async evaluate() { ops.push(['evaluate']); return tokens.length > 1 ? tokens.shift() : tokens[0] },
    async getCookieHeader() { return 'c_user=1; xs=2' }
  })
  const T0 = Date.UTC(2026, 11, 4, 3, 0, 0)
  let clock = T0
  const sleeps = [], logs = []
  const helpers = {
    log(line) { logs.push(String(line)) },
    async sleep(ms) { sleeps.push(ms); clock += Math.max(0, Number(ms) || 0) }
  }
  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(clock) }
    static now() { return clock }
  }
  // pagePostAsReels: khoá cũ của bản có video, chiến dịch đã lưu có thể còn; block bỏ qua.
  const vars = { inputDataId: 4242, pageUid: plan.pageUid, pageName: plan.pageName, campaignContent: plan.message, images: plan.images, pagePostMode: 'api',
    pagePostAsReels: plan.asReels, graphBaseUrl: plan.base }
  const sandbox = vm.createContext({ input: {}, vars, page, helpers, signal: { aborted: false }, setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, JSON, Math, Date: FakeDate, RegExp, Array, Object, String, Number, Boolean, Map, Set, Symbol, Error, URL, URLSearchParams })
  let output = null, thrown = null
  const started = Date.now()
  try {
    output = await Promise.race([
      vm.runInContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 60_000 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('__HANG__')), 90_000))
    ])
    output = JSON.parse(JSON.stringify(output ?? null))
  } catch (error) {
    thrown = String(error && error.message || error)
  } finally {
    await server.close()
  }
  return { output, thrown, ops, logs, sleeps, state: server.state, elapsedMs: clock - T0, wallMs: Date.now() - started }
}

// ---------------------------------------------------------------- Sinh kế hoạch
function makePlan(r, real) {
  const named = real.pages.length && r.bool(0.6) ? r.pick(real.pages) : null
  // video-in-images: chiến dịch cũ còn tệp video trong danh sách ảnh (form đăng fanpage API chỉ cho chọn ảnh); image-missing: ảnh không còn trên máy.
  const kind = r.pick(['image', 'image', 'image', 'text', 'video-in-images', 'image-missing'])
  const plan = {
    kind, pageUid: named ? named.uid : r.pick(['123456789012345', '100099999999999', 'shophoamai.vn']),
    pageName: named ? named.name : r.pick(['Shop Hoa Mai', '', 'Tiệm "Bánh" 🍰 & Cà phê', 'A'.repeat(80)]),
    message: r.bool(0.15) ? '' : real.contents.length && r.bool(0.6) ? r.pick(real.contents) : r.pick(['Bài mới', 'Dòng 1\nDòng 2 #{TODAY}', '🔥 Giảm 50% | hôm nay']),
    startUrl: r.bool(0.4) ? BUSINESS + r.pick(['', '?nav_ref=x', '/']) : 'https://www.facebook.com/',
    tokens: r.pick([[USER_TOKEN], [USER_TOKEN], ['STALE', NEW_USER_TOKEN], ['', USER_TOKEN], ['STALE', ''], ['']]),
    pageTokenMode: r.pick(['ok', 'ok', 'ok', 'ok', 'ok', 'missing', 'no-permission', 'nonexisting-field', 'network', '5xx', 'html']),
    // Mở trang Business lỗi (production 29/10, 15/11/2026: "ERR_FAILED (-2) loading …"); trang ngầm mất thì ném như cũ.
    navigateError: r.bool(0.08) ? r.pick(["ERR_FAILED (-2) loading 'https://business.facebook.com/content_management'",
      "ERR_INTERNET_DISCONNECTED (-106) loading 'https://business.facebook.com/content_management'", 'Browser page is not connected']) : null,
    asReels: r.bool(0.15), images: [], realErrors: real.errors,
    faultScale: r.pick([0, 0.1, 0.25, 0.25, 1, 1])
  }
  const img = i => makeFile(`a${i}-${r.int(1, 1e6)}.${r.pick(['jpg', 'png', 'JPEG', 'webp'])}`, r.int(100, 40_000), i + 1).file
  if (kind === 'image') plan.images = Array.from({ length: r.int(1, 4) }, (_, i) => img(i))
  if (kind === 'video-in-images') {
    const video = makeFile(`clip ${r.pick(['', '🎬', 'Ảnh'])}-${r.int(1, 1e6)}.${r.pick(['mp4', 'MP4', 'mov', 'webm'])}`, r.int(1, 5000), r.int(1, 99)).file
    plan.images = r.shuffle([video, ...Array.from({ length: r.int(0, 2) }, (_, i) => img(i))])
  }
  if (kind === 'image-missing') plan.images = r.shuffle([path.join(TMP, `khong-co-${r.int(1, 1e6)}.jpg`), ...Array.from({ length: r.int(0, 2) }, (_, i) => img(i))])
  if (kind === 'text' && !plan.message) plan.message = 'Bài chỉ có chữ'
  return plan
}

// ---------------------------------------------------------------- Bất biến
function checkCase(plan, r, problems) {
  const st = r.state
  const where = { kind: plan.kind, pageTokenMode: plan.pageTokenMode, tokens: plan.tokens.map(t => t.slice(0, 5)) }
  const out = r.output
  const ar = out && out.actionResult
  const push = (what, extra) => problems.push({ what, ...where, ...extra, out: out && { ok: out.ok, posted: out.posted, error: out.error, ar: ar && { code: ar.errorCode, state: ar.operationState, msg: ar.message } }, thrown: r.thrown })
  if (r.thrown === '__HANG__' || r.wallMs > 60_000) push('treo / quá lâu', { wallMs: r.wallMs })
  if (r.thrown && !ALLOWED_THROWS.some(re => re.test(r.thrown))) push('ném câu lạ', {})
  const blob = JSON.stringify([out, r.logs, r.thrown])
  for (const token of [PAGE_TOKEN, USER_TOKEN, NEW_USER_TOKEN]) if (blob.includes(token)) push('lộ mã', { token: token.slice(0, 8) })
  if (st.publishCount > 1) push('đăng hơn một lần', { publishCount: st.publishCount })
  // Không còn gọi đường video / Reels nào.
  for (const q of st.requests) if (!['page_token', 'photo', 'feed'].includes(q.phase)) { push('gọi đường lạ', { path: q.path }); break }
  if (ar) for (const issue of LEGACY.problemsOf(ar, 4242)) push(`bộ chạy cũ: ${issue}`, {})
  if (ar) {
    if (!ERROR_CODES.has(ar.errorCode)) push('mã lỗi lạ', {})
    if (ar.operationState !== 'not_committed') push('operationState phải là chưa gửi', {})
    if (ar.inputDataId !== 4242) push('thiếu inputDataId', {})
    if (ar.actionCode !== 'fb_post_page') push('actionCode sai', {})
    const wantStatus = ar.errorCode === 'err_network_offline' ? 'campaign_detail_error' : 'campaign_detail_failed'
    if (ar.statusCode !== wantStatus) push('statusCode sai', {})
    if (st.published || st.requests.some(q => q.phase === 'feed')) push('báo chưa gửi mà đã gọi bước đăng bài (chạy lại sẽ đăng trùng)', {})
    if (typeof ar.message !== 'string' || !ar.message.trim()) push('câu lỗi trống', {})
  }
  if (out && out.posted === true && !st.published) push('báo đã đăng mà Facebook chưa đăng', {})
  // FB58: Facebook trả mã Page không kèm access_token / (#100) subcode 33 cho mã đang dùng thì báo "Nick không quản lý Page", không tải ảnh, không đăng.
  if (['missing', 'no-permission'].includes(st.lastPageToken) && !r.thrown) {
    if (!ar || ar.errorCode !== 'err_fb_page_not_managed') push('nick không quản lý Page mà không ra FB58', { last: st.lastPageToken })
    if (st.requests.some(q => q.phase === 'photo' || q.phase === 'feed')) push('FB58 mà vẫn tải ảnh / đăng', {})
  }
  if (ar && ar.errorCode === 'err_fb_page_not_managed' && !['missing', 'no-permission'].includes(st.lastPageToken)) push('FB58 sai chỗ', { last: st.lastPageToken })
  // Lỗi tệp trên máy không phải mất mạng (07/12/2026): không NET01, không gửi lại.
  if (plan.kind === 'image-missing' && ar && ar.errorCode === 'err_network_offline' && ar.data && ar.data.stage === 'photo_upload') push('ảnh không còn trên máy ra NET01', {})
  if (r.thrown && /^apiCall/.test(r.thrown)) push('lỗi tệp lọt ra thành ném lỗi', {})
  // Ảnh / chỉ chữ (anh đồng ý 04/12/2026): lỗi tạm thời trước bước đăng bài thì gửi lại rồi NET01 chưa gửi; bước đăng bài đóng như cũ.
  const feeds = st.requests.filter(q => q.phase === 'feed').length
  if (feeds > 1) push('gửi lại bước đăng bài', { feeds })
  if (ar && ar.errorCode === 'err_network_offline') {
    if (feeds) push('NET01 sau khi đã gọi bước đăng bài', { feeds })
    if (!['business', 'page_token', 'photo_upload'].includes(ar.data && ar.data.stage)) push('NET01 sai bước', { stage: ar.data && ar.data.stage })
  }
  const ge = out && out.ok === false && !ar && !r.thrown ? out.graphError : null
  if (ge && ge.phase !== 'đăng feed' && !/file not found/.test(String(ge.message || ''))) {
    const transient = Number(ge.status) === 0 || Number(ge.status) >= 500 || [1, 2, 6000, 6001].includes(Number(ge.code))
    if (transient) push('lỗi tạm thời trước bước đăng bài mà vẫn đóng "thất bại"', { phase: ge.phase, status: ge.status, code: ge.code })
  }
  if (plan.navigateError && /ERR_/.test(plan.navigateError) && r.ops.some(o => o[0] === 'navigate')) {
    if (!ar || ar.errorCode !== 'err_network_offline' || ar.data.stage !== 'business') push('mở Business lỗi mạng không về hàng đợi', {})
    // Mã cũ trên trang đang mở (190) thì có một lần lấy mã Page trước khi mở lại Business; sau đó không được gọi gì thêm.
    if (st.requests.some(q => q.phase !== 'page_token') || st.requests.length > 4) push('mở Business lỗi mà vẫn gọi Facebook', { n: st.requests.length })
  }
  // Mỗi lần gọi gửi lại tối đa 3 lần (lấy mã Page có thể gọi hai lần: mã cũ 190 rồi mã mới).
  const retries = {}
  for (const line of r.logs) { const m = /^Thử lại (.+) sau \d+ giây$/.exec(line); if (m) retries[m[1]] = (retries[m[1]] || 0) + 1 }
  for (const [phase, n] of Object.entries(retries)) if (n > (phase === 'lấy page token' ? 6 : 3)) push('gửi lại quá 3 lần', { phase, n })
  if (st.requests.length > 60) push('quá nhiều request', { n: st.requests.length })
  if (r.elapsedMs > 10 * 60 * 1000) push('chờ quá lâu (đồng hồ ảo)', { ms: r.elapsedMs })
}

async function main() {
  const r = rng(SEED * 7919 + 13)
  const real = { errors: realGraphErrors(REAL), contents: realContents(REAL), pages: realPageNames(REAL) }
  const problems = []
  const stats = { kinds: {}, outcomes: {} }
  for (let i = 0; i < CASES; i++) {
    const plan = makePlan(r, real)
    stats.kinds[plan.kind] = (stats.kinds[plan.kind] || 0) + 1
    const serverSeed = SEED * 100003 + i
    const res = await runBlock(V.NEW_CODE, plan, serverSeed)
    const outcome = res.thrown ? 'ném' : res.output?.actionResult ? res.output.actionResult.errorCode : res.output?.posted ? 'đăng' : 'lỗi khác'
    stats.outcomes[outcome] = (stats.outcomes[outcome] || 0) + 1
    checkCase(plan, res, problems)
    // Mọi loại (ảnh, chỉ chữ, video lẫn trong danh sách ảnh, ảnh không còn trên máy): trang chưa ở Business, mã Page lấy được hoặc lỗi như cũ thì
    // y bản đang chạy, cùng Facebook giả. Chỉ so khi không có lỗi tạm thời nào trước bước đăng bài (bản mới không gửi lại lần nào, không về hàng đợi).
    const retried = res.logs.some(line => line.startsWith('Thử lại ')) || res.output?.actionResult?.errorCode === 'err_network_offline'
    if (!retried && !plan.startUrl.startsWith(BUSINESS) && !['missing', 'no-permission'].includes(plan.pageTokenMode)) {
      const old = await runBlock(V.OLD_CODE, plan, serverSeed)
      const strip = x => JSON.parse(JSON.stringify(x))
      const a = JSON.stringify({ out: strip(res.output), thrown: res.thrown, req: res.state.requests.map(q => q.phase || q.path) })
      const b = JSON.stringify({ out: strip(old.output), thrown: old.thrown, req: old.state.requests.map(q => q.phase || q.path) })
      stats.compared = (stats.compared || 0) + 1
      if (a !== b) problems.push({ what: 'khác bản đang chạy', kind: plan.kind, pageTokenMode: plan.pageTokenMode, tokens: plan.tokens, a: a.slice(0, 400), b: b.slice(0, 400) })
    }
  }
  fs.rmSync(TMP, { recursive: true, force: true })
  console.log(JSON.stringify({ seed: SEED, cases: CASES, kinds: stats.kinds, outcomes: stats.outcomes, comparedWithLive: stats.compared || 0, problems: problems.length }))
  const seen = new Set()
  for (const p of problems) {
    const key = p.what
    if (seen.has(key) && seen.size < 30) continue
    seen.add(key)
    console.log('VẤN ĐỀ', JSON.stringify(p).slice(0, 900))
  }
  console.log(problems.length ? `block-fuzz seed ${SEED}: ${problems.length} vấn đề` : `block-fuzz seed ${SEED}: sạch`)
  process.exit(problems.length ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(2) })

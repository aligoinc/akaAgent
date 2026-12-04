#!/usr/bin/env node
// Kiểm thử lặp block "[engine] fb_page_post_api" bản V719 (docs/FANPAGE_PLAN.md bản 3, mục 0): chạy nguyên code block trong sandbox như
// BlockExecutor, page.apiCall / page.fileInfo là code thật của PageController, gọi một Facebook giả trên máy có lỗi cố ý theo hạt giống
// (rớt mạng trước / sau khi Facebook nhận, 5xx, mã lỗi thật đọc từ lịch sử production, câu trả lời sai lệch, trạng thái xử lý ngẫu nhiên).
// Bất biến: chưa đăng mà báo "chưa gửi" thì Facebook thật sự chưa đăng (không gửi trùng khi chạy lại); đã đăng thì video Facebook nhận đúng
// từng byte và chỉ đăng một lần; không lộ mã; tiến trình tăng dần; chỉ ra mã lỗi đã biết; ảnh đi y bản đang chạy.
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
const MB = 1024 * 1024
// Bộ chạy cũ (tài khoản bật "Chạy ngẫu nhiên" chạy block này qua bản "[engine]" của workflow): mọi kết quả lỗi của block phải đúng hợp đồng
// của bộ chạy cũ (sai là chiến dịch bị tạm dừng) và ra đúng cách xử lý đã chốt.
const LEGACY = createLegacyContract()

const USER_TOKEN = 'EAAGuserTOKENabc123'
const NEW_USER_TOKEN = 'EAAGuserTOKENfresh456'
const PAGE_TOKEN = 'EAAGpageTOKENxyz789'
const BUSINESS = 'https://business.facebook.com/content_management'
const ERROR_CODES = new Set(['err_media_local_file_missing', 'err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit',
  'err_media_video_too_large', 'err_network_offline'])
// Câu block được phép ném (bộ lập lịch xếp mã theo câu); câu lạ là lỗi code.
const ALLOWED_THROWS = [/^Facebook đang yêu cầu nhập mã xác minh/, /^Thiếu Page ID/, /^Không có nội dung hoặc ảnh để đăng fanpage$/,
  /^Mỗi bài đăng fanpage chỉ có nhiều ảnh hoặc đúng 1 video$/, /^Đăng Reels lên fanpage cần đúng 1 video cho mỗi bài$/,
  /^apiCall multipart: file not found: /, /^Bản app chưa hỗ trợ đăng video lên fanpage/, /^Browser page is not connected$/]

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
  const st = { requests: [], published: false, publishCount: 0, finishBeforeComplete: false, sessions: 0, pointer: 0, size: 0, bytes: null,
    reelsReceived: 0, reelsBytes: null, polls: 0, photos: 0, feed: 0, violations: [] }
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
      // ---- rupload (Reels)
      if (url.pathname.startsWith('/rupload/')) {
        const offset = Number(req.headers.offset), total = Number(req.headers.file_size)
        entry.phase = 'rupload'
        if (req.headers.authorization !== 'OAuth ' + PAGE_TOKEN) { await readBody(req); return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' }) }
        const f = roll([['ok', 70], ['drop_mid', 10], ['drop_before', 5], ['5xx', 6], ['perm', 3], ['offset_gap', 3], ['limit', 3]])
        const body = await readBody(req)
        if (!st.reelsBytes) st.reelsBytes = Buffer.alloc(total)
        if (f === 'drop_before') return drop(res)
        if (offset > st.reelsReceived) return gerr(res, { status: 400, code: 1363037, message: 'Offset không khớp phần đã nhận' })
        if (f === 'drop_mid') {
          const part = body.subarray(0, Math.floor(body.length * fr.next()))
          part.copy(st.reelsBytes, offset)
          st.reelsReceived = Math.max(st.reelsReceived, offset + part.length)
          return drop(res)
        }
        if (f === '5xx') return json(res, 503, { error: { message: 'Service temporarily unavailable', code: 2 } })
        if (f === 'perm') return gerr(res, { status: 400, code: 1363019, message: 'Video file is not supported' })
        if (f === 'limit') return gerr(res, { status: 400, code: 4, message: 'Application request limit reached' })
        if (f === 'offset_gap') return gerr(res, { status: 400, code: 1363037, message: 'Offset không khớp phần đã nhận' })
        body.copy(st.reelsBytes, offset)
        st.reelsReceived = offset + body.length
        return json(res, 200, { success: true }, fr.bool(0.5) ? 'text/javascript; charset=UTF-8' : 'application/json')
      }
      // ---- graph-video (video thường)
      if (url.pathname === `/gv/${plan.pageUid}/videos`) {
        const ct = String(req.headers['content-type'] || '')
        const buf = await readBody(req)
        let form = {}
        if (ct.startsWith('multipart/form-data')) {
          const fd = await new Request('http://x/', { method: 'POST', headers: { 'content-type': ct }, body: buf }).formData()
          for (const [k, v] of fd.entries()) form[k] = typeof v === 'string' ? v : Buffer.from(await v.arrayBuffer())
        } else form = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
        entry.phase = form.upload_phase
        if (form.access_token !== PAGE_TOKEN) return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' })
        if (form.upload_phase === 'start') {
          const f = roll([['ok', 72], ['drop_before', 5], ['drop_after', 4], ['5xx', 5], ['code1', 3], ['perm', 3], ['no_session', 2], ['bad_offset', 2], ['html', 2], ['js_ct', 2]])
          if (f === 'drop_before') return drop(res)
          if (f === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1, error_subcode: 99 } })
          if (f === 'code1') return gerr(res, { status: 400, code: 2, message: 'Service temporarily unavailable' })
          if (f === 'perm') return gerr(res, fr.pick([{ status: 400, code: 1363019, message: 'Video file too large' }, ...plan.realErrors.slice(0, 4)]))
          if (f === 'html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><html><head><title>Facebook | Error</title></head></html>') }
          st.sessions++
          st.size = Number(form.file_size)
          st.bytes = Buffer.alloc(Math.max(0, st.size))
          st.pointer = 0
          st.chunk = plan.chunk
          if (f === 'drop_after') return drop(res)
          if (f === 'no_session') return json(res, 200, { video_id: 'V' + st.sessions, start_offset: '0', end_offset: String(Math.min(st.size, plan.chunk)) })
          if (f === 'bad_offset') return json(res, 200, { upload_session_id: 'S' + st.sessions, video_id: 'V' + st.sessions, start_offset: fr.pick(['abc', '-5']), end_offset: fr.pick(['x', String(st.size * 3 + 10)]) })
          const body = { upload_session_id: 'S' + st.sessions, video_id: 'V' + st.sessions, start_offset: '0', end_offset: String(Math.min(st.size, plan.chunk)) }
          return json(res, 200, body, f === 'js_ct' ? 'text/javascript; charset=UTF-8' : 'application/json')
        }
        if (form.upload_phase === 'transfer') {
          const f = roll([['ok', 78], ['drop_before', 6], ['drop_after', 5], ['5xx', 4], ['code6000', 2], ['perm', 1], ['stall', 1], ['beyond', 1], ['nonnum', 1], ['js_ct', 1]])
          const start = Number(form.start_offset)
          const chunk = form.video_file_chunk
          entry.chunk = [start, chunk ? chunk.length : -1]
          if (f === 'drop_before') return drop(res)
          if (f === '5xx') return json(res, 502, '<html>Bad gateway</html>', 'text/html')
          if (f === 'code6000') return gerr(res, { status: 400, code: 6000, message: 'There was a problem uploading your video file. Please try again.' })
          if (f === 'perm') return gerr(res, { status: 400, code: 1363030, message: 'Your video upload timed out before it could be completed.' })
          if (!Buffer.isBuffer(chunk)) return gerr(res, { status: 400, code: 100, message: 'Missing video_file_chunk' })
          if (start > st.pointer) return gerr(res, { status: 400, code: 1363037, message: 'Invalid start offset' })
          if (start < st.pointer && !plan.idempotentTransfer) return gerr(res, { status: 400, code: 1363037, message: 'Đoạn này đã nhận rồi' })
          chunk.copy(st.bytes, start)
          st.pointer = Math.max(st.pointer, Math.min(st.size, start + chunk.length))
          const nextStart = st.pointer
          const nextEnd = Math.min(st.size, nextStart + plan.chunk)
          if (f === 'drop_after') return drop(res)
          if (f === 'stall') return json(res, 200, { start_offset: String(start), end_offset: String(start + chunk.length) })
          if (f === 'beyond' && nextStart < st.size) return json(res, 200, { start_offset: String(nextStart), end_offset: String(st.size + 1000) })
          if (f === 'nonnum') return json(res, 200, { start_offset: 'next', end_offset: null })
          return json(res, 200, { start_offset: String(nextStart), end_offset: String(nextEnd) }, f === 'js_ct' ? 'text/javascript' : 'application/json')
        }
        if (form.upload_phase === 'finish') {
          const f = roll([['ok', 82], ['drop_before', 4], ['drop_after', 5], ['5xx', 4], ['perm', 5]])
          if (f === 'drop_before') return drop(res)
          if (f === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1 } })
          if (f === 'perm') return gerr(res, fr.pick([{ status: 400, code: 1363041, message: 'Upload session expired' }, { status: 400, code: 368, sub: 1404078, message: 'Bạn tạm thời bị chặn thực hiện thao tác này.' }]))
          if (st.pointer < st.size) { st.finishBeforeComplete = true; return gerr(res, { status: 400, code: 1363019, message: 'Upload chưa xong' }) }
          st.published = true
          st.publishCount++
          st.description = form.description
          if (f === 'drop_after') return drop(res)
          return json(res, 200, { success: true, ...(fr.bool(0.2) ? { video_id: 'V' + st.sessions } : {}) })
        }
        return gerr(res, { status: 400, code: 100, message: 'bad phase' })
      }
      const parts = url.pathname.split('/').filter(Boolean)
      // ---- mã Page
      if (req.method === 'GET' && parts.length === 1 && parts[0] === plan.pageUid && url.searchParams.get('fields') === 'access_token') {
        const token = url.searchParams.get('access_token')
        entry.phase = 'page_token'
        const mode = plan.pageTokenMode
        if (mode === 'network') return drop(res)
        if (token === 'STALE') return gerr(res, { status: 400, code: 190, message: 'Error validating access token: Session has expired' })
        if (token !== USER_TOKEN && token !== NEW_USER_TOKEN) return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' })
        if (mode === 'missing') return json(res, 200, { id: plan.pageUid })
        if (mode === 'no-permission') return gerr(res, { status: 400, code: 100, sub: 33, message: `Unsupported get request. Object with ID '${plan.pageUid}' does not exist, cannot be loaded due to missing permissions` })
        if (mode === 'nonexisting-field') return gerr(res, { status: 400, code: 100, message: '(#100) Tried accessing nonexisting field (access_token)' })
        if (mode === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1 } })
        if (mode === 'html') { res.writeHead(503, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><html><title>Facebook | Error</title></html>') }
        return json(res, 200, { access_token: PAGE_TOKEN, id: plan.pageUid })
      }
      // ---- trạng thái video / Reels
      if (req.method === 'GET' && parts.length === 1 && /^(V\d+|R\d+)$/.test(parts[0])) {
        entry.phase = 'status'
        if (url.searchParams.get('access_token') !== PAGE_TOKEN) return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' })
        if (url.searchParams.get('fields') === 'status') {
          const f = roll([['ok', 70], ['5xx', 10], ['missing', 8], ['wrong', 6], ['string', 6]])
          if (f === '5xx') return json(res, 500, { error: { message: 'temporary', code: 2 } })
          const value = f === 'missing' ? undefined : f === 'wrong' ? fr.pick([-3, st.reelsReceived + 999999999, st.reelsReceived + 1]) : f === 'string' ? String(st.reelsReceived) : st.reelsReceived
          return json(res, 200, { id: parts[0], status: { uploading_phase: { status: 'in_progress', ...(value === undefined ? {} : { bytes_transferred: value }) } } })
        }
        st.polls++
        if (!st.published) return json(res, 200, { id: parts[0], status: { video_status: 'upload_complete', uploading_phase: { status: 'complete' }, processing_phase: { status: 'not_started' } } })
        const script = plan.statusScript
        const kind = script.kind === 'publish_after' ? (st.polls > script.n ? 'published' : 'processing')
          : script.kind === 'error_after' ? (st.polls > script.n ? 'error' : 'processing') : 'processing'
        if (fr.bool(0.08 * plan.faultScale)) return json(res, 503, { error: { message: 'temporary', code: 2 } })
        if (fr.bool(0.04 * plan.faultScale)) return json(res, 200, { id: parts[0], status: 'weird' })
        if (kind === 'processing') return json(res, 200, { id: parts[0], status: { video_status: 'processing', uploading_phase: { status: 'complete' }, processing_phase: { status: 'in_progress' }, publishing_phase: { status: 'not_started' } } })
        if (kind === 'error') return json(res, 200, { id: parts[0], status: { video_status: 'error', processing_phase: { status: 'error', ...(fr.bool(0.7) ? { error: { message: 'Video resolution too low' } } : {}) } } })
        return json(res, 200, { id: parts[0], permalink_url: fr.pick([`/watch/?v=${parts[0]}`, `https://www.facebook.com/reel/${parts[0]}`, '', undefined]),
          status: { video_status: 'ready', processing_phase: { status: 'complete' }, publishing_phase: { status: 'complete', ...(fr.bool(0.5) ? { publish_status: 'published' } : {}) } } })
      }
      // ---- Reels start / finish
      if (req.method === 'POST' && parts.length === 2 && parts[0] === plan.pageUid && parts[1] === 'video_reels') {
        const form = Object.fromEntries(new URLSearchParams((await readBody(req)).toString('utf8')))
        entry.phase = 'reels_' + form.upload_phase
        if (form.access_token !== PAGE_TOKEN) return gerr(res, { status: 400, code: 190, message: 'Invalid OAuth access token' })
        if (form.upload_phase === 'start') {
          const f = roll([['ok', 75], ['drop_before', 4], ['5xx', 5], ['limit', 5], ['limit_msg', 3], ['no_id', 3], ['no_url', 5]])
          if (f === 'drop_before') return drop(res)
          if (f === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1 } })
          if (f === 'limit') return gerr(res, { status: 400, code: fr.pick([4, 17, 32, 613]), message: 'Calls to this api have exceeded the rate limit.' })
          if (f === 'limit_msg') return gerr(res, { status: 400, code: 100, message: 'You have reached the limit of 30 reels per 24 hours for this Page' })
          st.sessions++
          st.reelsReceived = 0
          st.reelsBytes = null
          if (f === 'no_id') return json(res, 200, { upload_url: `${plan.base}/rupload/video-upload/v27.0/R${st.sessions}` })
          return json(res, 200, { video_id: 'R' + st.sessions, ...(f === 'no_url' ? {} : { upload_url: `${plan.base}/rupload/video-upload/v27.0/R${st.sessions}` }) })
        }
        if (form.upload_phase === 'finish') {
          const f = roll([['ok', 74], ['drop_before', 3], ['drop_after', 4], ['5xx', 4], ['spec', 8], ['limit', 4], ['perm', 3]])
          if (f === 'drop_before') return drop(res)
          if (f === '5xx') return json(res, 500, { error: { message: 'An unknown error occurred', code: 1 } })
          if (f === 'spec') return gerr(res, { status: 400, code: fr.pick([1363040, 1363127, 1363128, 1363129]), message: 'Video không đúng quy cách Reels' })
          if (f === 'limit') return gerr(res, { status: 400, code: fr.pick([4, 32]), message: 'Rate limit' })
          if (f === 'perm') return gerr(res, { status: 400, code: 100, message: 'Invalid parameter' })
          if (!st.reelsBytes || st.reelsReceived < st.reelsBytes.length) { st.finishBeforeComplete = true; return gerr(res, { status: 400, code: 1363019, message: 'Upload chưa xong' }) }
          st.published = true
          st.publishCount++
          st.description = form.description
          if (f === 'drop_after') return drop(res)
          return json(res, 200, { success: true })
        }
      }
      // ---- ảnh / bài
      if (req.method === 'POST' && parts.length === 2 && parts[0] === plan.pageUid && parts[1] === 'photos') {
        await readBody(req)
        entry.phase = 'photo'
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
function sparseFile(name, size) {
  const file = path.join(TMP, name)
  fs.closeSync(fs.openSync(file, 'w'))
  fs.truncateSync(file, size)
  return file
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
  if (plan.noFileInfo) page.fileInfo = undefined
  const T0 = Date.UTC(2026, 11, 4, 3, 0, 0)
  let clock = T0
  const sleeps = [], logs = [], progress = []
  const helpers = {
    log(line) { logs.push(String(line)) },
    async sleep(ms) { sleeps.push(ms); clock += Math.max(0, Number(ms) || 0) },
    ...(plan.noProgress ? {} : { async campaignProgress(line) { progress.push(String(line)) } })
  }
  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(clock) }
    static now() { return clock }
  }
  const vars = { inputDataId: 4242, pageUid: plan.pageUid, pageName: plan.pageName, campaignContent: plan.message, images: plan.images, pagePostMode: 'api',
    pagePostAsReels: plan.asReels, pageVideoMaxBytes: 100 * MB, graphBaseUrl: plan.base, graphVideoBaseUrl: `${plan.base}/gv`, ruploadBaseUrl: `${plan.base}/rupload` }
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
  return { output, thrown, ops, logs, progress, sleeps, state: server.state, elapsedMs: clock - T0, wallMs: Date.now() - started }
}

// ---------------------------------------------------------------- Sinh kế hoạch
function makePlan(r, real) {
  const named = real.pages.length && r.bool(0.6) ? r.pick(real.pages) : null
  const kind = r.pick(['image', 'image', 'video', 'video', 'reels', 'text', 'video-big', 'mixed', 'video-missing'])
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
    chunk: r.pick([64 * 1024, 256 * 1024, 1024 * 1024, 4 * 1024 * 1024]),
    idempotentTransfer: r.bool(0.6),
    statusScript: r.pick([{ kind: 'publish_after', n: r.int(0, 5) }, { kind: 'publish_after', n: r.int(0, 70) }, { kind: 'error_after', n: r.int(0, 4) }, { kind: 'forever' }]),
    noProgress: r.bool(0.15), noFileInfo: false, asReels: false, images: [], realErrors: real.errors,
    faultScale: r.pick([0, 0.1, 0.25, 0.25, 1, 1])
  }
  const ext = () => r.pick(['mp4', 'MP4', 'mov', 'webm', 'm4v'])
  if (kind === 'image') plan.images = Array.from({ length: r.int(1, 4) }, (_, i) => makeFile(`a${i}-${r.int(1, 1e6)}.${r.pick(['jpg', 'png', 'JPEG', 'webp'])}`, r.int(100, 40_000), i + 1).file)
  if (kind === 'video' || kind === 'reels') {
    const size = r.pick([0, 1, r.int(2, 5000), r.int(60_000, 3 * MB), 4 * 1024 * 1024])
    plan.video = makeFile(`clip ${r.pick(['', '"q"', '🎬', 'Ảnh'])}-${r.int(1, 1e6)}.${ext()}`, size, r.int(1, 99))
    plan.images = [plan.video.file]
    plan.asReels = kind === 'reels'
    plan.noFileInfo = r.bool(0.03)
  }
  if (kind === 'video-big') { plan.images = [sparseFile(`big-${r.int(1, 1e6)}.mp4`, 100 * MB + r.int(1, 50 * MB))]; plan.asReels = r.bool(0.3) }
  if (kind === 'video-missing') { plan.images = [path.join(TMP, `khong-co-${r.int(1, 1e6)}.mp4`)]; plan.asReels = r.bool(0.3) }
  if (kind === 'mixed') { plan.images = [makeFile(`m-${r.int(1, 1e6)}.jpg`, 500, 3).file, makeFile(`m-${r.int(1, 1e6)}.mp4`, 900, 4).file]; plan.asReels = r.bool(0.3) }
  if (kind === 'text' && !plan.message) plan.message = 'Bài chỉ có chữ'
  return plan
}

// ---------------------------------------------------------------- Bất biến
function checkCase(plan, r, problems) {
  const st = r.state
  const where = { kind: plan.kind, reels: plan.asReels, pageTokenMode: plan.pageTokenMode, tokens: plan.tokens.map(t => t.slice(0, 5)) }
  const out = r.output
  const ar = out && out.actionResult
  const push = (what, extra) => problems.push({ what, ...where, ...extra, out: out && { ok: out.ok, posted: out.posted, error: out.error, ar: ar && { code: ar.errorCode, state: ar.operationState, msg: ar.message } }, thrown: r.thrown })
  if (r.thrown === '__HANG__' || r.wallMs > 60_000) push('treo / quá lâu', { wallMs: r.wallMs })
  if (r.thrown && !ALLOWED_THROWS.some(re => re.test(r.thrown))) push('ném câu lạ', {})
  const blob = JSON.stringify([out, r.logs, r.progress, r.thrown])
  for (const token of [PAGE_TOKEN, USER_TOKEN, NEW_USER_TOKEN]) if (blob.includes(token)) push('lộ mã', { token: token.slice(0, 8) })
  if (st.publishCount > 1) push('đăng hơn một lần', { publishCount: st.publishCount })
  if (st.finishBeforeComplete) push('gửi lệnh đăng khi video chưa tải xong', {})
  if (ar) for (const issue of LEGACY.problemsOf(ar, 4242)) push(`bộ chạy cũ: ${issue}`, {})
  if (ar) {
    if (!ERROR_CODES.has(ar.errorCode)) push('mã lỗi lạ', {})
    if (!['not_committed', 'committed'].includes(ar.operationState)) push('operationState lạ', {})
    if (ar.inputDataId !== 4242) push('thiếu inputDataId', {})
    if (ar.actionCode !== 'fb_post_page') push('actionCode sai', {})
    const wantStatus = ['err_network_offline', 'err_media_video_too_large', 'err_media_local_file_missing'].includes(ar.errorCode) ? 'campaign_detail_error' : 'campaign_detail_failed'
    if (ar.statusCode !== wantStatus) push('statusCode sai', {})
    if (ar.operationState === 'not_committed' && st.published) push('báo chưa gửi mà Facebook đã đăng (chạy lại sẽ đăng trùng)', {})
    if (ar.operationState === 'committed' && !st.published) push('báo đã gửi mà Facebook chưa đăng', {})
    if (typeof ar.message !== 'string' || !ar.message.trim()) push('câu lỗi trống', {})
  }
  if (out && out.posted === true && !st.published) push('báo đã đăng mà Facebook chưa đăng', {})
  if (out && out.posted === true && plan.video && st.published) {
    const got = plan.asReels ? st.reelsBytes : st.bytes
    if (!got || !got.equals(plan.video.buf)) push('video Facebook nhận khác tệp', { gotLen: got && got.length, wantLen: plan.video.buf.length })
  }
  if (out && out.posted === true && out.videoProcessing !== true && (plan.kind === 'video' || plan.kind === 'reels') && !out.postUrl) push('đăng xong mà không có link', {})
  if (plan.kind === 'video-big' && !r.thrown && (!ar || ar.errorCode !== 'err_media_video_too_large')) push('video > 100 MB không ra CFG22', {})
  if (plan.kind === 'video-big' && st.requests.some(q => q.path.startsWith('/gv/') || q.path.startsWith('/rupload/') || q.path.endsWith('/video_reels'))) push('video > 100 MB vẫn gửi lên Facebook', {})
  if ((plan.kind === 'video' || plan.kind === 'reels' || plan.kind === 'video-big') && st.requests.some(q => q.phase === 'photo' || q.phase === 'feed')) push('video đi đường ảnh', {})
  if (plan.kind === 'video-missing' && !r.thrown && (!ar || ar.errorCode !== 'err_media_local_file_missing')) push('video không còn trên máy không ra CFG20', {})
  if ((plan.kind === 'video-missing' || plan.kind === 'video-big') && st.requests.length > 0) push('tệp video hỏng vẫn gọi Facebook', { n: st.requests.length })
  if (plan.video && plan.video.buf.length === 0 && !r.thrown && (!ar || ar.errorCode !== 'err_fb_page_video_failed' || ar.operationState !== 'not_committed')) push('video rỗng không bị chặn', {})
  if (r.thrown && /^apiCall/.test(r.thrown)) push('lỗi tệp / mạng lọt ra thành ném lỗi', {})
  // Ảnh / chỉ chữ (anh đồng ý 04/12/2026): lỗi tạm thời trước bước đăng bài thì gửi lại rồi NET01 chưa gửi; bước đăng bài đóng như cũ.
  if (plan.kind === 'image' || plan.kind === 'text') {
    const feeds = st.requests.filter(q => q.phase === 'feed').length
    if (feeds > 1) push('ảnh: gửi lại bước đăng bài', { feeds })
    if (ar && ar.errorCode === 'err_network_offline') {
      if (feeds) push('ảnh: NET01 sau khi đã gọi bước đăng bài', { feeds })
      if (!['business', 'page_token', 'photo_upload'].includes(ar.data && ar.data.stage)) push('ảnh: NET01 sai bước', { stage: ar.data && ar.data.stage })
      if (ar.operationState !== 'not_committed') push('ảnh: NET01 phải là chưa gửi', {})
    }
    const ge = out && out.ok === false && !ar && !r.thrown ? out.graphError : null
    if (ge && ge.phase !== 'đăng feed') {
      const transient = Number(ge.status) === 0 || Number(ge.status) >= 500 || [1, 2, 6000, 6001].includes(Number(ge.code))
      if (transient) push('ảnh: lỗi tạm thời trước bước đăng bài mà vẫn đóng "thất bại"', { phase: ge.phase, status: ge.status, code: ge.code })
    }
    if (plan.navigateError && /ERR_/.test(plan.navigateError) && r.ops.some(o => o[0] === 'navigate')) {
      if (!ar || ar.errorCode !== 'err_network_offline' || ar.data.stage !== 'business') push('ảnh: mở Business lỗi mạng không về hàng đợi', {})
      // Mã cũ trên trang đang mở (190) thì có một lần lấy mã Page trước khi mở lại Business; sau đó không được gọi gì thêm.
      if (st.requests.some(q => q.phase !== 'page_token') || st.requests.length > 4) push('ảnh: mở Business lỗi mà vẫn gọi Facebook', { n: st.requests.length })
    }
    // Mỗi lần gọi gửi lại tối đa 3 lần (lấy mã Page có thể gọi hai lần: mã cũ 190 rồi mã mới).
    const retries = {}
    for (const line of r.logs) { const m = /^Thử lại (.+) sau \d+ giây$/.exec(line); if (m) retries[m[1]] = (retries[m[1]] || 0) + 1 }
    for (const [phase, n] of Object.entries(retries)) if (n > (phase === 'lấy page token' ? 6 : 3)) push('ảnh: gửi lại quá 3 lần', { phase, n })
  }
  // Tiến trình: phần trăm tăng dần, ≤ 100, đúng dạng.
  let last = -1
  for (const line of r.progress) {
    const m = /: (\d+)% \(([\d,]+)\/([\d,]+) MB\)$/.exec(line)
    if (!m) continue
    const pct = Number(m[1])
    if (pct < last || pct > 100) push('tiến trình lùi / vượt 100%', { line })
    last = pct
  }
  // Gửi lại có giới hạn: không gửi cùng một đoạn quá 4 lần liên tiếp.
  let streak = 0, prev = ''
  for (const q of st.requests) {
    const key = q.phase === 'transfer' ? `t:${q.chunk && q.chunk[0]}` : q.phase === 'rupload' ? 'r' : q.phase || q.path
    streak = key === prev ? streak + 1 : 1
    prev = key
    if (streak > 6 && (q.phase === 'transfer' || q.phase === 'rupload')) { push('gửi lại không giới hạn', { key }); break }
  }
  if (st.requests.length > 400) push('quá nhiều request', { n: st.requests.length })
  if (r.elapsedMs > 3 * 60 * 60 * 1000) push('chờ quá lâu (đồng hồ ảo)', { ms: r.elapsedMs })
  if (out && out.videoProcessing === true && r.elapsedMs < 9 * 60 * 1000) push('báo "Facebook đang xử lý" mà chưa chờ đủ 10 phút', { ms: r.elapsedMs })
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
    const outcome = res.thrown ? 'ném' : res.output?.actionResult ? res.output.actionResult.errorCode : res.output?.posted ? (res.output.videoProcessing ? 'đang xử lý' : 'đăng') : 'lỗi khác'
    stats.outcomes[outcome] = (stats.outcomes[outcome] || 0) + 1
    checkCase(plan, res, problems)
    // Ảnh / chỉ chữ (trang chưa ở Business, mã Page lấy được hoặc lỗi như cũ): y bản đang chạy, cùng Facebook giả.
    // Chỉ so khi không có lỗi tạm thời nào trước bước đăng bài (bản mới không gửi lại lần nào, không về hàng đợi).
    const retried = res.logs.some(line => line.startsWith('Thử lại ')) || res.output?.actionResult?.errorCode === 'err_network_offline'
    if ((plan.kind === 'image' || plan.kind === 'text') && !retried && !plan.startUrl.startsWith(BUSINESS) && !['missing', 'no-permission'].includes(plan.pageTokenMode)) {
      const old = await runBlock(V.OLD_CODE, plan, serverSeed)
      const strip = x => JSON.parse(JSON.stringify(x))
      const a = JSON.stringify({ out: strip(res.output), thrown: res.thrown, req: res.state.requests.map(q => q.phase || q.path) })
      const b = JSON.stringify({ out: strip(old.output), thrown: old.thrown, req: old.state.requests.map(q => q.phase || q.path) })
      if (a !== b) problems.push({ what: 'ảnh khác bản đang chạy', kind: plan.kind, pageTokenMode: plan.pageTokenMode, tokens: plan.tokens, a: a.slice(0, 400), b: b.slice(0, 400) })
    }
  }
  fs.rmSync(TMP, { recursive: true, force: true })
  console.log(JSON.stringify({ seed: SEED, cases: CASES, kinds: stats.kinds, outcomes: stats.outcomes, problems: problems.length }))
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

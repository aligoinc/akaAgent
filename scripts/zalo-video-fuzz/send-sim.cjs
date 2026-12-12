// Bộ thử lặp gửi tệp Zalo (đợt 1 của docs/ZALO_VIDEO_SEND_PLAN.md), mở rộng từ docs/zalo-video-send-test/sim.cjs: code thật của app
// (zca-js 2.1.2, CampaignMediaExecution, zaloRuntimeService.sendMessage, cổng Desktop, lõi engine v2, hàm DB như production sau V732) với
// máy Zalo giả có tiêm lỗi; thêm ảnh (tải ảnh lên / gửi ảnh có chú thích), PDF, 3 video, chỉ video, công tắc zalo.media_send ngẫu nhiên.
// Đếm mỗi người nhận nhận được mấy chữ / mấy tệp rồi kiểm các bất biến (không gửi trùng, không báo thành công khi chưa đủ, tối đa 2 lần gửi
// tệp, công tắc tắt thì phần đó không chạy, câu "giao một phần" đúng loại tệp và đúng thứ đã tới). Mã thoát 1 khi vi phạm.
// Không gọi Zalo thật, không chạm DB thật.
// CHAT_REPO=<có node_modules/pg> LC_ALL=C node scripts/zalo-video-fuzz/send-sim.cjs [--seed 1] [--targets 30] [--config random|<tên>]
//   [--faults random|stress|video|none] [--switches random|''|<JSON>] [--out <tệp.json>]
'use strict'
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const APP = path.join(__dirname, '../..')
if (!process.versions.electron) {
  const electron = require(path.join(APP, 'node_modules/electron'))
  const r = spawnSync(electron, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  process.exit(r.status ?? 1)
}
const { pathToFileURL } = require('node:url')
const ts = require(path.join(APP, 'node_modules/typescript'))
const { build } = require(path.join(APP, 'node_modules/esbuild'))

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const ROOT = path.resolve(arg('root', APP))
const LABEL = arg('label', path.basename(ROOT))
const SEED = Number(arg('seed', 1))
const TARGETS = Number(arg('targets', 30))
const CONFIG_ARG = arg('config', 'random')
const FAULTS_ARG = arg('faults', 'random')
const FENCE_MS = Number(arg('fence', 1500))
const PORT = Number(arg('port', 56000 + (SEED % 1000)))
const OUT = arg('out', '')
// Dòng công tắc `zalo.media_send` (V10) mà DB giả trả cho cổng Desktop; bỏ trống = thiếu dòng (mọi phần bật).
const SWITCHES_ARG = arg('switches', 'random')

// ---------- RNG ----------
let rngState = SEED * 2654435761 >>> 0
const rnd = () => { rngState ^= rngState << 13; rngState >>>= 0; rngState ^= rngState >>> 17; rngState ^= rngState << 5; rngState >>>= 0; return rngState / 4294967296 }
const pick = (table) => { let x = rnd(); for (const [name, p] of table) { if ((x -= p) < 0) return name } return 'ok' }
const FAULT_TABLES = {
  none: { chunk: [], fileDone: [], send: [], text127: 0 },
  // Cố ý cao hơn thực tế để đi qua mọi nhánh.
  stress: {
    chunk: [['reset_before', 0.03], ['lost_after', 0.02], ['http_5xx', 0.04]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.06], ['late', 0.03]],
    send: [['reset_before', 0.03], ['lost_after', 0.03], ['zalo_error', 0.03], ['hang_delivered', 0.02], ['hang_not', 0.02]],
    text127: 0.2
  },
  // Chỉ các lỗi đã thấy trên production ở bước video: tới sớm / không tới / kết nối nghe đóng / mạng đứt lúc tải lên.
  video: {
    chunk: [['reset_before', 0.05], ['lost_after', 0.03], ['http_5xx', 0.05]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.08], ['late', 0.04]],
    send: [], text127: 0.3
  }
}
// Kiểu tin: tệp gửi kèm và có chữ hay không. Ảnh đi photo_original (không chờ file_done), video mp4 / tệp khác đi asyncfile (chờ file_done).
const CONFIGS = {
  one_video_text: { files: ['clip1.mp4'], text: true },
  two_videos_text: { files: ['clip1.mp4', 'clip2.mp4'], text: true },
  three_videos_text: { files: ['clip1.mp4', 'clip2.mp4', 'clip3.mp4'], text: true },
  video_only: { files: ['clip1.mp4'], text: false },
  two_videos_only: { files: ['clip1.mp4', 'clip2.mp4'], text: false },
  video_pdf_text: { files: ['clip1.mp4', 'doc1.pdf'], text: true },
  image_video_text: { files: ['pic1.jpg', 'clip1.mp4'], text: true },
  pdf_text: { files: ['doc1.pdf'], text: true },
  image_text: { files: ['pic1.jpg'], text: true },
  two_images_text: { files: ['pic1.jpg', 'pic2.png'], text: true },
  image_only: { files: ['pic1.jpg'], text: false },
  // Đuôi viết hoa / gif / mov / jfif (có trong dữ liệu thật): zca-js chỉ cho jpg/jpeg/png/webp viết thường làm chú thích (V6A).
  upper_image_text: { files: ['PIC1.JPG'], text: true },
  upper_png_text: { files: ['pic1.PNG'], text: true },
  gif_text: { files: ['anim1.gif'], text: true },
  upper_gif_text: { files: ['ANIM1.GIF'], text: true },
  mov_text: { files: ['CLIP1.MOV'], text: true },
  jfif_text: { files: ['pic1.jfif'], text: true },
  upper_image_video_text: { files: ['PIC1.JPG', 'clip1.mp4'], text: true },
  gif_image_text: { files: ['anim1.gif', 'pic1.jpg'], text: true },
  // Tên tệp trên máy có "#" sau đuôi: zca-js đọc đuôi "png#1" nên tải như tệp thường và chờ file_done.
  hash_png_text: { files: ['pic1.png#1'], text: true }
}
const SWITCH_CHOICES = ['', '', '{"retryInPlace":false}', '{"earlyFileDone":false}', '{"listenerCloseCut":false}', '{"resendText":false}',
  '{"retryInPlace":false,"earlyFileDone":false,"listenerCloseCut":false,"resendText":false}', '{"retryInPlace":true}', 'không phải JSON']
const CONFIG = CONFIG_ARG === 'random' ? Object.keys(CONFIGS)[Math.floor(rnd() * Object.keys(CONFIGS).length)] : CONFIG_ARG
const FAULTS = FAULTS_ARG === 'random' ? ['stress', 'video', 'video', 'none'][Math.floor(rnd() * 4)] : FAULTS_ARG
const SWITCHES = SWITCHES_ARG === 'random' ? SWITCH_CHOICES[Math.floor(rnd() * SWITCH_CHOICES.length)] : SWITCHES_ARG
if (!CONFIGS[CONFIG]) throw new Error('config?')
const FT = FAULT_TABLES[FAULTS]
if (!FT) throw new Error('faults?')
// Công tắc hiệu lực theo quy tắc của phương án (đọc không được / thiếu khoá = bật, chỉ false mới tắt).
const SW = (() => { const on = { retryInPlace: true, earlyFileDone: true, listenerCloseCut: true, resendText: true }
  try { const v = JSON.parse(SWITCHES); if (v && typeof v === 'object' && !Array.isArray(v)) for (const k of Object.keys(on)) if (v[k] === false) on[k] = false } catch {}
  return on })()

const sleep = ms => new Promise(r => setTimeout(r, ms))
const ECONN = (url) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', errno: -104 }) })
const abortable = (signal, ms) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
  const t = ms == null ? null : setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { if (t) clearTimeout(t); reject(signal.reason ?? new DOMException('aborted', 'AbortError')) }, { once: true })
})

async function bundle(entry, outfile, plugins = []) {
  await build({ entryPoints: [path.join(ROOT, entry)], outfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', plugins })
  delete require.cache[outfile]
  return require(outfile)
}

const STUBS = {
  'zca-js': `module.exports = { ZaloApiError: globalThis.__sim.ZaloApiError, ThreadType: globalThis.__sim.ThreadType }`,
  electron: `module.exports = { app: { getPath: () => globalThis.__engineTest.userData } }`,
  supabaseClient: `module.exports = { getSupabaseClient: () => globalThis.__engineTest.client }`,
  errorPolicyRepository: `module.exports = { getZaloErrorPolicyByCode: async () => null }`,
  campaignRepository: `module.exports = {
    checkZaloMessageOptOut: async () => ({ isOptedOut: false, matchedBy: null }),
    prepareZaloMessageOptOut: async () => ({ id: '0b5d2f8e-1c2a-4d3b-8e4f-5a6b7c8d9e0f', isOptedOut: false }),
    updateCampaignInputData: (...a) => globalThis.__engineTest.updateInput(...a) }`,
  zaloCampaignEngagement: `module.exports = { campaignEngagementEnabled: () => false,
    beginCampaignEngagementSend: () => ({ revision: '', sentAt: '' }), abandonCampaignEngagementSend: () => {},
    stageCampaignEngagementSource: () => {}, recordCampaignEngagementDetail: () => {} }`
}

function harness(file, name, methods, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const cls = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === name)
  const body = methods.map(m => {
    const node = cls.members.find(n => ts.isMethodDeclaration(n) && n.name.getText(source) === m)
    if (!node) throw new Error(m)
    return node.getText(source)
  }).join('\n')
  const code = ts.transpileModule(`class Harness { ${body} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(globals), code + '; return Harness')(...Object.values(globals))
}

// Hàm / hằng cấp module của một tệp TS (bản thật), trả về theo tên.
function topLevel(file, names, env = {}) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const parts = names.map(name => {
    const node = source.statements.find(n => (ts.isFunctionDeclaration(n) && n.name?.text === name)
      || (ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(source) === name)))
    if (!node) throw new Error('Không thấy ' + name + ' trong ' + file)
    return node.getText(source)
  })
  const code = ts.transpileModule(parts.join('\n') + `\nreturn { ${names.join(', ')} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(env), code)(...Object.values(env))
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `videosim-${LABEL.slice(0, 12)}-`))
  const sdk = pathToFileURL(path.join(APP, 'node_modules/zca-js/dist') + path.sep)
  const zca = await import(new URL('index.js', sdk))
  const { createContext } = await import(new URL('context.js', sdk))
  const { uploadAttachmentFactory } = await import(new URL('apis/uploadAttachment.js', sdk))
  const { sendMessageFactory } = await import(new URL('apis/sendMessage.js', sdk))
  const { encodeAES, decodeAES } = await import(new URL('utils.js', sdk))
  globalThis.__sim = { ZaloApiError: zca.ZaloApiError, ThreadType: zca.ThreadType }

  const media = await bundle('src/main/services/campaignMediaExecution.ts', path.join(work, 'media.cjs'))
  const preCall = await bundle('src/main/services/zaloPreCallError.ts', path.join(work, 'precall.cjs'))
  const mediaSource = await bundle('src/main/services/campaignMediaSource.ts', path.join(work, 'media-source.cjs'), [{ name: 'electron', setup(p) {
    p.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'fixture' }))
    p.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: STUBS.electron, loader: 'js' }))
  } }])
  // Ảnh đuôi viết hoa đi bằng bản chép đuôi chữ thường (zaloSendablePath, anh chốt 07/12/2026): ghi bản chép nào là tệp gốc nào để đếm
  // người nhận đã có gì theo tên tệp gốc (bản bundle gọi fs.copyFileSync qua đối tượng module nên thay được ở đây).
  const copyAlias = new Map()
  const realCopyFileSync = fs.copyFileSync
  fs.copyFileSync = (src, dest, ...rest) => {
    const done = realCopyFileSync(src, dest, ...rest)
    copyAlias.set(path.basename(String(dest)), path.basename(String(src)))
    return done
  }
  const { mod } = { mod: await bundle('src/main/engineAdapters/desktopEngineRunner.ts', path.join(work, 'runner.cjs'), [{ name: 'sim', setup(p) {
    p.onResolve({ filter: /^better-sqlite3$/ }, () => ({ path: require.resolve('better-sqlite3', { paths: [APP] }), external: true }))
    p.onResolve({ filter: /^(zca-js|electron)$|(supabaseClient|errorPolicyRepository|campaignRepository|services\/zaloCampaignEngagement)$/ }, a =>
      ({ path: a.path === 'zca-js' || a.path === 'electron' ? a.path : a.path.split('/').pop(), namespace: 'fixture' }))
    p.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ contents: STUBS[a.path], loader: 'js' }))
    // Bộ chạy Desktop dùng đồng hồ thật: rút 6 phút chờ gửi lại phần chữ còn 300 ms.
    p.onLoad({ filter: /campaign-engine\/src\/zalo\/media\.ts$/ }, a => {
      const source = fs.readFileSync(a.path, 'utf8')
      if (!source.includes('ZALO_TEXT_RESEND_WAIT_MS = 360_000')) throw new Error('Không thấy ZALO_TEXT_RESEND_WAIT_MS')
      return { contents: source.replace('ZALO_TEXT_RESEND_WAIT_MS = 360_000', 'ZALO_TEXT_RESEND_WAIT_MS = 300'), loader: 'ts' }
    })
  } }]) }

  // ---------- Zalo giả ----------
  const secretKey = Buffer.alloc(16, 7).toString('base64')
  const deliveries = new Map() // uid -> { text: [], files: [] }
  const deliver = (uid, kind, what) => { if (kind === 'files') what = copyAlias.get(what) ?? what
    if (!deliveries.has(uid)) deliveries.set(uid, { text: [], files: [], order: [], captions: 0 })
    const d = deliveries.get(uid); d[kind].push(what); d.order.push(kind) }
  const stats = { requests: 0, fault: {}, fileDoneMode: {}, earlyEmitted: 0, lostWhileClosed: 0, lateEmitted: 0, waitMismatch: 0 }
  // Quyết định "chờ Zalo báo tải xong" của app theo tên tệp zca-js nhận (path.basename), để so với việc zca-js có đăng ký chờ file_done.
  const appWaits = new Map()
  const countFault = k => { stats.fault[k] = (stats.fault[k] ?? 0) + 1 }
  const uploads = new Map(), files = new Map()
  let nextFileId = 1000
  let listenerOpen = true
  let currentExecution = () => null
  const ctx = createContext()
  Object.assign(ctx, { secretKey, uid: 'own-uid', imei: 'sim-imei', userAgent: 'sim', language: 'vi', settings: { features: { sharefile: {
    max_file: 50, max_size_share_file_v3: 100, restricted_ext_file: [], chunk_size_file: 1024 } } } })
  ctx.options.imageMetadataGetter = async (filePath) => ({ size: fs.statSync(filePath).size, width: 64, height: 64 })
  const photos = new Map()
  let nextPhotoId = 5000
  const reply = data => new Response(JSON.stringify({ error_code: 0, data: encodeAES(secretKey, JSON.stringify({ error_code: 0, data })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  const replyError = (code, message) => new Response(JSON.stringify({ error_code: 0, data: encodeAES(secretKey, JSON.stringify({ error_code: code, error_message: message })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  // Máy chủ tệp (hoặc proxy của khách) trả HTTP 5xx cho yêu cầu tải lên: zca-js ném "Request failed with status code N", chưa có gì tới khách.
  const http5xx = () => new Response('<html>error</html>', { status: [500, 502, 503, 504][Math.floor(rnd() * 4)] })
  const textRequests = new Map(), refused127 = new Map() // uid -> số yêu cầu gửi chữ / số lần 127
  // Listener giả: đúng listen.js:217-226 (gọi hàm chờ nếu có, xoá khoá, phát upload_attachment).
  const emitFileDone = (fileId) => {
    const f = files.get(fileId)
    if (!listenerOpen) { stats.lostWhileClosed++; return }
    const data = { fileUrl: `https://f.zalo.me/v/${fileId}`, fileId: Number(fileId) }
    const cb = ctx.uploadCallbacks.get(String(fileId))
    if (cb) cb(data)
    ctx.uploadCallbacks.delete(String(fileId))
    // Bản thử: runtime nghe upload_attachment rồi chuyển cho hàng rào (V2). Bản hiện tại không có hàm này.
    currentExecution()?.recordFileDone?.(data)
    if (f) f.fileDoneEmitted = true
  }
  const closeListener = () => {
    if (!listenerOpen) return
    listenerOpen = false
    // Bản thử: runtime báo cho hàng rào (V3). Bản hiện tại không có hàm này.
    currentExecution()?.noteListenerClosed?.()
  }
  const zaloFetch = async (input, init = {}) => {
    stats.requests++
    const url = new URL(String(input))
    const signal = init.signal
    const q = url.searchParams
    await abortable(signal, 2 + Math.floor(rnd() * 15))
    if (/\/photo_original\/upload$/.test(url.pathname)) {
      const params = JSON.parse(decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('photo_chunk_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before') throw ECONN(url)
      const photoId = String(++nextPhotoId)
      photos.set(photoId, { toid: params.toid, fileName: params.fileName })
      if (fault === 'lost_after') throw ECONN(url)
      return reply({ photoId, normalUrl: `https://p.zalo.me/${photoId}`, hdUrl: `https://p.zalo.me/${photoId}`, thumbUrl: `https://p.zalo.me/t/${photoId}`,
        finished: 1, chunkId: params.chunkId, clientFileId: params.clientId })
    }
    if (/\/asyncfile\/upload$/.test(url.pathname)) {
      const params = JSON.parse(decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('chunk_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before') throw ECONN(url)
      const key = `${params.toid}:${params.clientId}:${params.fileName}`
      const up = uploads.get(key) ?? { received: new Set(), total: params.totalChunk, toid: params.toid, fileName: params.fileName }
      uploads.set(key, up)
      up.received.add(params.chunkId)
      let fileId = '-1'
      let mode = 'none'
      if (up.received.size === up.total && !up.fileId) {
        up.fileId = String(++nextFileId); fileId = up.fileId
        files.set(fileId, { toid: up.toid, fileName: up.fileName })
        // Tệp đi đường tải tệp (video / tệp thường) thì zca-js đăng ký chờ file_done; app nói không cần chờ (không mở kết nối nghe, hạn
        // gửi ảnh 90 giây) là lệch. (Không móc vào uploadCallbacks.set được: hàng rào media thay hàm set và gọi thẳng Map.prototype.set.)
        if (appWaits.get(up.fileName) === false) stats.waitMismatch++
        mode = pick(FT.fileDone); stats.fileDoneMode[mode] = (stats.fileDoneMode[mode] ?? 0) + 1
        if (mode === 'early') { stats.earlyEmitted++; setTimeout(() => emitFileDone(fileId), 1) }
        else if (mode === 'never') { /* Zalo không gửi file_done */ }
        else if (mode === 'listener_close') setTimeout(closeListener, 20)
        else if (mode === 'late') setTimeout(() => { stats.lateEmitted++; emitFileDone(fileId) }, FENCE_MS + 300)
        else setTimeout(() => emitFileDone(fileId), 30 + Math.floor(rnd() * 40))
      }
      if (fault === 'lost_after') throw ECONN(url)
      // file_done tới sớm: trả lời HTTP về muộn hơn sự kiện.
      if (mode === 'early') await abortable(signal, 25)
      return reply({ fileId, chunkId: params.chunkId, finished: fileId !== '-1' ? 1 : 0, clientFileId: params.clientId })
    }
    // gif (zca-js: đuôi đúng "gif" viết thường): upthumb (tải ảnh thu nhỏ) rồi gửi gif một lệnh, không chờ file_done.
    if (/\/message\/upthumb$/.test(url.pathname)) {
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('upthumb_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before') throw ECONN(url)
      if (fault === 'lost_after') throw ECONN(url)
      return reply({ url: `https://thumb.zalo.me/${++nextPhotoId}` })
    }
    if (/\/message\/gif$/.test(url.pathname)) {
      const params = JSON.parse(decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.send); if (fault !== 'ok') countFault('gif_' + fault)
      if (fault === 'reset_before') throw ECONN(url)
      if (fault === 'zalo_error') return replyError(122, 'Không thể nhận tin nhắn từ bạn.')
      if (fault === 'hang_not') { await abortable(signal, null); throw new Error('unreachable') }
      if (!params.thumb) return replyError(114, 'Tham số không hợp lệ')
      deliver(params.toid, 'files', params.fileName)
      if (String(params.msg ?? '').trim()) deliver(params.toid, 'text', params.msg)
      stats.gifSent = (stats.gifSent ?? 0) + 1
      if (fault === 'lost_after') throw ECONN(url)
      if (fault === 'hang_delivered') { await abortable(signal, null); throw new Error('unreachable') }
      return reply({ msgId: String(Date.now()) + Math.floor(rnd() * 1000) })
    }
    const isSend = /\/message\/sms$/.test(url.pathname) || /\/asyncfile\/msg$/.test(url.pathname) || /\/photo_original\/send$/.test(url.pathname)
    if (isSend) {
      const body = new URLSearchParams(String(init.body ?? ''))
      const raw = body.get('params') ?? q.get('params')
      const params = JSON.parse(decodeAES(secretKey, raw))
      const isPhoto = /photo_original/.test(url.pathname)
      const isFile = /asyncfile/.test(url.pathname) || isPhoto
      // Zalo từ chối tin chữ gửi quá nhanh tới người lạ (127, đã trả lời nên chữ chắc chắn chưa tới): lõi chờ rồi gửi lại riêng phần chữ một lần.
      if (!isFile) {
        const attempts = (textRequests.get(params.toid) ?? 0) + 1
        textRequests.set(params.toid, attempts)
        if (rnd() < FT.text127) { countFault('text_127'); refused127.set(params.toid, attempts); return replyError(127, 'Không thể gửi tin nhắn') }
      }
      const fault = pick(FT.send); if (fault !== 'ok') countFault((isFile ? 'file_' : 'text_') + fault)
      if (fault === 'reset_before') throw ECONN(url)
      if (fault === 'zalo_error') return replyError(122, 'Không thể nhận tin nhắn từ bạn.')
      if (fault === 'hang_not') { await abortable(signal, null); throw new Error('unreachable') }
      if (isPhoto) {
        const photo = photos.get(String(params.photoId))
        if (!photo) return replyError(114, 'Tham số không hợp lệ')
        deliver(params.toid, 'files', photo.fileName)
        if (String(params.desc ?? '').trim()) { deliver(params.toid, 'text', params.desc); deliveries.get(params.toid).captions++ }
      } else if (isFile) {
        if (!files.get(String(params.fileId))) return replyError(114, 'Tham số không hợp lệ')
        deliver(params.toid, 'files', params.fileName)
      } else deliver(params.toid, 'text', params.message)
      if (fault === 'lost_after') throw ECONN(url)
      if (fault === 'hang_delivered') { await abortable(signal, null); throw new Error('unreachable') }
      return reply({ msgId: String(Date.now()) + Math.floor(rnd() * 1000) })
    }
    throw new Error('Yêu cầu lạ tới Zalo giả: ' + url.pathname)
  }
  ctx.options.polyfill = zaloFetch
  const api = { getContext: () => ctx, zpwServiceMap: { file: ['https://tt-files-wpa.chat.zalo.me'], chat: ['https://tt-chat-wpa.chat.zalo.me'],
    group: ['https://tt-group-wpa.chat.zalo.me'] } }
  api.uploadAttachment = uploadAttachmentFactory(ctx, api)
  api.sendMessage = sendMessageFactory(ctx, api)

  // ---------- zaloRuntimeService thật (các hàm gửi + hàm cấp module quyết định chờ file_done) ----------
  const moduleFns = topLevel('src/main/services/zaloRuntimeService.ts',
    ['ZALO_PHOTO_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK', 'requiresZaloUploadCallback'], { pathExtname: path.extname })
  const Runtime = harness('src/main/services/zaloRuntimeService.ts', 'ZaloRuntimeService',
    ['sendMessageToUser', 'sendMessage', 'sendMessageWithZca', 'getCampaignMediaExecution'],
    { ...zca, ...media, ...preCall, zaloSendablePath: mediaSource.zaloSendablePath,
      cleanupCampaignMediaTempFiles: mediaSource.cleanupCampaignMediaTempFiles,
      requiresZaloUploadCallback: source => {
        const waits = moduleFns.requiresZaloUploadCallback(source)
        appWaits.set(path.basename(String(source || '').trim()), waits)
        return waits
      }, isZaloWebSupportedAttachment: () => true,
      ZALO_FILE_MESSAGE_SEND_TIMEOUT_MS: FENCE_MS, ZALO_MESSAGE_SEND_TIMEOUT_MS: FENCE_MS, ZALO_LISTENER_REFRESH_AFTER_MS: 1800000 })
  const runtime = Object.assign(new Runtime(), {
    campaignMediaExecutions: new WeakMap(), ensureApi: async () => api, apiCache: { get: () => ({ api }) },
    supabase: { getAccountForZaloRuntime: async () => ({ flatformType: 'zalo' }) },
    // Mở lại kết nối nghe trước mỗi lần gửi tệp (ensureZaloListenerReady thật mở lại khi đã đóng).
    ensureZaloListenerReady: async () => { listenerOpen = true },
    getErrorMessage: e => String(e?.message ?? e),
    withTimeout: (promise, ms, message) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))])
  })
  currentExecution = () => runtime.campaignMediaExecutions.get(api) ?? null

  // ---------- DB thử như production ----------
  process.env.SCENARIO_V687 = '1'; process.env.SCENARIO_V698 = '1'; process.env.SCENARIO_V732 = process.env.SCENARIO_V732 ?? '1'; process.env.SCENARIO_V769 = process.env.SCENARIO_V769 ?? '1'
  const { startCluster } = require(path.join(APP, 'scripts/fixtures/campaign-outcome-engine/pg-fixture.cjs'))
  const { bootstrap } = require(path.join(APP, 'scripts/engine-v2-scenarios/bootstrap.cjs'))
  const { connect, stop } = startCluster({ port: PORT, label: `videosim-${LABEL.slice(0, 12)}-`, timeoutMs: 1800000 })
  const db = await connect()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'videosim-userdata-'))
  const notes = []
  try {
    await bootstrap(db, notes)
    const switchRows = SWITCHES ? [{ key: 'zalo.media_send', value: SWITCHES, is_active: true }] : []
    const client = { from() {
      const query = { select: () => query, eq: () => query, in: () => query, abortSignal: async () => ({ data: switchRows, error: null }) }
      return query
    }, rpc(name, args) {
      const run = (async () => {
        const params = [], parts = []
        for (const [key, value] of Object.entries(args)) {
          const json = value !== null && typeof value === 'object'
          params.push(json ? JSON.stringify(value) : value); parts.push(`${key} => $${params.length}${json ? '::jsonb' : ''}`)
        }
        try { const r = await db.query(`SELECT public.${name}(${parts.join(', ')}) AS r`, params); return { data: r.rows[0].r, error: null, status: 200 } }
        catch (e) { return { data: null, error: { message: e.message, code: e.code }, status: 400 } }
      })()
      return { abortSignal: () => run }
    } }
    globalThis.__engineTest = { userData, client,
      updateInput: async (id, u) => { await db.query(`UPDATE public.auto_campaign_input_data SET name = coalesce($2, name), uid = $3 WHERE id = $1`, [id, u.name ?? null, u.uid]) } }

    // Tệp thật trên máy: video / PDF 3 mảnh 1 KB (tải song song), ảnh 1 mảnh.
    const images = CONFIGS[CONFIG].files.map((name, i) => { const f = path.join(work, name)
      fs.writeFileSync(f, Buffer.alloc(/\.(jpe?g|png|gif)$/i.test(name) ? 700 : 2600, i + 1)); return f })
    const content = CONFIGS[CONFIG].text ? 'Chào #{FULL_NAME}, mời xem video' : ''
    const account = 910001, campaign = 910002, staff = 8001, org = 650
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org', false) ON CONFLICT (id) DO NOTHING`, [org])
    await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo QR', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, false)`, [account, staff, org])
    const extra = { enableMessage: true, imageOption: 'all', actionLimits: { dailyLimit: 10000, rateLimitCount: 10000, rateLimitMinutes: 65, sleepBetweenActions: 0 } }
    await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Video', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [campaign, account, staff, org, content, JSON.stringify(extra), JSON.stringify(images)]).catch(async () => {
        await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings)
          OVERRIDING SYSTEM VALUE VALUES ($1, 'Video', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, $5, $6::jsonb)`,
          [campaign, account, staff, org, content, JSON.stringify(extra)])
      })
    const phones = Array.from({ length: TARGETS }, (_, i) => `09330${String(i).padStart(5, '0')}`)
    const ids = {}
    let nextId = 920000
    for (const phone of phones) {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
        VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, `Khách ${phone.slice(-3)}`, phone])
      ids[phone] = id
    }
    const accountObj = { id: account, name: 'Zalo QR', flatformType: 'zalo', isZaloServer: false, accountGroupSettings: { sleepBetweenActions: 0 } }
    const campaignObj = { id: campaign, name: 'Video', actionId: 'zalo_message_phone', accountId: account, staffId: staff, content, extraSettings: extra,
      images, dataTargetSourceMode: 'direct', note: null }
    const hybrid = {
      findUserByPhoneOnce: async (accountId, phone) => ({ uid: `uid-${phone}`, displayName: `Khách ${phone.slice(-3)}`, originalName: `Khách ${phone.slice(-3)}`,
        globalId: `g-${phone}`, gender: 0, raw: {} }),
      sendMessageToUser: (...a) => runtime.sendMessageToUser(...a),
      getCachedOwnUid: () => 'own-uid'
    }
    const lines = []
    const host = {
      zaloRuntime: () => hybrid, staffId: () => staff, engineEnabled: () => true, zaloRuntimeBlocked: () => false, acceptingWork: () => true,
      logProgress: async (c, text) => { lines.push(text) }, broadcastCampaign: async () => {}, broadcastAccounts: () => {},
      isPauseRequested: () => false, completeReleasedPause: async () => {}, saveContact: async () => {}, saveResolvedProfile: async () => {},
      saveJoinedGroup: async () => {}, businessNow: async () => new Date('2026-12-12T03:00:00Z'), findDataSourceWaitNote: async () => null,
      noteCampaignWait: async (c, note) => { lines.push(`⚠️ Chưa thể chạy chiến dịch: ${note}`) }
    }
    if (process.env.SIM_TRACE === '1') host.logProgress = async (c, text) => { lines.push(text); console.error('LINE', text) }
    const runner = new mod.DesktopEngineRunner(host)
    if (!runner.support(accountObj, campaignObj).ok) throw new Error('runner không nhận chiến dịch: ' + JSON.stringify(runner.support(accountObj, campaignObj)))
    let pauses = 0, rounds = 0
    const started = Date.now()
    for (; rounds < 80; rounds++) {
      await runner.run(accountObj, campaignObj)
      if (process.env.SIM_TRACE === '1') {
        const o = (await db.query(`SELECT action_code, error_code, phase, signal FROM public.auto_engine_outcomes ORDER BY created_at DESC LIMIT 2`)).rows
        console.error('OUTCOME', JSON.stringify(o))
      }
      const c = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]
      if (c.status === 'hoàn thành') break
      if (c.status === 'tạm dừng') {
        pauses++
        lines.push(`[sim] khách bấm Tiếp tục sau khi chiến dịch tạm dừng: ${c.note}`)
        await db.query(`UPDATE public.auto_campaigns SET status = 'chờ xử lý', note = NULL WHERE id = $1`, [campaign])
      }
      await db.query(`UPDATE public.auto_accounts SET status = 'chờ xử lý' WHERE id = $1 AND status <> 'chờ xử lý'`, [account])
      await db.query(`SELECT public.aka_agent_scenario_time_passes($1::bigint[])`, [[account]])
      await db.query(`UPDATE public.auto_campaigns SET schedule = now() - interval '1 second' WHERE id = $1 AND schedule > now()`, [campaign])
    }
    await sleep(FENCE_MS + 500) // file_done muộn (late) phải không gây gửi thêm
    const finalCampaign = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]

    // ---------- Đối chiếu ----------
    const expectFiles = images.map(f => path.basename(f))
    const rows = []
    for (const phone of phones) {
      const uid = `uid-${phone}`
      const got = deliveries.get(uid) ?? { text: [], files: [] }
      const textN = got.text.length
      const fileCounts = Object.fromEntries(expectFiles.map(f => [f, got.files.filter(x => x === f).length]))
      const dup = textN > 1 || Object.values(fileCounts).some(n => n > 1)
      const haveText = textN >= 1 || !CONFIGS[CONFIG].text, haveAllFiles = Object.values(fileCounts).every(n => n >= 1), haveAnyFile = Object.values(fileCounts).some(n => n >= 1)
      const truth = haveText && haveAllFiles ? 'đủ' : (textN >= 1 || haveAnyFile) ? 'một phần' : 'không có gì'
      const input = (await db.query(`SELECT status, note FROM public.auto_campaign_input_data WHERE id = $1`, [ids[phone]])).rows[0]
      const det = (await db.query(`SELECT status, error_code, log FROM public.auto_campaign_details WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [ids[phone]])).rows
      const outcomes = (await db.query(`SELECT error_code, phase, delivery_state FROM public.auto_engine_outcomes WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY created_at, target_run_id`, [ids[phone]])).rows
      const last = det.at(-1)
      const app = input.status !== 'hoàn thành' ? `chưa xong (${input.status})` : !last ? 'đóng, không có dòng' : last.status === 'thành công' ? 'thành công' : `thất bại ${last.error_code}`
      rows.push({ phone, truth, dup, textN, fileCounts, app, lastCode: last?.error_code ?? null, attempts: outcomes.length + (last?.status === 'thành công' ? 0 : 0), codes: outcomes.map(o => o.error_code || 'ok').join('>'), log: last?.log ?? null })
    }
    const sum = {}
    const inc = k => { sum[k] = (sum[k] ?? 0) + 1 }
    for (const r of rows) inc(`${r.truth} | app: ${r.app}`)
    const dups = rows.filter(r => r.dup)
    const lostOan = rows.filter(r => r.truth === 'không có gì' && /^thất bại err_engine_unknown_delivery/.test(r.app))
    const wrongSuccess = rows.filter(r => r.truth !== 'đủ' && r.app === 'thành công')
    // Bản ghi kỹ thuật `media` (V7) của mọi lượt: dòng lịch sử và tín hiệu của kết quả lỗi.
    const mediaRecords = [
      ...(await db.query(`SELECT data->'media' AS m FROM public.auto_campaign_details WHERE campaign_id = $1 AND data ? 'media'`, [campaign])).rows.map(r => r.m),
      ...(await db.query(`SELECT signal->'media' AS m FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND signal ? 'media'`, [campaign])).rows.map(r => r.m)
    ]
    const result = { label: LABEL, seed: SEED, config: CONFIG, faults: FAULTS, switches: SWITCHES, targets: TARGETS, rounds, pauses, seconds: Math.round((Date.now() - started) / 1000),
      campaign: finalCampaign, duplicates: dups.length, lostUnknownNothingDelivered: lostOan.length, successButIncomplete: wrongSuccess.length,
      summary: sum, retriesInPlace: lines.filter(l => l.startsWith('⚠️ Zalo chưa nhận xong')).length,
      textResends: [...textRequests.values()].filter(n => n === 2).length,
      earlyFileDone: { emittedEarly: stats.earlyEmitted, used: mediaRecords.reduce((n, m) => n + (Number(m?.earlyFileDone) || 0), 0) },
      mediaRecords: { total: mediaRecords.length, withPath: mediaRecords.filter(m => /(clip|doc|pic)\d\.|\/|\\/.test(JSON.stringify(m?.files ?? []))).length,
        attemptsOver2: mediaRecords.filter(m => Number(m?.attempts) > 2).length,
        attempts2: mediaRecords.filter(m => m?.attempts === 2).length, listenerClosed: mediaRecords.filter(m => m?.listenerClosed === true).length,
        firstAttempt: mediaRecords.reduce((acc, m) => { const k = m?.firstAttempt?.reason; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}),
        retrySkipped: mediaRecords.reduce((acc, m) => { const k = m?.retrySkipped; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}) },
      lostWhileListenerClosed: stats.lostWhileClosed, injected: stats.fault, fileDoneModes: stats.fileDoneMode,
      dupRows: dups.map(r => ({ phone: r.phone, textN: r.textN, files: r.fileCounts, codes: r.codes })),
      sampleLines: [...new Set(lines.filter(l => /⚠️|❌|UNK01|NET01|một phần|sim/.test(l)))].slice(0, 25), notes: notes.filter(n => /V687|V698|V732|V769/.test(n)) }
    // ---------- Bất biến ----------
    const violations = []
    const v = (kind, detail) => violations.push({ kind, ...detail })
    const noSendFaults = FT.send.length === 0
    // Nhãn theo luật lõi (zaloMediaKind): video = mp4/mov/..., ảnh = jpg/jpeg/png/webp/gif (không phân biệt hoa thường), còn lại tệp.
    const kindOf = f => /\.(mp4|mov|m4v|avi|mkv|webm|3gp|wmv|flv|mpe?g)$/i.test(f) ? 'video' : /\.(jpe?g|png|webp|gif)$/i.test(f) ? 'image' : 'file'
    const kinds = expectFiles.map(kindOf)
    const label = kinds.includes('video') ? 'video' : kinds.includes('file') ? 'tệp' : 'ảnh'
    for (const r of rows) {
      if (r.dup) v('gửi trùng', { phone: r.phone, textN: r.textN, files: r.fileCounts, codes: r.codes })
      if (r.app === 'thành công' && r.truth !== 'đủ') v('báo thành công khi chưa đủ', { phone: r.phone, truth: r.truth })
      if (noSendFaults && r.truth === 'đủ' && r.app !== 'thành công') v('đã tới đủ mà không báo thành công', { phone: r.phone, app: r.app, codes: r.codes })
      if (FAULTS === 'none' && r.app !== 'thành công') v('không lỗi mà không thành công', { phone: r.phone, app: r.app, codes: r.codes })
      const m = /^Người nhận đã nhận (ảnh|video|tệp) nhưng chưa nhận được chữ\./.exec(r.log ?? '')
      if (m) {
        if (m[1] !== label) v('câu giao một phần sai loại tệp', { phone: r.phone, said: m[1], label })
        if (!Object.values(r.fileCounts).every(n => n >= 1)) v('câu nói đã nhận tệp mà tệp chưa tới', { phone: r.phone, files: r.fileCounts })
        if (r.textN >= 1 && r.lastCode !== 'err_engine_unknown_delivery') v('câu nói chưa nhận chữ mà chữ đã tới', { phone: r.phone, code: r.lastCode })
      }
      if (/^Đã gửi file nhưng|^Đã gửi nội dung nhưng/.test(r.log ?? '')) v('câu cũ trên lõi mới', { phone: r.phone, log: r.log })
    }
    if (FAULTS === 'video' && lostOan.length) v('không gửi được gì mà ghi không rõ (UNK01)', { n: lostOan.length })
    if (result.mediaRecords.withPath) v('bản ghi media có đường dẫn tệp', { n: result.mediaRecords.withPath })
    if (result.mediaRecords.attemptsOver2) v('gửi tệp quá 2 lần một lượt', { n: result.mediaRecords.attemptsOver2 })
    if (!SW.retryInPlace && (result.retriesInPlace || result.mediaRecords.attempts2)) v('tắt thử lại mà vẫn thử lại', { n: result.retriesInPlace })
    if (!SW.earlyFileDone && result.earlyFileDone.used) v('tắt giữ file_done sớm mà vẫn dùng', { n: result.earlyFileDone.used })
    if (!SW.listenerCloseCut && (result.mediaRecords.firstAttempt.listener_closed || result.mediaRecords.listenerClosed))
      v('tắt cắt khi kết nối nghe đóng mà vẫn cắt', { first: result.mediaRecords.firstAttempt })
    // Tin chỉ có tệp không chờ file_done theo zca-js (jpg/jpeg/png/webp mọi hoa thường, gif viết thường) thì hàng rào không có gì để thử lại.
    const noFileDone = f => /\.(jpe?g|png|webp)$/i.test(f) || /\.gif$/.test(f)
    if (expectFiles.every(noFileDone) && (result.retriesInPlace || result.mediaRecords.attempts2)) v('tin chỉ có ảnh mà thử lại tại chỗ', {})
    if (stats.waitMismatch) v('app không chờ tải xong mà zca-js chờ file_done', { n: stats.waitMismatch })
    // Gửi lại riêng phần chữ sau 127: tối đa một lần, chỉ khi lần trước đúng là 127, không bao giờ khi tắt công tắc.
    for (const r of rows) {
      const uid = `uid-${r.phone}`, asked = textRequests.get(uid) ?? 0, refused = refused127.get(uid) ?? 0
      if (asked > (SW.resendText ? 2 : 1)) v('gửi phần chữ quá số lần cho phép', { phone: r.phone, asked, codes: r.codes })
      if (asked === 2 && refused === 0) v('gửi lại phần chữ khi không có 127', { phone: r.phone, codes: r.codes })
      if (SW.resendText && refused === 1 && asked === 1) v('bị 127 một lần mà không gửi lại phần chữ', { phone: r.phone, app: r.app, codes: r.codes })
      if (FT.text127 && noSendFaults && asked >= 1 && refused < asked && r.app !== 'thành công') v('chữ gửi lại đã tới mà không báo thành công', { phone: r.phone, app: r.app, codes: r.codes })
    }
    // V6A: 1 tệp zca-js không cho làm chú thích + chữ: chữ chỉ được gửi sau khi tệp đã tới (tệp trước, chữ sau), không bao giờ chữ trước.
    if (CONFIGS[CONFIG].text && expectFiles.length === 1 && !/\.(jpe?g|png|webp)$/.test(expectFiles[0])) {
      for (const r of rows) {
        const order = deliveries.get(`uid-${r.phone}`)?.order ?? []
        const firstText = order.indexOf('text'), firstFile = order.indexOf('files')
        if (firstText >= 0 && (firstFile < 0 || firstText < firstFile))
          v('1 tệp không làm chú thích được: chữ tới trước tệp', { phone: r.phone, order: order.join('>'), codes: r.codes })
      }
    }
    // Một ảnh jpg / jpeg / png / webp (mọi hoa thường, anh chốt 07/12/2026) kèm chữ: chữ là chú thích của ảnh (một tin), không thành tin chữ riêng.
    if (CONFIGS[CONFIG].text && expectFiles.length === 1 && /\.(jpe?g|png|webp)$/i.test(expectFiles[0])) {
      for (const r of rows) {
        const got = deliveries.get(`uid-${r.phone}`)
        if (got && got.text.length > got.captions) v('1 ảnh kèm chữ: chữ thành tin riêng (hai tin)', { phone: r.phone, text: got.text.length, captions: got.captions })
      }
    }
    result.violations = violations
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...result, rows }, null, 2))
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = violations.length ? 1 : 0
  } finally {
    await db.end().catch(() => {})
    stop()
    fs.rmSync(work, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
}
main().catch(e => { console.error(e); process.exit(1) })

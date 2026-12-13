// Bộ thử lặp gửi tệp Zalo trên Fly (đợt 1 của docs/ZALO_VIDEO_SEND_PLAN.md, mục 9.1): đi trọn đường lệnh như production, bằng code
// thật của ChatApi: FlyEngineRunner + createFlyZaloPort + lõi engine (worker) → lệnh qua "Chat Core" giả (đúng luật lưu lỗi của
// campaignActionDispatcher / campaignActionRepository.markFailed / CampaignCommandClient.readTerminal) → runtime: kết nối thật
// connectZcaServerRuntime (zca-js bản vá của ChatApi, hàng rào CampaignMediaExecution, bộ nhớ đệm tệp, tải tệp từ kho) và đoạn hàng rào
// của AccountSupervisor (campaignMediaRunOptions / withCampaignMediaStats / ZaloRuntimeCommandTimeoutError chép bằng AST từ mã thật),
// lỗi đổi qua commandErrorCode / commandErrorDetail thật của runtimeBridge. Máy Zalo giả + kho tệp giả có tiêm lỗi; DB thử như production
// (bootstrap của bộ kịch bản, tới V732). Đếm mỗi người nhận nhận được gì rồi kiểm bất biến như send-sim (không gửi trùng, không báo thành
// công khi chưa đủ, chưa gửi gì thì không ghi UNK01 ở bộ lỗi video, công tắc tắt thì phần đó không chạy, tối đa 2 lần gửi tệp...).
// Không gọi Zalo thật, không chạm DB thật.
// CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/zalo-video-fuzz/fly-sim.cjs [--seed 1] [--targets 25] [--config random|<tên>]
//   [--faults random|stress|video|none] [--switches random|''|<JSON>] [--out <tệp.json>]
'use strict'
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { pathToFileURL } = require('node:url')

const APP = path.join(__dirname, '../..')
const CHAT = path.resolve(process.env.CHAT_REPO || path.join(APP, '../akaagentchatapi'))
const ts = require(path.join(APP, 'node_modules/typescript'))
const { build } = require(path.join(APP, 'node_modules/esbuild'))

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const SEED = Number(arg('seed', 1))
const TARGETS = Number(arg('targets', 25))
const CONFIG_ARG = arg('config', 'random')
const FAULTS_ARG = arg('faults', 'random')
const FENCE_MS = Number(arg('fence', 1500))
const PORT = Number(arg('port', 57000 + (SEED % 900)))
const OUT = arg('out', '')
const SWITCHES_ARG = arg('switches', 'random')
const POOL = arg('pool', '')

// ---------- RNG ----------
let rngState = (SEED * 2654435761 + 97) >>> 0 || 1
const rnd = () => { rngState ^= rngState << 13; rngState >>>= 0; rngState ^= rngState >>> 17; rngState ^= rngState << 5; rngState >>>= 0; return rngState / 4294967296 }
const pick = (table) => { let x = rnd(); for (const [name, p] of table) { if ((x -= p) < 0) return name } return 'ok' }
const FAULT_TABLES = {
  none: { cdn: [], chunk: [], fileDone: [], send: [], core: [], recovery: 0, text127: 0 },
  // Cố ý cao hơn thực tế để đi qua mọi nhánh, gồm các lỗi chỉ Fly có: kho tệp lỗi, Chat Core mất kết quả / runtime chưa sẵn sàng,
  // sổ khôi phục lệnh đầy (hết hạn hàng rào thành lỗi hết giờ của runtime).
  stress: {
    cdn: [['reset', 0.03], ['http500', 0.02]],
    chunk: [['reset_before', 0.03], ['lost_after', 0.02], ['http_5xx', 0.04]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.06], ['late', 0.03]],
    send: [['reset_before', 0.03], ['lost_after', 0.03], ['zalo_error', 0.03], ['hang_delivered', 0.02], ['hang_not', 0.02]],
    core: [['unavailable', 0.02], ['lost', 0.02]],
    recovery: 0.2, text127: 0.2
  },
  // Chỉ các lỗi đã thấy trên production ở bước video.
  video: {
    cdn: [],
    chunk: [['reset_before', 0.05], ['lost_after', 0.03], ['http_5xx', 0.05]],
    fileDone: [['early', 0.15], ['never', 0.05], ['listener_close', 0.08], ['late', 0.04]],
    send: [], core: [], recovery: 0, text127: 0.3
  }
}
// Kiểu tin như send-sim, tệp là URL trên kho (Zalo Server chỉ gửi được tệp có cloud URL). Có thêm vài dạng chỉ Fly gặp: URL không đuôi
// (đuôi theo content-type ở runtime, worker không biết), URL có ?query, mục dạng object có tên khác đuôi URL.
const CDN = 'https://cdn.sim.test/m/'
const CONFIGS = {
  one_video_text: { files: ['clip1.mp4'], text: true },
  two_videos_text: { files: ['clip1.mp4', 'clip2.mp4'], text: true },
  video_only: { files: ['clip1.mp4'], text: false },
  video_pdf_text: { files: ['clip1.mp4', 'doc1.pdf'], text: true },
  image_video_text: { files: ['pic1.jpg', 'clip1.mp4'], text: true },
  pdf_text: { files: ['doc1.pdf'], text: true },
  image_text: { files: ['pic1.jpg'], text: true },
  two_images_text: { files: ['pic1.jpg', 'pic2.png'], text: true },
  image_only: { files: ['pic1.jpg'], text: false },
  upper_image_text: { files: ['PIC1.JPG'], text: true },
  gif_text: { files: ['anim1.gif'], text: true },
  upper_gif_text: { files: ['ANIM1.GIF'], text: true },
  mov_text: { files: ['CLIP1.MOV'], text: true },
  hash_png_text: { files: ['pic1.png#1'], text: true },
  query_video_text: { files: ['clip1.mp4?v=2'], text: true },
  noext_video_text: { files: [{ url: 'clipnoext', mime: 'video/mp4' }], text: true },
  noext_image_text: { files: [{ url: 'picnoext', mime: 'image/jpeg' }], text: true },
  object_name_text: { files: [{ url: 'pic3.jpg', name: 'Ảnh sản phẩm.JPG' }], text: true },
  object_video_name_text: { files: [{ url: 'clip3.mp4', name: 'Video giới thiệu' }], text: true }
}
const SWITCH_CHOICES = ['', '', '{"retryInPlace":false}', '{"earlyFileDone":false}', '{"listenerCloseCut":false}', '{"resendText":false}',
  '{"retryInPlace":false,"earlyFileDone":false,"listenerCloseCut":false,"resendText":false}', '{"retryInPlace":true}', 'không phải JSON']
// --pool: danh sách tệp của một chiến dịch Zalo Server thật (mẫu chỉ đọc production), đôi khi cố ý làm lệch: bỏ đuôi URL, viết hoa đuôi,
// thêm ?query / #, đổi tên hiển thị khác đuôi, chen một video. Mỗi mục: { url: tên trên kho, mime, name }.
function poolConfig() {
  const pool = JSON.parse(fs.readFileSync(POOL, 'utf8')).filter(r => r.sv && Array.isArray(r.img) && r.img.some(i => i && i.cloudUrl))
  const r = pool[Math.floor(rnd() * pool.length)]
  const real = r.img.filter(i => i && typeof i.cloudUrl === 'string').slice(0, 1 + Math.floor(rnd() * 4))
  const files = real.map((i, n) => {
    let base = decodeURIComponent(new URL(i.cloudUrl).pathname.split('/').pop() || `f${n}`).replace(/[#?%]/g, '_').slice(-80)
    let name = typeof i.name === 'string' && i.name ? i.name : undefined
    const mime = typeof i.mimeType === 'string' && i.mimeType ? i.mimeType : undefined
    const roll = rnd()
    if (roll < 0.08) base = base.replace(/\.[a-z0-9]+$/i, '') // URL không đuôi, runtime theo content-type
    else if (roll < 0.14) base = base.replace(/\.([a-z0-9]+)$/i, (_, e) => '.' + e.toUpperCase())
    else if (roll < 0.2) base = base + '?v=' + n
    if (rnd() < 0.08 && name) name = name.replace(/\.[a-z0-9]+$/i, '') + pickOne(['.JPG', '.mp4', '', '.png'])
    return { url: base, mime, ...(name ? { name } : {}) }
  })
  if (rnd() < 0.35) files.splice(Math.floor(rnd() * (files.length + 1)), 0, pickOne([{ url: 'clipr.mp4', mime: 'video/mp4' }, { url: 'CLIPR.MOV', mime: 'video/quicktime' },
    { url: 'clipnoextr', mime: 'video/mp4', name: 'Video khách' }, { url: 'docr.pdf', mime: 'application/pdf' }]))
  return { files, text: rnd() < 0.85, source: r.id }
}
const pickOne = list => list[Math.floor(rnd() * list.length)]
if (POOL && CONFIG_ARG === 'random' && rnd() < 0.6) CONFIGS.pool = poolConfig()
const CONFIG = CONFIGS.pool ? 'pool' : CONFIG_ARG === 'random' ? Object.keys(CONFIGS)[Math.floor(rnd() * Object.keys(CONFIGS).length)] : CONFIG_ARG
const FAULTS = FAULTS_ARG === 'random' ? ['stress', 'video', 'video', 'none'][Math.floor(rnd() * 4)] : FAULTS_ARG
const SWITCHES = SWITCHES_ARG === 'random' ? SWITCH_CHOICES[Math.floor(rnd() * SWITCH_CHOICES.length)] : SWITCHES_ARG
if (!CONFIGS[CONFIG]) throw new Error('config?')
const FT = FAULT_TABLES[FAULTS]
if (!FT) throw new Error('faults?')
const SW = (() => { const on = { retryInPlace: true, earlyFileDone: true, listenerCloseCut: true, resendText: true }
  try { const v = JSON.parse(SWITCHES); if (v && typeof v === 'object' && !Array.isArray(v)) for (const k of Object.keys(on)) if (v[k] === false) on[k] = false } catch {}
  return on })()

const sleep = ms => new Promise(r => setTimeout(r, ms))
const ECONN = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', errno: -104 }) })
const abortable = (signal, ms) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
  const t = ms == null ? null : setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { if (t) clearTimeout(t); reject(signal.reason ?? new DOMException('aborted', 'AbortError')) }, { once: true })
})

// Hàm / lớp cấp module (không export) của một tệp TS thật, trả về theo tên.
function topLevel(file, names, env = {}) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const parts = names.map(name => {
    const node = source.statements.find(n => ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name?.text === name)
      || (ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(source) === name)))
    if (!node) throw new Error('Không thấy ' + name + ' trong ' + file)
    return node.getText(source)
  })
  const code = ts.transpileModule(parts.join('\n') + `\nreturn { ${names.join(', ')} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(env), code)(...Object.values(env))
}

async function bundleChat(work) {
  const zcaDist = path.join(CHAT, 'node_modules/zca-js/dist')
  const stub = `export * from ${JSON.stringify(path.join(zcaDist, 'index.js'))};
export class Zalo { constructor(options) { this.options = options } async login() { return globalThis.__flysim.makeApi(this.options) } }`
  const entry = `
export { FlyEngineRunner } from ${JSON.stringify(path.join(CHAT, 'apps/system-worker/src/campaignEngine/flyEngineRunner.ts'))};
export { CampaignCommandError } from ${JSON.stringify(path.join(CHAT, 'apps/system-worker/src/campaignCommandClient.ts'))};
export { commandErrorCode, commandErrorDetail } from ${JSON.stringify(path.join(CHAT, 'apps/zalo-server-runtime/src/runtimeBridge.ts'))};
export { CampaignEngineRepository } from '@aka-agent-chat/database';
export { connectZcaServerRuntime, attachCampaignMediaStats } from '@aka-agent-chat/zalo-zca-adapter';
export * as protocol from '@aka-agent-chat/runtime-protocol';
export { Kysely, PostgresDialect } from 'kysely';
export { createContext } from ${JSON.stringify(path.join(zcaDist, 'context.js'))};
export { uploadAttachmentFactory } from ${JSON.stringify(path.join(zcaDist, 'apis/uploadAttachment.js'))};
export { sendMessageFactory } from ${JSON.stringify(path.join(zcaDist, 'apis/sendMessage.js'))};
export { encodeAES, decodeAES } from ${JSON.stringify(path.join(zcaDist, 'utils.js'))};
export { ZaloApiError, ThreadType } from ${JSON.stringify(path.join(zcaDist, 'index.js'))};
`
  const outfile = path.join(work, 'fly.mjs')
  await build({
    stdin: { contents: entry, resolveDir: CHAT, loader: 'ts' }, outfile, bundle: true, platform: 'node', format: 'esm', target: 'node20',
    logLevel: 'error', external: ['pg-native', 'bufferutil', 'utf-8-validate', 'pg-cloudflare'],
    banner: { js: `import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);` },
    plugins: [{ name: 'flysim', setup(p) {
      p.onResolve({ filter: /^@aka-agent-chat\/[a-z-]+$/ }, a => ({ path: path.join(CHAT, 'packages', a.path.split('/')[1], 'src/index.ts') }))
      p.onResolve({ filter: /^zca-js$/ }, () => ({ path: 'zca-js-stub', namespace: 'flysim' }))
      p.onLoad({ filter: /.*/, namespace: 'flysim' }, () => ({ contents: stub, loader: 'js', resolveDir: CHAT }))
    } }]
  })
  return import(pathToFileURL(outfile).href)
}

// Ảnh hợp lệ tối thiểu theo loại (runtime đọc kích thước ảnh trước khi gửi).
function imageBytes(kind) {
  if (kind === 'png') {
    const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
    b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(64, 16); b.writeUInt32BE(48, 20); b[24] = 8; b[25] = 2; return Buffer.concat([b, Buffer.alloc(600, 3)])
  }
  if (kind === 'gif') { const b = Buffer.alloc(13); b.write('GIF89a', 0); b.writeUInt16LE(64, 6); b.writeUInt16LE(48, 8); return Buffer.concat([b, Buffer.alloc(600, 4)]) }
  // JPEG: SOI + SOF0 (cao 48, rộng 64)
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03]), Buffer.alloc(600, 5)])
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'flysim-'))
  const M = await bundleChat(work)
  const P = M.protocol
  const supervisorFile = path.join(CHAT, 'apps/zalo-server-runtime/src/accountSupervisor.ts')
  // MUTATING_COMMAND_TYPES lấy theo mã thật (lệnh đổi trạng thái Zalo: hết giờ là không rõ kết quả).
  const sup = topLevel(supervisorFile, ['MUTATING_COMMAND_TYPES', 'campaignMediaRunOptions', 'withCampaignMediaStats', 'ZaloRuntimeCommandTimeoutError'],
    { ZaloCampaignMediaFenceSchema: P.ZaloCampaignMediaFenceSchema, CAMPAIGN_MEDIA_STATS_RESULT_KEY: P.CAMPAIGN_MEDIA_STATS_RESULT_KEY })

  // ---------- Kho tệp + Zalo giả ----------
  const secretKey = Buffer.alloc(16, 7).toString('base64')
  const deliveries = new Map()
  const deliver = (uid, kind, what, ident = null) => { if (!deliveries.has(uid)) deliveries.set(uid, { text: [], files: [], fileIds: [], order: [] })
    const d = deliveries.get(uid); d[kind].push(what); if (kind === 'files') d.fileIds.push(ident); d.order.push(kind) }
  // Mỗi tệp trên kho mang dấu riêng "SIMF<chỉ số>#" để nhận ra đúng tệp nào tới (mẫu thật có nhiều tệp cùng tên "image.png").
  const tagOf = body => { const s = Buffer.isBuffer(body) ? body.toString('latin1') : body instanceof Uint8Array ? Buffer.from(body).toString('latin1') : String(body ?? '')
    const m = /SIMF(\d+)#/.exec(s); return m ? Number(m[1]) : null }
  const stats = { requests: 0, fault: {}, fileDoneMode: {}, earlyEmitted: 0, lostWhileClosed: 0, lateEmitted: 0, cdnGets: 0 }
  const countFault = k => { stats.fault[k] = (stats.fault[k] ?? 0) + 1 }
  const uploads = new Map(), files = new Map(), photos = new Map()
  let nextFileId = 1000, nextPhotoId = 5000
  let ctx = null, listener = null, listenerOpen = true
  const reply = data => new Response(JSON.stringify({ error_code: 0, data: M.encodeAES(secretKey, JSON.stringify({ error_code: 0, data })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  const replyError = (code, message) => new Response(JSON.stringify({ error_code: 0, data: M.encodeAES(secretKey, JSON.stringify({ error_code: code, error_message: message })) }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  // Máy chủ tệp (hoặc proxy của khách) trả HTTP 5xx cho yêu cầu tải lên: chưa có gì tới khách.
  const http5xx = () => new Response('<html>error</html>', { status: [500, 502, 503, 504][Math.floor(rnd() * 4)] })
  const textRequests = new Map(), refused127 = new Map() // uid -> số yêu cầu gửi chữ / số lần 127
  // Như listen.js của zca-js: gọi hàm chờ nếu có, xoá khoá, rồi phát upload_attachment (runtime nghe để giữ file_done sớm, V2).
  const emitFileDone = (fileId) => {
    if (!listenerOpen) { stats.lostWhileClosed++; return }
    const data = { fileUrl: `https://f.zalo.me/v/${fileId}`, fileId: Number(fileId) }
    const cb = ctx.uploadCallbacks.get(String(fileId))
    if (cb) cb(data)
    ctx.uploadCallbacks.delete(String(fileId))
    listener.emit('upload_attachment', data)
  }
  // Kết nối nghe rớt (1006) rồi zca-js tự nối lại sau một lúc: file_done trong lúc đó bị mất.
  const closeListener = () => {
    if (!listenerOpen) return
    listenerOpen = false
    listener.emit('disconnected', 1006, 'sim')
    setTimeout(() => { listenerOpen = true; listener.emit('connected') }, 200)
  }
  const cdnFiles = new Map() // tên trên URL -> { data, mime }
  const fakeFetch = async (input, init = {}) => {
    stats.requests++
    const url = new URL(String(input instanceof Request ? input.url : input))
    const signal = init.signal
    await abortable(signal, 2 + Math.floor(rnd() * 15))
    if (url.host === 'cdn.sim.test') {
      stats.cdnGets++
      const fault = pick(FT.cdn); if (fault !== 'ok') countFault('cdn_' + fault)
      if (fault === 'reset') throw ECONN()
      if (fault === 'http500') return new Response('err', { status: 500 })
      const f = cdnFiles.get(decodeURIComponent(url.pathname.split('/').pop()))
      if (!f) return new Response('nf', { status: 404 })
      return new Response(f.data, { status: 200, headers: f.mime ? { 'content-type': f.mime } : {} })
    }
    const q = url.searchParams
    if (/\/photo_original\/upload$/.test(url.pathname)) {
      const params = JSON.parse(M.decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('photo_chunk_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before') throw ECONN()
      const photoId = String(++nextPhotoId)
      photos.set(photoId, { toid: params.toid, fileName: params.fileName, ident: tagOf(init.body) })
      if (fault === 'lost_after') throw ECONN()
      return reply({ photoId, normalUrl: `https://p.zalo.me/${photoId}`, hdUrl: `https://p.zalo.me/${photoId}`, thumbUrl: `https://p.zalo.me/t/${photoId}`,
        finished: 1, chunkId: params.chunkId, clientFileId: params.clientId })
    }
    if (/\/asyncfile\/upload$/.test(url.pathname)) {
      const params = JSON.parse(M.decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('chunk_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before') throw ECONN()
      const key = `${params.toid}:${params.clientId}:${params.fileName}`
      const up = uploads.get(key) ?? { received: new Set(), total: params.totalChunk, toid: params.toid, fileName: params.fileName, ident: null }
      uploads.set(key, up)
      up.ident ??= tagOf(init.body)
      up.received.add(params.chunkId)
      let fileId = '-1', mode = 'none'
      if (up.received.size === up.total && !up.fileId) {
        up.fileId = String(++nextFileId); fileId = up.fileId
        files.set(fileId, { toid: up.toid, fileName: up.fileName, ident: up.ident })
        mode = pick(FT.fileDone); stats.fileDoneMode[mode] = (stats.fileDoneMode[mode] ?? 0) + 1
        if (mode === 'early') { stats.earlyEmitted++; setTimeout(() => emitFileDone(fileId), 1) }
        else if (mode === 'never') { /* Zalo không gửi file_done */ }
        else if (mode === 'listener_close') setTimeout(closeListener, 20)
        else if (mode === 'late') setTimeout(() => { stats.lateEmitted++; emitFileDone(fileId) }, FENCE_MS + 300)
        else setTimeout(() => emitFileDone(fileId), 30 + Math.floor(rnd() * 40))
      }
      if (fault === 'lost_after') throw ECONN()
      if (mode === 'early') await abortable(signal, 25)
      return reply({ fileId, chunkId: params.chunkId, finished: fileId !== '-1' ? 1 : 0, clientFileId: params.clientId })
    }
    if (/\/message\/upthumb$/.test(url.pathname)) {
      const fault = pick(FT.chunk); if (fault !== 'ok') countFault('upthumb_' + fault)
      if (fault === 'http_5xx') return http5xx()
      if (fault === 'reset_before' || fault === 'lost_after') throw ECONN()
      return reply({ url: `https://thumb.zalo.me/${++nextPhotoId}` })
    }
    if (/\/message\/gif$/.test(url.pathname)) {
      const params = JSON.parse(M.decodeAES(secretKey, q.get('params')))
      const fault = pick(FT.send); if (fault !== 'ok') countFault('gif_' + fault)
      if (fault === 'reset_before') throw ECONN()
      if (fault === 'zalo_error') return replyError(122, 'Không thể nhận tin nhắn từ bạn.')
      if (fault === 'hang_not') { await abortable(signal, null); throw new Error('unreachable') }
      if (!params.thumb) return replyError(114, 'Tham số không hợp lệ')
      deliver(params.toid, 'files', params.fileName, tagOf(init.body))
      if (String(params.msg ?? '').trim()) deliver(params.toid, 'text', params.msg)
      if (fault === 'lost_after') throw ECONN()
      if (fault === 'hang_delivered') { await abortable(signal, null); throw new Error('unreachable') }
      return reply({ msgId: String(Date.now()) + Math.floor(rnd() * 1000) })
    }
    const isSend = /\/message\/sms$/.test(url.pathname) || /\/asyncfile\/msg$/.test(url.pathname) || /\/photo_original\/send$/.test(url.pathname)
    if (isSend) {
      const body = new URLSearchParams(String(init.body ?? ''))
      const params = JSON.parse(M.decodeAES(secretKey, body.get('params') ?? q.get('params')))
      const isPhoto = /photo_original/.test(url.pathname)
      const isFile = /asyncfile/.test(url.pathname) || isPhoto
      // Zalo từ chối tin chữ gửi quá nhanh tới người lạ (127, đã trả lời nên chữ chắc chắn chưa tới): lõi chờ rồi gửi lại riêng phần chữ một lần.
      if (!isFile) {
        const attempts = (textRequests.get(params.toid) ?? 0) + 1
        textRequests.set(params.toid, attempts)
        if (rnd() < FT.text127) { countFault('text_127'); refused127.set(params.toid, attempts); return replyError(127, 'Không thể gửi tin nhắn') }
      }
      const fault = pick(FT.send); if (fault !== 'ok') countFault((isFile ? 'file_' : 'text_') + fault)
      if (fault === 'reset_before') throw ECONN()
      if (fault === 'zalo_error') return replyError(122, 'Không thể nhận tin nhắn từ bạn.')
      if (fault === 'hang_not') { await abortable(signal, null); throw new Error('unreachable') }
      if (isPhoto) {
        const photo = photos.get(String(params.photoId))
        if (!photo) return replyError(114, 'Tham số không hợp lệ')
        deliver(params.toid, 'files', photo.fileName, photo.ident)
        if (String(params.desc ?? '').trim()) deliver(params.toid, 'text', params.desc)
      } else if (isFile) {
        const fileRec = files.get(String(params.fileId))
        if (!fileRec) return replyError(114, 'Tham số không hợp lệ')
        deliver(params.toid, 'files', params.fileName, fileRec.ident)
      } else deliver(params.toid, 'text', params.message)
      if (fault === 'lost_after') throw ECONN()
      if (fault === 'hang_delivered') { await abortable(signal, null); throw new Error('unreachable') }
      return reply({ msgId: String(Date.now()) + Math.floor(rnd() * 1000) })
    }
    throw new Error('Yêu cầu lạ tới Zalo giả: ' + url.pathname)
  }
  // Hàng rào media thật dùng globalThis.fetch làm fetch bên dưới (không qua proxy).
  globalThis.fetch = fakeFetch
  const { EventEmitter } = require('node:events')
  globalThis.__flysim = { makeApi: (options) => {
    ctx = M.createContext()
    Object.assign(ctx, { secretKey, uid: 'own-uid', imei: 'sim-imei', userAgent: 'sim', language: 'vi', settings: { features: { sharefile: {
      max_file: 50, max_size_share_file_v3: 100, restricted_ext_file: [], chunk_size_file: 1024 } } } })
    ctx.options.polyfill = options.polyfill
    listener = Object.assign(new EventEmitter(), { ws: null, start() { listenerOpen = true; this.emit('connected') }, stop() {} })
    const api = { getContext: () => ctx, listener, zpwServiceMap: { file: ['https://tt-files-wpa.chat.zalo.me'], chat: ['https://tt-chat-wpa.chat.zalo.me'],
      group: ['https://tt-group-wpa.chat.zalo.me'] },
      getAllFriends: async () => { throw new Error('sim: không đọc bạn bè') }, getAllGroups: async () => { throw new Error('sim: không đọc nhóm') } }
    api.uploadAttachment = M.uploadAttachmentFactory(ctx, api)
    api.sendMessage = M.sendMessageFactory(ctx, api)
    return api
  } }
  const quiet = new Proxy({}, { get: () => () => {} })
  const connection = await M.connectZcaServerRuntime({ cookie: [], imei: 'sim-imei', userAgent: 'sim' }, quiet)

  // ---------- Runtime: hàng lệnh một tài khoản + hàng rào media như AccountSupervisor ----------
  const COMMAND_MS = FENCE_MS * 2
  let runtimeQueue = Promise.resolve()
  const runtimeRuns = { media: 0, text: 0, prepare: 0, find: 0, recoveryRejected: 0 }
  const runtimeExecute = (command) => {
    const run = runtimeQueue.catch(() => undefined).then(async () => {
      const execute = async () => {
        switch (command.commandType) {
          case 'campaign_find_user': {
            const p = P.ZaloCampaignFindUserCommandPayloadSchema.parse(command.payload)
            runtimeRuns.find++
            return { user: { uid: `uid-${p.phoneNumber}`, display_name: `Khách ${p.phoneNumber.slice(-3)}`, phoneNumber: p.phoneNumber, globalId: `g-${p.phoneNumber}` } }
          }
          case 'send_text': {
            const p = P.ZaloSendTextCommandPayloadSchema.parse(command.payload)
            runtimeRuns.text++
            return connection.sendText(p.message, p.threadId, p.threadType)
          }
          case 'prepare_campaign_media': {
            const p = P.ZaloPrepareCampaignMediaCommandPayloadSchema.parse(command.payload)
            runtimeRuns.prepare++
            return connection.prepareCampaignMedia(p)
          }
          case 'send_campaign_media': {
            const p = P.ZaloSendCampaignMediaCommandPayloadSchema.parse(command.payload)
            runtimeRuns.media++
            return connection.sendCampaignMedia({ files: p.files, ...(p.message === undefined ? {} : { message: p.message }),
              ...(p.mediaCacheKey === undefined ? {} : { mediaCacheKey: p.mediaCacheKey }),
              ...(p.releaseMediaCache === undefined ? {} : { releaseMediaCache: p.releaseMediaCache }) }, p.threadId, p.threadType)
          }
          default: throw new Error('sim: lệnh chưa giả lập ' + command.commandType)
        }
      }
      if (command.commandType === 'send_campaign_media') {
        let mediaStats = null
        try {
          return sup.withCampaignMediaStats(await connection.runCampaignMediaCommand(execute, FENCE_MS,
            sup.campaignMediaRunOptions(command, (s) => { mediaStats = s })), mediaStats)
        } catch (error) {
          M.attachCampaignMediaStats(error, mediaStats)
          if (error?.code === P.CAMPAIGN_MEDIA_TIMEOUT_CODE && rnd() < FT.recovery) {
            runtimeRuns.recoveryRejected++
            const timeoutError = new sup.ZaloRuntimeCommandTimeoutError(command.commandType, FENCE_MS)
            M.attachCampaignMediaStats(timeoutError, mediaStats)
            throw timeoutError
          }
          throw error
        }
      }
      let timer = null
      try {
        return await Promise.race([execute(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new sup.ZaloRuntimeCommandTimeoutError(command.commandType, COMMAND_MS)), COMMAND_MS)
        })])
      } finally { if (timer) clearTimeout(timer) }
    })
    runtimeQueue = run
    // runtimeBridge: kết quả lệnh đi qua dây (JSON) tới Chat Core.
    return run.then(result => JSON.parse(JSON.stringify({ status: 'succeeded', result: result ?? {} })),
      error => JSON.parse(JSON.stringify({ status: 'failed', errorCode: M.commandErrorCode(error), errorMessage: String(error?.message ?? error).slice(0, 2000),
        result: { errorDetail: M.commandErrorDetail(error) } })))
  }
  // ---------- Chat Core + CampaignCommandClient giả (luật lưu lỗi như production) ----------
  const commandLog = []
  const WORKER_MS = FENCE_MS + COMMAND_MS
  const commands = {
    // Như campaignActionRepository.create: cùng khoá (lượt + bước) thì trả lại lệnh đã có, không gửi lại.
    execute: async (input) => {
      const key = `${input.unitToken}:${input.stepKey}`
      if (!idempotent.has(key)) idempotent.set(key, executeOnce(input))
      return idempotent.get(key)
    }
  }
  const idempotent = new Map()
  const executeOnce = async (input) => {
      commandLog.push({ commandType: input.commandType, stepKey: input.stepKey, inputDataId: input.inputDataId, unitToken: input.unitToken })
      const core = pick(FT.core); if (core !== 'ok') countFault('core_' + core)
      if (core === 'unavailable') throw new M.CampaignCommandError('campaign_runtime_unavailable', 'Zalo runtime chưa sẵn sàng; command chưa được gửi.', false)
      let timer = null
      const wire = await Promise.race([runtimeExecute({ commandType: input.commandType, payload: JSON.parse(JSON.stringify(input.payload)) }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), WORKER_MS) })]).finally(() => clearTimeout(timer))
      if (!wire || core === 'lost') throw new M.CampaignCommandError('command_result_unknown', 'Không xác định được kết quả command đã giao cho Zalo runtime.', true)
      if (wire.status === 'succeeded') return wire.result
      const uncertain = wire.errorCode === 'command_result_unknown'
      const failure = P.ZaloCommandFailureResultSchema.safeParse(wire.result)
      const detail = !uncertain && failure.success ? JSON.parse(JSON.stringify({ campaignCommandError: failure.data.errorDetail })).campaignCommandError : null
      if (uncertain) throw new M.CampaignCommandError(wire.errorCode ?? 'command_result_unknown', wire.errorMessage ?? 'Không xác định được kết quả command chiến dịch.', true)
      throw new M.CampaignCommandError(wire.errorCode ?? 'zalo_command_failed', wire.errorMessage ?? 'Zalo từ chối command chiến dịch.', false, detail)
  }

  // ---------- DB thử như production ----------
  process.env.SCENARIO_V687 = '1'; process.env.SCENARIO_V698 = '1'; process.env.SCENARIO_V732 = process.env.SCENARIO_V732 ?? '1'; process.env.SCENARIO_V769 = process.env.SCENARIO_V769 ?? '1'
  process.env.CHAT_REPO = CHAT
  const { startCluster } = require(path.join(APP, 'scripts/fixtures/campaign-outcome-engine/pg-fixture.cjs'))
  const { bootstrap } = require(path.join(APP, 'scripts/engine-v2-scenarios/bootstrap.cjs'))
  const { temp, connect, stop } = startCluster({ port: PORT, label: 'flysim-', timeoutMs: 1800000 })
  const db = await connect()
  const pg = require(path.join(CHAT, 'node_modules/pg'))
  const pool = new pg.Pool({ host: temp, port: PORT, user: 'postgres', database: 'postgres', max: 4 })
  const notes = []
  try {
    await bootstrap(db, notes)
    const engine = new M.CampaignEngineRepository(new M.Kysely({ dialect: new M.PostgresDialect({ pool }) }))
    const account = 930001, campaign = 930002, staff = 8101, org = 660
    await db.query(`INSERT INTO public.org_organization(id, name, use_new_zalo_runtime) VALUES ($1, 'Org Fly', true)
      ON CONFLICT (id) DO UPDATE SET use_new_zalo_runtime = true`, [org])
    await db.query(`INSERT INTO public.auto_accounts(id, name, flatform_type, login_status, status, is_active, is_delete, staff_id, organization_id, is_zalo_server)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Zalo Server', 'zalo', 'đã đăng nhập', 'chờ xử lý', true, false, $2, $3, true)`, [account, staff, org])
    // Tệp trên kho: video / PDF 3 mảnh 1 KB, ảnh hợp lệ.
    const items = CONFIGS[CONFIG].files.map((f, i) => {
      const spec = typeof f === 'string' ? { url: f } : f
      const urlName = spec.url.split(/[?#]/)[0]
      const ext = (/\.([a-z0-9]+)$/i.exec(urlName)?.[1] ?? '').toLowerCase()
      const imgKind = spec.mime === 'image/png' || ext === 'png' ? 'png' : spec.mime === 'image/gif' || ext === 'gif' ? 'gif'
        : spec.mime?.startsWith('image/') || ['jpg', 'jpeg', 'webp', 'jfif'].includes(ext) ? 'jpg' : null
      cdnFiles.set(urlName, { data: Buffer.concat([imgKind ? imageBytes(imgKind) : Buffer.alloc(2600, i + 1), Buffer.from(`SIMF${i}#`)]), mime: spec.mime ?? null })
      // Mẫu thật: dạng production { name, cloudUrl, mimeType }; cấu hình cố định giữ dạng chuỗi / object không mimeType để phủ dữ liệu cũ.
      if (CONFIG === 'pool') return { cloudUrl: CDN + spec.url, name: spec.name ?? urlName, ...(spec.mime ? { mimeType: spec.mime } : {}) }
      return spec.name ? { cloudUrl: CDN + spec.url, name: spec.name } : CDN + spec.url
    })
    const content = CONFIGS[CONFIG].text ? 'Chào #{FULL_NAME}, mời xem video' : ''
    const extra = { enableMessage: true, imageOption: 'all', actionLimits: { dailyLimit: 10000, rateLimitCount: 10000, rateLimitMinutes: 65, sleepBetweenActions: 0 } }
    await db.query(`INSERT INTO public.auto_campaigns(id, name, action_id, account_id, status, schedule, is_delete, staff_id, organization_id, content, extra_settings, images)
      OVERRIDING SYSTEM VALUE VALUES ($1, 'Video Fly', 'zalo_message_phone', $2, 'chờ xử lý', now() - interval '1 minute', false, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [campaign, account, staff, org, content, JSON.stringify(extra), JSON.stringify(items)])
    const phones = Array.from({ length: TARGETS }, (_, i) => `09440${String(i).padStart(5, '0')}`)
    const ids = {}
    let nextId = 940000
    for (const phone of phones) {
      const id = ++nextId
      await db.query(`INSERT INTO public.auto_campaign_input_data(id, campaign_id, name, phone, status, is_delete) OVERRIDING SYSTEM VALUE
        VALUES ($1, $2, $3, $4, 'chờ xử lý', false)`, [id, campaign, `Khách ${phone.slice(-3)}`, phone])
      ids[phone] = id
    }
    const lines = []
    const missing = new Set()
    const runtime = new Proxy({
      appendLog: async (_c, message) => { lines.push(message); if (process.env.SIM_TRACE === '1') console.error('LINE', message) },
      publishRuntimeState: async () => true, getErrorPolicy: async () => null,
      checkZaloMessageOptOut: async () => ({ isOptedOut: false }), upsertZaloCampaignUserContacts: async () => 1,
      hasLinkedFindDataSource: async () => false, updatePendingUnclaimedCampaignNote: async () => true
    }, { get: (t, k) => k in t ? t[k] : (typeof k === 'string' && k !== 'then' ? (missing.add(k), async () => null) : undefined) })
    // Công tắc như ZaloMediaSendSwitchCache: dòng không đọc được / sai khuôn = bật.
    const switchRow = SWITCHES ? { value: SWITCHES, is_active: true } : null
    const coreMedia = await build({ entryPoints: [path.join(CHAT, 'packages/campaign-engine/src/zalo/media.ts')], bundle: true, write: false,
      platform: 'node', format: 'cjs', logLevel: 'silent' })
    const cm = { exports: {} }
    new Function('module', 'exports', 'require', coreMedia.outputFiles[0].text)(cm, cm.exports, require)
    const switches = cm.exports.parseZaloMediaSendSwitches(switchRow)
    const clock = { now: () => Date.now(), sleep: (ms, signal) => new Promise((resolve) => {
      if (signal?.aborted) return resolve(false)
      if (ms !== 60_000) return resolve(true)
      signal?.addEventListener('abort', () => resolve(false), { once: true })
    }) }
    const runner = new M.FlyEngineRunner({
      // Hạn lệnh của worker như production (ZALO_CAMPAIGN_COMMAND_TIMEOUT_MS 210 giây): lõi dùng nó + hằng tuyệt đối (90 giây chữ, 30 giây
      // dự phòng) để quyết định còn kịp thử lại tại chỗ không; runtime / Chat Core giả vẫn rút ngắn hàng rào (FENCE_MS) cho nhanh.
      engine, runtime, commands, runnerId: 'fly:sim', commandTimeoutMs: Number(arg('workerTimeout', 210000)),
      engagementEnabled: () => false, mediaSendSwitches: () => switches, mediaSendSwitchesReady: async () => {},
      clock, log: (e) => { if (process.env.SIM_TRACE === '1') console.error('TRACE', JSON.stringify(e)) }, onError: (e) => { lines.push('[sim lỗi] ' + String(e?.message ?? e)) }
    })
    await runner.refresh(true)
    const campaignObj = (row) => ({
      campaignId: String(campaign), campaignName: 'Video Fly', actionId: 'zalo_message_phone', accountId: String(account), accountName: 'Zalo Server',
      accountZaloUid: 'own-uid', staffId: String(staff), organizationId: String(org), bindingId: '1', runtimeGeneration: '1', capabilityRevision: 'rev',
      status: row.status, note: row.note, updatedAt: new Date().toISOString(), schedule: new Date().toISOString(), originalSchedule: null,
      scheduleType: 'daily', scheduleEndDate: null, scheduleDays: '', scheduleWeekDays: '', continueNextDay: false, refreshData: false,
      content, images: items, extraSettings: extra, dataTargetSourceMode: null, dailyStopTime: null, sleepBetweenActionsSeconds: 0,
      accountGroupSettings: {}, entitlementDailyLimit: null, actionName: 'Nhắn tin theo SĐT', limitCheckActionCodes: []
    })
    const first = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]
    if (!runner.accepts(campaignObj(first))) throw new Error('FlyEngineRunner không nhận chiến dịch (bộ mới không chạy)')
    let pauses = 0, rounds = 0
    const started = Date.now()
    for (; rounds < 80; rounds++) {
      const row = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]
      await runner.run(campaignObj(row), new AbortController().signal)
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
    await sleep(FENCE_MS + 600)
    await runtimeQueue.catch(() => {})
    const finalCampaign = (await db.query(`SELECT status, note FROM public.auto_campaigns WHERE id = $1`, [campaign])).rows[0]

    // ---------- Đối chiếu ----------
    // Tên zca-js thấy (tên tải lên) theo luật thật của runtime-protocol.
    const expectFiles = items.map(item => { const src = typeof item === 'string' ? item : item.cloudUrl
      const urlName = new URL(src).pathname.split('/').pop()
      const name = typeof item === 'string' ? (item.split('/').pop() || 'media') : item.name
      return P.campaignMediaUploadFileName({ sourceUrl: src, fileName: name }, cdnFiles.get(urlName)?.mime ?? '') })
    const rows = []
    for (const phone of phones) {
      const uid = `uid-${phone}`
      const got = deliveries.get(uid) ?? { text: [], files: [], fileIds: [], order: [] }
      const textN = got.text.length
      // Đếm theo dấu nội dung (tệp cùng tên vẫn tách được); khoá hiển thị thêm [i] khi trùng tên.
      const fileCounts = Object.fromEntries(expectFiles.map((f, i) => [expectFiles.indexOf(f) === expectFiles.lastIndexOf(f) ? f : `${f}[${i}]`,
        got.files.filter((x, j) => x === f && got.fileIds[j] === i).length]))
      const unknownIdent = got.fileIds.some(x => x === null)
      const strayFiles = got.files.filter(x => !expectFiles.includes(x))
      const dup = textN > 1 || Object.values(fileCounts).some(n => n > 1)
      const haveText = textN >= 1 || !CONFIGS[CONFIG].text, haveAllFiles = Object.values(fileCounts).every(n => n >= 1), haveAnyFile = got.files.length > 0
      const truth = haveText && haveAllFiles ? 'đủ' : (textN >= 1 || haveAnyFile) ? 'một phần' : 'không có gì'
      const input = (await db.query(`SELECT status, note FROM public.auto_campaign_input_data WHERE id = $1`, [ids[phone]])).rows[0]
      const det = (await db.query(`SELECT status, error_code, log FROM public.auto_campaign_details WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY id`, [ids[phone]])).rows
      const outcomes = (await db.query(`SELECT error_code, phase FROM public.auto_engine_outcomes WHERE input_data_id = $1 AND action_code = 'zalo_message_stranger' ORDER BY created_at, target_run_id`, [ids[phone]])).rows
      const last = det.at(-1)
      const app = input.status !== 'hoàn thành' ? `chưa xong (${input.status})` : !last ? 'đóng, không có dòng' : last.status === 'thành công' ? 'thành công' : `thất bại ${last.error_code}`
      rows.push({ phone, truth, dup, textN, fileCounts, strayFiles, app, lastCode: last?.error_code ?? null, codes: outcomes.map(o => o.error_code || 'ok').join('>'),
        log: last?.log ?? null, order: got.order.join('>'), unknownIdent })
    }
    const sum = {}
    for (const r of rows) sum[`${r.truth} | app: ${r.app}`] = (sum[`${r.truth} | app: ${r.app}`] ?? 0) + 1
    const dups = rows.filter(r => r.dup)
    const lostOan = rows.filter(r => r.truth === 'không có gì' && /^thất bại err_engine_unknown_delivery/.test(r.app))
    const mediaRecords = [
      ...(await db.query(`SELECT data->'media' AS m FROM public.auto_campaign_details WHERE campaign_id = $1 AND data ? 'media'`, [campaign])).rows.map(r => r.m),
      ...(await db.query(`SELECT signal->'media' AS m FROM public.auto_engine_outcomes WHERE campaign_id = $1 AND signal ? 'media'`, [campaign])).rows.map(r => r.m)
    ]
    const mediaCommands = commandLog.filter(c => c.commandType === 'send_campaign_media')
    const perTargetMedia = mediaCommands.reduce((acc, c) => { acc[c.unitToken] = (acc[c.unitToken] ?? 0) + 1; return acc }, {})
    const result = { seed: SEED, config: CONFIG, source: CONFIGS[CONFIG].source ?? null, files: CONFIGS[CONFIG].files, faults: FAULTS, switches: SWITCHES, targets: TARGETS, rounds, pauses,
      seconds: Math.round((Date.now() - started) / 1000), campaign: finalCampaign, duplicates: dups.length, lostUnknownNothingDelivered: lostOan.length,
      summary: sum, retriesInPlace: lines.filter(l => l.startsWith('⚠️ Zalo chưa nhận xong')).length,
      textResends: [...textRequests.values()].filter(n => n === 2).length,
      earlyFileDone: { emittedEarly: stats.earlyEmitted, used: mediaRecords.reduce((n, m) => n + (Number(m?.earlyFileDone) || 0), 0) },
      mediaRecords: { total: mediaRecords.length, attemptsOver2: mediaRecords.filter(m => Number(m?.attempts) > 2).length,
        attempts2: mediaRecords.filter(m => m?.attempts === 2).length, listenerClosed: mediaRecords.filter(m => m?.listenerClosed === true).length,
        firstAttempt: mediaRecords.reduce((acc, m) => { const k = m?.firstAttempt?.reason; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}),
        retrySkipped: mediaRecords.reduce((acc, m) => { const k = m?.retrySkipped; if (k) acc[k] = (acc[k] ?? 0) + 1; return acc }, {}),
        withPath: mediaRecords.filter(m => /cdn\.sim|https?:|\/|\\/.test(JSON.stringify(m?.files ?? []))).length },
      mediaCommandsMaxPerTarget: Math.max(0, ...Object.values(perTargetMedia)), runtimeRuns,
      lostWhileListenerClosed: stats.lostWhileClosed, injected: stats.fault, fileDoneModes: stats.fileDoneMode, missingRuntimeMethods: [...missing],
      dupRows: dups.map(r => ({ phone: r.phone, textN: r.textN, files: r.fileCounts, codes: r.codes, order: r.order })),
      sampleLines: [...new Set(lines.filter(l => /⚠️|❌|UNK01|NET01|một phần|sim/.test(l)))].slice(0, 25), notes: notes.filter(n => /V687|V698|V732|V769/.test(n)) }
    // ---------- Bất biến ----------
    const violations = []
    const v = (kind, detail) => violations.push({ kind, ...detail })
    const noSendFaults = FT.send.length === 0 && FT.core.length === 0
    const kindOf = f => /\.(mp4|mov|m4v|avi|mkv|webm|3gp|wmv|flv|mpe?g)$/i.test(f) ? 'video' : /\.(jpe?g|png|webp|gif)$/i.test(f) ? 'image' : 'file'
    for (const r of rows) {
      if (r.dup) v('gửi trùng', { phone: r.phone, textN: r.textN, files: r.fileCounts, codes: r.codes, order: r.order })
      if (r.unknownIdent) v('tệp tới mà không nhận ra nội dung', { phone: r.phone })
      if (r.strayFiles.length) v('tệp tới với tên lạ', { phone: r.phone, stray: r.strayFiles, expect: expectFiles })
      if (r.app === 'thành công' && r.truth !== 'đủ') v('báo thành công khi chưa đủ', { phone: r.phone, truth: r.truth, codes: r.codes })
      if (noSendFaults && FT.cdn.length === 0 && r.truth === 'đủ' && r.app !== 'thành công') v('đã tới đủ mà không báo thành công', { phone: r.phone, app: r.app, codes: r.codes })
      if (FAULTS === 'none' && r.app !== 'thành công') v('không lỗi mà không thành công', { phone: r.phone, app: r.app, codes: r.codes })
      const m = /^Người nhận đã nhận (ảnh|video|tệp) nhưng chưa nhận được chữ\./.exec(r.log ?? '')
      if (m) {
        const labelOf = names => { const kinds = names.map(kindOf); return kinds.includes('video') ? 'video' : kinds.includes('file') ? 'tệp' : 'ảnh' }
        // Lõi phân loại theo tên phía worker (không biết content-type): chấp nhận nhãn theo tên worker hoặc theo tên runtime tải lên.
        // Phải đúng loại tệp đã gửi thật (theo tên runtime tải lên). Chỉ nới khi worker không có cách biết: mục không đuôi (cả URL lẫn
        // tên) và không có mimeType thì lõi được nói "tệp".
        const label = labelOf(expectFiles)
        const blind = items.some(item => { const url = typeof item === 'string' ? item : item.cloudUrl
          const urlBase = new URL(url).pathname.split('/').pop(), name = typeof item === 'string' ? '' : (item.name ?? '')
          return !/\.[^./]{1,20}$/.test(urlBase) && !/\.[^./]{1,20}$/.test(name) && !(typeof item === 'object' && item.mimeType) })
        if (m[1] !== label && !(blind && m[1] === 'tệp')) v('câu giao một phần sai loại tệp', { phone: r.phone, said: m[1], label })
        if (!Object.values(r.fileCounts).every(n => n >= 1)) v('câu nói đã nhận tệp mà tệp chưa tới', { phone: r.phone, files: r.fileCounts })
        if (r.textN >= 1 && r.lastCode !== 'err_engine_unknown_delivery') v('câu nói chưa nhận chữ mà chữ đã tới', { phone: r.phone, code: r.lastCode })
      }
      if (/^Đã gửi file nhưng|^Đã gửi nội dung nhưng/.test(r.log ?? '')) v('câu cũ trên lõi mới', { phone: r.phone, log: r.log })
    }
    if (FAULTS === 'video' && lostOan.length) v('không gửi được gì mà ghi không rõ (UNK01)', { n: lostOan.length })
    if (result.mediaRecords.withPath) v('bản ghi media có đường dẫn / URL tệp', { n: result.mediaRecords.withPath })
    if (result.mediaRecords.attemptsOver2 || result.mediaCommandsMaxPerTarget > 2) v('gửi tệp quá 2 lần một data', { rec: result.mediaRecords.attemptsOver2, cmd: result.mediaCommandsMaxPerTarget })
    if (!SW.retryInPlace && (result.retriesInPlace || result.mediaRecords.attempts2)) v('tắt thử lại mà vẫn thử lại', { n: result.retriesInPlace })
    if (!SW.earlyFileDone && result.earlyFileDone.used) v('tắt giữ file_done sớm mà vẫn dùng', { n: result.earlyFileDone.used })
    if (!SW.listenerCloseCut && (result.mediaRecords.firstAttempt.listener_closed || result.mediaRecords.listenerClosed))
      v('tắt cắt khi kết nối nghe đóng mà vẫn cắt', { first: result.mediaRecords.firstAttempt })
    const noFileDone = f => /\.(jpe?g|png|webp)$/i.test(f) || /\.gif$/.test(f)
    if (expectFiles.every(noFileDone) && (result.retriesInPlace || result.mediaRecords.attempts2)) v('tin chỉ có ảnh mà thử lại tại chỗ', {})
    if (missing.size) v('worker gọi hàm runtime chưa giả lập', { names: [...missing] })
    // Gửi lại riêng phần chữ sau 127: tối đa một lần, chỉ khi lần trước đúng là 127, không bao giờ khi tắt công tắc.
    for (const r of rows) {
      const uid = `uid-${r.phone}`, asked = textRequests.get(uid) ?? 0, refused = refused127.get(uid) ?? 0
      if (asked > (SW.resendText ? 2 : 1)) v('gửi phần chữ quá số lần cho phép', { phone: r.phone, asked, codes: r.codes })
      if (asked === 2 && refused === 0) v('gửi lại phần chữ khi không có 127', { phone: r.phone, codes: r.codes })
      if (SW.resendText && refused === 1 && asked === 1) v('bị 127 một lần mà không gửi lại phần chữ', { phone: r.phone, app: r.app, codes: r.codes })
      if (FT.text127 && noSendFaults && asked >= 1 && refused < asked && r.app !== 'thành công') v('chữ gửi lại đã tới mà không báo thành công', { phone: r.phone, app: r.app, codes: r.codes })
    }
    // V6A: 1 tệp zca-js không cho làm chú thích + chữ: chữ không bao giờ tới trước tệp.
    if (CONFIGS[CONFIG].text && expectFiles.length === 1 && !/\.(jpe?g|png|webp)$/.test(expectFiles[0])) {
      for (const r of rows) {
        const order = deliveries.get(`uid-${r.phone}`)?.order ?? []
        const firstText = order.indexOf('text'), firstFile = order.indexOf('files')
        if (firstText >= 0 && (firstFile < 0 || firstText < firstFile)) v('1 tệp không làm chú thích được: chữ tới trước tệp', { phone: r.phone, order: order.join('>'), codes: r.codes })
      }
    }
    result.violations = violations
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...result, rows }, null, 2))
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = violations.length ? 1 : 0
    try { connection.stop() } catch {}
  } finally {
    await pool.end().catch(() => {})
    await db.end().catch(() => {})
    stop()
    fs.rmSync(work, { recursive: true, force: true })
  }
}
main().then(() => setTimeout(() => process.exit(process.exitCode ?? 0), 200)).catch(e => { console.error(e); process.exit(2) })

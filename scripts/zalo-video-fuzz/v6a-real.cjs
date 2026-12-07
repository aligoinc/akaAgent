#!/usr/bin/env node
// V6A trên tên tệp thật (docs/ZALO_VIDEO_SEND_PLAN.md): với từng tệp trong mẫu chiến dịch thật (đường dẫn trên máy khách, URL kho R2),
// dựng đúng tên zca-js sẽ nhận ở từng nơi chạy rồi so quyết định "cho chữ làm chú thích" của lõi (zaloMediaCaptionable) với luật zca-js
// 2.1.2 (canBeDesc: path.extname đúng jpg / jpeg / png / webp, phân biệt hoa thường):
//   - Desktop / App Server: localPath giữ nguyên (Windows: path.win32; Mac: path.posix), trừ ảnh đuôi viết hoa thì đi bằng bản chép
//     `campaign-media-…<đuôi viết thường>` (zaloSendablePath, 07/12/2026; đuôi theo zaloPhotoExtension thật), hoặc tệp tạm
//     `campaign-media-…<đuôi>` với đuôi của getMediaDownloadExtension thật (src/main/services/campaignMediaSource.ts) khi chỉ có cloudUrl;
//   - Fly: tên runtime đưa zca-js (campaignMediaUploadFileName thật của ChatApi, có loại nội dung), so với uploadName worker tính (không
//     có loại nội dung).
// Lõi nói "chú thích được" mà zca-js không (chữ sẽ đi trước tệp) là lỗi; ngược lại (lõi tách chữ dù zca-js cho chú thích) chỉ đếm.
// Cố ý thêm biến thể sai lệch của chính tên thật (đổi hoa thường đuôi, thêm khoảng trắng, bỏ đuôi, ?query, #, đuôi lạ).
// Thêm: Desktop chỉ mở kết nối nghe + hạn 180 giây khi requiresZaloUploadCallback (src/main/services/zaloRuntimeService.ts, hàm thật)
// nói tệp cần chờ Zalo báo "tải xong"; zca-js chờ khi đuôi (path.extname) không phải gif viết thường và (viết thường) không phải
// jpg / jpeg / png / webp. Desktop nói không chờ mà zca-js chờ là lỗi (không có kết nối nghe thì treo tới hạn 90 giây).
// CHAT_REPO=<akaAgentChatApi> node scripts/zalo-video-fuzz/v6a-real.cjs --pool <mẫu.json> [--seed N] [--dump f]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const ts = require('typescript')

const ROOT = path.join(__dirname, '../..')
const CHAT = path.resolve(process.env.CHAT_REPO || path.join(ROOT, '../akaagentchatapi'))
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const POOL = arg('pool', '')
const SEED = Number(arg('seed', 1))
const DUMP = arg('dump', '')
let state = (SEED * 2246822519 + 7) >>> 0 || 1
const rnd = () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pickOne = list => list[Math.floor(rnd() * list.length)]

async function load(entry, plugins = []) {
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node18', logLevel: 'silent', plugins })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

const ZCA = ['jpg', 'jpeg', 'png', 'webp']
// Hàm cấp module thật (không kéo cả zaloRuntimeService vào bundle).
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
// zca-js 2.1.2: gif viết thường đi đường gif (không chờ); còn lại uploadAttachment viết thường đuôi, ảnh không chờ, video / tệp chờ file_done.
const zcaWaitsFileDone = (name, platform) => {
  const ext = platform.extname(name).slice(1)
  if (ext === 'gif') return false
  return !ZCA.includes(ext.toLowerCase())
}
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', pdf: 'application/pdf' }

async function main() {
  if (!POOL) throw new Error('--pool?')
  const engine = await load(path.join(ROOT, 'packages/campaign-engine/src/zalo/media.ts'))
  const source = await load(path.join(ROOT, 'src/main/services/campaignMediaSource.ts'), [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = { app: { getPath: () => "/tmp" } }', loader: 'js' }))
  } }])
  const flyName = await load(path.join(CHAT, 'packages/runtime-protocol/src/campaignMediaFileName.ts'))
  // Hàm thật dùng module path của nền tảng đang chạy app (Windows: win32, Mac: posix), như zca-js trong cùng tiến trình.
  const waitFn = Object.fromEntries(['win32', 'posix'].map(p => [p, topLevel('src/main/services/zaloRuntimeService.ts',
    ['ZALO_PHOTO_EXTENSIONS_WITHOUT_UPLOAD_CALLBACK', 'requiresZaloUploadCallback'], { pathExtname: path[p].extname }).requiresZaloUploadCallback]))
  const pool = JSON.parse(fs.readFileSync(POOL, 'utf8'))
  const items = []
  for (const camp of pool) {
    let imgs = camp.img
    if (typeof imgs === 'string') { try { imgs = JSON.parse(imgs) } catch { imgs = [imgs] } }
    for (const it of Array.isArray(imgs) ? imgs : []) items.push({ camp: camp.id, it })
  }
  // Biến thể sai lệch của tên thật.
  const mutate = value => {
    const s = String(value)
    const m = /\.([A-Za-z0-9]{1,6})$/.exec(s)
    switch (pickOne(['upper', 'lower', 'mixed', 'space', 'noext', 'query', 'odd', 'double', 'hash', 'hashext'])) {
      case 'hash': return m ? s.slice(0, -m[0].length) + '#1' + m[0] : s + '#1'
      case 'hashext': return s + pickOne(['#.mp4', '#.gif', '#x', '?.mp4'])
      case 'upper': return m ? s.slice(0, -m[1].length) + m[1].toUpperCase() : s
      case 'lower': return m ? s.slice(0, -m[1].length) + m[1].toLowerCase() : s
      case 'mixed': return m ? s.slice(0, -m[1].length) + m[1][0].toUpperCase() + m[1].slice(1) : s
      case 'space': return s + ' '
      case 'noext': return m ? s.slice(0, -m[0].length) : s
      case 'query': return s + '?v=1'
      case 'odd': return s + pickOne(['.jfif', '.heic', '.GIF', '.gif', '.mov', '.MP4', '.'])
      default: return s + (m ? '.' + m[1] : '')
    }
  }
  const fails = []
  const tally = { files: 0, desktopLocal: 0, desktopCopied: 0, desktopTemp: 0, fly: 0, splitWhereZcaCaptions: 0, captionable: 0, notCaptionable: 0, mutated: 0,
    waitsWhereZcaDoesNot: 0, waits: 0, noWait: 0 }
  // Desktop: quyết định chờ "tải xong" của app so với zca-js (chiều nguy hiểm: app không chờ mà zca-js chờ).
  const checkWait = (where, ref, platform) => {
    let ours
    try { ours = waitFn[platform === path.win32 ? 'win32' : 'posix'](ref) } catch (error) { fails.push({ kind: 'wait-throw', where, ref, error: String(error) }); return }
    const zca = zcaWaitsFileDone(String(ref).trim(), platform)
    if (!ours && zca) fails.push({ kind: 'không chờ tải xong mà zca-js chờ', where, ref })
    if (ours && !zca) tally.waitsWhereZcaDoesNot++
    tally[ours ? 'waits' : 'noWait']++
  }
  const check = (where, file, zcaName, platform) => {
    let ours
    try { ours = engine.zaloMediaCaptionable(file) } catch (error) { fails.push({ kind: 'throw', where, file, error: String(error) }); return }
    const zca = ZCA.includes(platform.extname(zcaName).slice(1))
    if (ours && !zca) fails.push({ kind: 'chữ đi trước tệp (lõi gộp, zca-js tách)', where, name: file.name, zcaName })
    if (!ours && zca) tally.splitWhereZcaCaptions++
    tally[ours ? 'captionable' : 'notCaptionable']++
  }
  for (const { camp, it } of items) {
    for (const variant of [0, 1, 2]) {
      const mutated = variant > 0
      const local = typeof it === 'string' ? it : String(it?.localPath ?? '')
      const cloud = typeof it === 'string' ? '' : String(it?.cloudUrl ?? '')
      const L = mutated && local ? mutate(local) : local
      const C = mutated && cloud ? mutate(cloud) : cloud
      if (mutated) tally.mutated++
      const name = source.getCampaignMediaName(typeof it === 'string' ? L : { ...it, localPath: L || undefined, cloudUrl: C || undefined })
      tally.files++
      // Desktop: tệp trên máy còn thì zca-js nhận chính đường dẫn đó (Windows / Mac).
      // resolveCampaignMediaSource bỏ khoảng trắng hai đầu localPath; sendMessage bỏ thêm lần nữa trước khi đưa zca-js.
      const ref = L.trim()
      if (ref && !/^https?:/i.test(ref)) {
        tally.desktopLocal++
        const plat = /^[A-Za-z]:\\|\\/.test(ref) ? path.win32 : path.posix
        // zaloSendablePath: ảnh đuôi viết hoa (tệp còn trên máy) đi bằng bản chép đuôi viết thường trong thư mục tạm.
        const localExt = plat.extname(ref)
        const sendExt = source.zaloPhotoExtension(localExt)
        const sendRef = sendExt === localExt ? ref : plat.join(plat === path.win32 ? 'C:\\Temp' : '/tmp', `campaign-media-1-2${sendExt}`)
        if (sendRef !== ref) tally.desktopCopied++
        check('desktop-local', { name, ref: sendRef }, sendRef, plat)
        checkWait('desktop-local', sendRef, plat)
      }
      // Desktop: chỉ có cloudUrl (hoặc tệp trên máy mất) → tải về tệp tạm, đuôi theo getMediaDownloadExtension (thử vài loại nội dung).
      const url = C || (/^https?:/i.test(L) ? L : '')
      if (url) {
        tally.desktopTemp++
        const ct = pickOne(['image/jpeg', 'image/png', 'video/mp4', 'application/octet-stream', ''])
        const temp = path.join('/tmp', `campaign-media-1-2${source.getMediaDownloadExtension(url, ct, name)}`)
        check('desktop-temp', { name, ref: temp }, temp, path.win32)
        check('desktop-temp-posix', { name, ref: temp }, temp, path.posix)
        checkWait('desktop-temp', temp, path.win32)
        checkWait('desktop-temp-posix', temp, path.posix)
        // Fly: worker tính uploadName không có loại nội dung; runtime đặt tên có loại nội dung (đúng tên zca-js nhận).
        tally.fly++
        const fileName = name.trim().slice(0, 500) || 'media'
        const uploadName = flyName.campaignMediaUploadFileName({ sourceUrl: url, fileName }, '')
        const extGuess = (/\.([A-Za-z0-9]+)$/.exec(fileName)?.[1] ?? '').toLowerCase()
        for (const runtimeCt of ['', MIME[extGuess] ?? 'application/octet-stream', 'image/jpeg']) {
          const runtimeName = flyName.campaignMediaUploadFileName({ sourceUrl: url, fileName }, runtimeCt)
          check(`fly(${runtimeCt || '-'})`, { name: fileName, ref: { sourceUrl: url, fileName }, uploadName }, runtimeName, path.posix)
        }
      }
    }
  }
  const byKind = fails.reduce((acc, f) => { acc[f.kind] = (acc[f.kind] ?? 0) + 1; return acc }, {})
  console.log(JSON.stringify({ pool: path.basename(POOL), seed: SEED, items: items.length, tally, fails: fails.length, byKind, sample: fails.slice(0, 8) }, null, 2))
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(fails, null, 2))
  process.exit(fails.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })

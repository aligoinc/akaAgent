#!/usr/bin/env node
// Bộ thử lặp V8 của docs/ZALO_VIDEO_SEND_PLAN.md (luật chặn lưu / nhắc tệp Zalo, src/shared/zaloMediaFormCheck.ts + chặn ở IPC
// src/main/services/zaloMediaFormGuard.ts; WEBAPP_REPO=… thì so thêm bản WebApp và chặn ở API Web).
// Mỗi ca so với bước kiểm CFG10 của lõi engine (validate của ZALO_CAMPAIGN_TYPES, chạy lúc bắt đầu lượt) và với cách app Desktop tự
// tải tệp lúc gửi (campaignMediaSource + zaloRuntimeService), trên dữ liệu thật (pool chỉ đọc từ production), dữ liệu giả và dữ liệu
// sai cố ý. Không gọi DB, không gọi Zalo.
// node scripts/zalo-video-fuzz/form-fuzz.cjs --seed N [--cases 4000 ca giả] [--pool <pool.json> --real 1500 chiến dịch thật] [--dump <tệp lỗi>]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '../..')
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def }
const SEED = Number(arg('seed', 1))
const CASES = Number(arg('cases', 4000))
const POOL = arg('pool', '')
const REAL = Number(arg('real', 1500))
const DUMP = arg('dump', '')
const WEBAPP = process.env.WEBAPP_REPO || ''

// ---------- nạp code thật ----------
function load() {
  const entry = `
    export * as engine from './packages/campaign-engine/src/index.ts'
    export * as shared from './src/shared/zaloMediaFormCheck.ts'
    export * as guard from './src/main/services/zaloMediaFormGuard.ts'
    export * as mediaTypes from './src/shared/mediaTypes.ts'
  `
  const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, platform: 'node',
    format: 'cjs', target: 'node18', logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  let web = null
  if (WEBAPP) {
    const webEntry = `
      export * as shared from '${WEBAPP}/packages/control-api/src/zaloMediaFormCheck.ts'
      export * as guard from '${WEBAPP}/apps/api/src/modules/aka-agent-control/zaloMediaFormGuard.ts'
    `
    const w = esbuild.buildSync({ stdin: { contents: webEntry, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, platform: 'node',
      format: 'cjs', target: 'node18', logLevel: 'silent',
      alias: { '@aka-agent/control-api': `${WEBAPP}/packages/control-api/src/zaloMediaFormCheck.ts` } })
    const wm = { exports: {} }
    new Function('module', 'exports', 'require', w.outputFiles[0].text)(wm, wm.exports, require)
    web = wm.exports
  }
  return { ...mod.exports, web }
}

// ---------- RNG ----------
let state = (SEED * 2654435761) >>> 0 || 1
const rnd = () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const pick = list => list[Math.floor(rnd() * list.length)]
const chance = p => rnd() < p
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))

const MEDIA_ACTIONS = ['zalo_message_phone', 'zalo_message_friend', 'zalo_message_group', 'zalo_message_group_member', 'zalo_message_group_realtime',
  'zalo_message_birthday', 'zalo_message_remarketing_customer', 'zalo_message_friend_recommendation']
const OTHER_ACTIONS = ['zalo_add_friend_phone', 'zalo_cancel_sent_friend_request', 'zalo_add_group_member', 'zalo_join_group_link', 'sms_send',
  'facebook_group_post', '', 'ZALO_MESSAGE_PHONE', ' zalo_message_phone', null, 42]
const MB = 1024 * 1024
const NAME_BASES = ['anh', 'video gioi thieu', 'Ảnh sản phẩm', 'IMG_2026', 'brochure', 'clip-khuyen-mai', 'bao gia', '.hidden', 'a.b.c', 'x']
const EXTS = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'JPG', 'PNG', 'Jpeg'],
  odd: ['jfif', 'jpe', 'heic', 'tiff', 'bmp', 'svg', 'avif', 'jxl'],
  video: ['mp4', 'mov', 'MP4', 'MOV', 'm4v', 'avi', 'mkv', 'webm', '3gp'],
  doc: ['pdf', 'xlsx', 'docx', 'pptx', 'csv', 'zip', 'txt', 'rar']
}
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', jfif: 'image/jpeg', jpe: 'image/jpeg',
  heic: 'image/heic', tiff: 'image/tiff', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', jxl: 'image/jxl', mp4: 'video/mp4',
  mov: 'video/quicktime', m4v: 'video/x-m4v', avi: 'video/x-msvideo', mkv: 'video/x-matroska', webm: 'video/webm', '3gp': 'video/3gpp',
  pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/msword', pptx: 'application/vnd.ms-powerpoint',
  csv: 'text/csv', zip: 'application/zip', txt: 'text/plain', rar: 'application/x-rar' }

/** Một tệp giống app lưu (tên, đường dẫn trên máy, URL kho, MIME, dung lượng). */
function realisticItem(kind) {
  const ext = pick(EXTS[kind])
  const base = pick(NAME_BASES).replace(/^\./, '') + (chance(0.3) ? `-${int(1, 999)}` : '')
  const name = `${base}.${ext}`
  const where = pick(['r2', 'local', 'both', 'template', 'external'])
  const item = { name, provider: where === 'both' ? 'r2' : where }
  if (where === 'local' || where === 'both') item.localPath = pick([`C:\\Users\\Nv\\Pictures\\${name}`, `/Users/nv/Desktop/${name}`, `D:/media/${name}`])
  if (where !== 'local') item.cloudUrl = `https://pub-test.r2.dev/campaign-media/${int(1, 9999)}/${encodeURIComponent(name)}`
  item.mimeType = where === 'external' ? '' : (MIME[ext.toLowerCase()] ?? '')
  item.sizeBytes = chance(0.15) ? null : kind === 'video' ? int(1, 60) * MB + int(0, MB) : int(20_000, 8 * MB)
  if (chance(0.03)) item.sizeBytes = 20 * MB + pick([0, 1, -1])
  return item
}

/** Tệp sai lệch cố ý. */
function malformedItem() {
  const k = int(0, 25)
  switch (k) {
    case 0: return pick(['', '   ', null, undefined, 0, 1, true, false, [], [['a.mp4']], { }])
    case 1: return pick(['C:\\x\\clip.MP4', '/tmp/a.jpg', 'https://x.test/a.mp4', 'https://x.test/a.png?w=1', 'data:image/png;base64,AAAA', 'data:video/mp4;base64,AAA',
      'data:image/svg+xml;base64,AA', 'data:,hello', 'anh', 'clip.mp4 ', ' a.webp', 'a.jpg#frag', 'a.', '.mp4', 'a.m p4'])
    case 2: return { name: 'clip.mp4' }
    case 3: return { name: 'anh.jpg', localPath: '', cloudUrl: '' }
    case 4: return { name: 'anh.jpg', cloudUrl: 'https://x.test/files/abc.mp4' }
    case 5: return { name: 'clip.mp4', cloudUrl: 'https://x.test/files/abc.jpg' }
    case 6: return { name: '', localPath: 'C:\\a\\b\\IMG.JPG' }
    case 7: return { cloudUrl: 'https://x.test/dl?file=a.mp4', mimeType: pick(['', 'application/octet-stream', 'video/mp4', 'image/jpeg']) }
    case 8: return { cloudUrl: 'not a url/a.mp4', name: pick(['', 'a.jpg']) }
    case 9: return { cloudUrl: 'r2://bucket/a.mp4' }
    case 10: return { cloudUrl: '/media/a.mov', name: 'a' }
    case 11: return { cloudUrl: 'https://x.test/a%2Emp4' }
    case 12: return { name: pick(['a', 'anh', 'video']), cloudUrl: 'https://x.test/blob/123', mimeType: pick(['VIDEO/MP4', 'image/jpeg; charset=binary', 'image/png', 'application/octet-stream', '', 'image/heic', 'video/quicktime']) }
    case 13: return { name: 'clip.mp4', cloudUrl: 'https://x.test/c.mp4', sizeBytes: pick(['25000000', -1, NaN, Infinity, 1e20, null, 20 * MB, 20 * MB + 1, '20 MB', 0, true]) }
    case 14: return { name: 12345, localPath: 6789, cloudUrl: 'https://x.test/x.mp4' }
    case 15: return { name: 'a.jpg.mp4', cloudUrl: 'https://x.test/a.jpg.mp4' }
    case 16: return { name: 'a.mp4.jpg', cloudUrl: 'https://x.test/a.mp4.jpg' }
    case 17: return { name: '  clip.MOV  ', localPath: '  /x/clip.MOV  ' }
    case 18: return { name: 'ảnh đẹp 😀.png', cloudUrl: 'https://x.test/%E1%BA%A3nh.png' }
    case 19: return { name: '.mp4', cloudUrl: 'https://x.test/blob' }
    case 20: return { name: 'x'.repeat(300) + '.mp4', cloudUrl: 'https://x.test/y.mp4' }
    case 21: return { localPath: 'data:image/jpeg;base64,AAAA', name: 'anh' }
    case 22: return { localPath: 'data:video/mp4;base64,AAAA', name: 'clip' }
    case 23: return { name: 'a.jpg', localPath: 'C:\\x\\a', cloudUrl: 'https://x.test/a' }
    case 24: return { name: 'scan.jfif', cloudUrl: 'https://x.test/scan.jfif', mimeType: 'image/jpeg' }
    default: return { name: 'a.gif', cloudUrl: 'https://x.test/a.gif', mimeType: 'image/gif' }
  }
}

function itemList(max = 6) {
  const out = []
  const n = int(0, max)
  for (let i = 0; i < n; i++) {
    const r = rnd()
    out.push(r < 0.5 ? realisticItem('image') : r < 0.65 ? realisticItem('video') : r < 0.72 ? realisticItem('doc') : r < 0.78 ? realisticItem('odd') : malformedItem())
  }
  return out
}

function syntheticCampaign(malformed) {
  const actionId = chance(0.88) ? pick(MEDIA_ACTIONS) : pick(OTHER_ACTIONS)
  const advanced = chance(0.3)
  const extra = {}
  if (chance(0.85)) extra.imageOption = pick(['all', 'all', 'random', 'none', ...(malformed ? ['ALL', ' none', '', null, 0, true, 'random '] : [])])
  if (chance(0.3)) extra.randomImageCount = pick([1, 2, 3, '2', 0, -1])
  if (advanced || (malformed && chance(0.2))) {
    extra.advancedContentEnabled = malformed ? pick([true, true, 'true', 1, false]) : true
    const items = []
    for (let i = 0, n = int(0, 4); i < n; i++) {
      if (malformed && chance(0.1)) { items.push(pick([null, 'text', 3, ['x']])); continue }
      const it = { id: `v${i}`, content: chance(0.8) ? `Nội dung ${i}` : '' }
      if (chance(0.92)) it.mediaOption = pick(['all', 'random', 'none', ...(malformed ? ['ALL', ' all ', '', null, 'Random', 'every'] : [])])
      if (chance(0.95)) it.mediaItems = malformed && chance(0.1) ? pick(['a.mp4', null, {}]) : itemList(4)
      if (chance(0.2)) it.randomMediaCount = pick([1, 2, 5, '3', 0])
      items.push(it)
    }
    extra.advancedContentItems = malformed && chance(0.05) ? pick(['[]', null, {}]) : items
  }
  if (chance(0.8)) extra.enableMessage = malformed ? pick([true, false, 'true', 1, null, undefined]) : pick([true, true, false])
  if (chance(0.3)) extra.enableAddFriend = pick([true, false])
  if ((actionId === 'zalo_message_friend' || actionId === 'zalo_message_group' || actionId === 'zalo_message_birthday') && chance(0.35)) {
    extra.zaloMessageSendMode = pick(['share', 'normal', ...(malformed ? ['SHARE', '', null] : [])])
  }
  if (chance(0.15)) extra.formattedContentEnabled = pick([true, false])
  const images = malformed && chance(0.08) ? pick(['["a.mp4"]', null, {}, 3, 'a.mp4']) : itemList(6)
  const account = pick([
    { isZaloShowWeb: true, isZaloServer: false }, { isZaloShowWeb: false, isZaloServer: false }, { isZaloShowWeb: false, isZaloServer: true },
    ...(malformed ? [{ isZaloShowWeb: true, isZaloServer: true }, { isZaloShowWeb: 'true' }, {}, null] : [])
  ])
  return { actionId, images, extra, account, src: malformed ? 'malformed' : 'synthetic' }
}

function realCampaigns(pool) {
  const out = []
  for (const row of pool) {
    const account = { isZaloShowWeb: row.w === true, isZaloServer: row.sv === true }
    const base = { actionId: row.a, images: row.img, extra: row.x || {}, src: 'real', id: row.id }
    out.push({ ...base, account })
    // Cùng chiến dịch với loại tài khoản khác và công tắc nhắn tin đảo (người dùng đổi trên form).
    out.push({ ...base, account: account.isZaloShowWeb ? { isZaloShowWeb: false, isZaloServer: true } : { isZaloShowWeb: true, isZaloServer: false }, src: 'real-flip' })
    out.push({ ...base, extra: { ...(row.x || {}), enableMessage: !(row.x?.enableMessage === true) }, account: { isZaloShowWeb: true, isZaloServer: false }, src: 'real-msg' })
  }
  return out
}

// ---------- bộ so (oracle) theo lõi engine ----------
function engineCore(c) {
  return { id: 1, actionId: typeof c.actionId === 'string' ? c.actionId : '', accountId: 1, content: 'x',
    extraSettings: c.extra && typeof c.extra === 'object' && !Array.isArray(c.extra) ? c.extra : {},
    images: c.images }
}

/** Bước kiểm CFG10 của lõi (lặp lại đúng thứ tự trong validateZaloMessagePhone / validateZaloShare, không dừng ở mã lỗi khác). */
function engineCfg10(E, c) {
  const core = engineCore(c)
  const type = E.ZALO_CAMPAIGN_TYPES[core.actionId]
  if (!type?.validate) return { applies: false, block: false, unknown: [] }
  const extra = core.extraSettings
  const share = (core.actionId === 'zalo_message_friend' || core.actionId === 'zalo_message_group') && E.isZaloShareCampaign(core)
  const messageOn = share || core.actionId === 'zalo_message_group' || core.actionId === 'zalo_message_friend' || core.actionId === 'zalo_message_birthday'
    || extra.enableMessage === true
  if (!messageOn) return { applies: true, block: false, unknown: [], messageOn }
  const media = extra.advancedContentEnabled === true
    ? E.advancedContentItems(extra).filter(item => item.mediaOption !== 'none').flatMap(item => item.mediaItems.filter(E.hasDeclaredMediaSource))
    : E.campaignDeclaresMedia(core) ? (core.images ?? []).filter(E.hasDeclaredMediaSource) : []
  const hints = media.map(item => ({ item, hint: E.campaignMediaSourceHint(item) }))
  const unsupported = hints.filter(h => h.hint && !E.isZaloWebSupportedAttachment(h.hint))
  const unknown = hints.filter(h => !h.hint)
  return { applies: true, block: unsupported.length > 0, unknown, messageOn, media, hints, unsupported }
}

/** Kết quả thật của validate (khi không dừng sớm ở mã khác) để tự kiểm bộ so. */
function engineValidate(E, c, zaloWeb) {
  const core = engineCore(c)
  const type = E.ZALO_CAMPAIGN_TYPES[core.actionId]
  if (!type?.validate) return null
  try { return type.validate(core, { zaloWeb }).map(i => i.publicCode) } catch (e) { return ['THROW:' + e.message] }
}

/** Đuôi tệp app Desktop gửi thật cho một tệp có hint rỗng (không có đường dẫn trên máy: tải về, đuôi theo URL, tên, MIME, rồi .bin). */
function runtimeDownloadedPath(M, item) {
  if (typeof item === 'string') return item.trim()
  const url = String(item?.cloudUrl ?? '').trim()
  const name = String(item?.name || '') || String(item?.localPath ?? '').split(/[\\/]/).pop() || url.split('/').pop()?.split('?')[0] || 'media'
  if (!url) return String(item?.localPath ?? '').trim()
  let ext = ''
  try { ext = path.extname(new URL(url).pathname) } catch {}
  if (!ext) ext = path.extname(name)
  if (!ext) ext = M.getRuntimeMediaDownloadExtensionForMimeType(item?.mimeType) || '.bin'
  return `/tmp/campaign-media-1${ext}`
}

// ---------- kiểm một ca ----------
const failures = []
const tally = {}
const inc = key => { tally[key] = (tally[key] ?? 0) + 1 }
function fail(kind, c, detail) {
  inc('FAIL ' + kind)
  if (failures.length < 400) failures.push({ kind, src: c.src, id: c.id ?? null, actionId: c.actionId, account: c.account, extra: c.extra, images: c.images, detail })
}

async function checkCase(L, c) {
  const E = L.engine, S = L.shared, G = L.guard
  inc('src ' + c.src)
  let input, check, guardError = null
  const accountIsBrowser = c.account?.isZaloShowWeb === true
  try {
    input = G.zaloMediaFormInput(c.actionId, G.isZaloBrowserAccount(c.account), clone(c.images), clone(c.extra))
    check = S.checkZaloMediaForm(input)
  } catch (e) { fail('throw-check', c, String(e?.stack || e)); return }
  try {
    await G.assertZaloMediaOnCreate({ actionId: c.actionId, accountId: 7, images: clone(c.images), extraSettings: clone(c.extra) }, async () => clone(c.account))
  } catch (e) {
    if (e?.code !== 'campaign_zalo_browser_media_unsupported') { fail('throw-guard', c, String(e?.stack || e)); return }
    guardError = e
  }
  const formBlock = Boolean(check.blockMessage)
  if (formBlock !== Boolean(guardError)) fail('guard-vs-check', c, { formBlock, guard: guardError?.message ?? null })
  if (guardError && guardError.message !== check.blockMessage) fail('guard-message', c, { guard: guardError.message, check: check.blockMessage })

  // Bộ so engine: tài khoản Zalo trình duyệt theo đúng cách engine đọc (isZaloShowWeb === true).
  const eng = engineCfg10(E, c)
  const realWeb = engineValidate(E, c, true)
  if (realWeb && (realWeb.length === 0 || realWeb.includes('CFG10')) && eng.applies) {
    // Tự kiểm bộ so: validate không dừng sớm ở mã khác thì phải trùng.
    if (realWeb.includes('CFG10') !== eng.block) fail('oracle-self', c, { realWeb, eng: eng.block })
  }
  if (accountIsBrowser && eng.applies) {
    if (eng.block && !formBlock) fail('miss-cfg10', c, { unsupported: eng.unsupported.map(h => h.hint) })
    if (!eng.block && formBlock) {
      // Engine không bắt được (không đoán ra đuôi): chặn chỉ đúng khi app tải về sẽ gửi một tệp không phải ảnh.
      const runtimeBad = eng.unknown.filter(h => !E.isZaloWebSupportedAttachment(runtimeDownloadedPath(L.mediaTypes, h.item)))
      if (eng.unknown.length === 0) fail('extra-block', c, { block: check.blockMessage, hints: (eng.hints ?? []).map(h => h.hint) })
      else if (runtimeBad.length === 0) fail('extra-block-unknown', c, { block: check.blockMessage, unknown: eng.unknown.map(h => runtimeDownloadedPath(L.mediaTypes, h.item)) })
      else inc('ok block-unknown-runtime-bad')
    }
    if (!eng.block && !formBlock && eng.unknown.length > 0) {
      const runtimeBad = eng.unknown.filter(h => !E.isZaloWebSupportedAttachment(runtimeDownloadedPath(L.mediaTypes, h.item)))
      if (runtimeBad.length > 0) fail('miss-runtime', c, { files: runtimeBad.map(h => runtimeDownloadedPath(L.mediaTypes, h.item)) })
    }
    inc(eng.block ? 'eng block' : 'eng pass')
  } else if (formBlock && !(accountIsBrowser && eng.applies)) {
    fail('block-not-browser', c, { block: check.blockMessage })
  }

  // Câu chặn.
  if (formBlock) {
    const m = /^Tài khoản Zalo trình duyệt chỉ gửi được ảnh JPG, PNG, WEBP hoặc GIF\. Bỏ (video|tệp) (.+), hoặc chọn tài khoản Zalo đăng nhập bằng QR\.$/s.exec(check.blockMessage)
    if (!m) fail('message-format', c, check.blockMessage)
    const names = check.browserUnsupported
    if (new Set(names).size !== names.length) fail('dup-names', c, names)
    if (names.length === 0) fail('block-without-names', c, check.blockMessage)
    if (m && names.length > 3 && !m[2].endsWith(`và ${names.length - 3} tệp khác`)) fail('message-count', c, check.blockMessage)
  } else if (check.browserUnsupported.length > 0) fail('names-without-block', c, check.browserUnsupported)

  // Nhắc video lớn: chỉ khi engine sẽ gửi tệp đó, là video theo đuôi tệp thật, dung lượng > 20 MB.
  if (check.warnings.length > 0 !== check.largeVideos.length > 0) fail('warning-shape', c, check)
  if (eng.applies && eng.messageOn !== false) {
    const expectLarge = (eng.media ?? []).filter(item => {
      const hint = E.campaignMediaSourceHint(item)
      const size = typeof item === 'object' && item ? Number(item.sizeBytes) : NaN
      return hint && E.zaloMediaKind(hint) === 'video' && Number.isFinite(size) && size > L.shared.ZALO_LARGE_VIDEO_WARN_BYTES
    })
    if (expectLarge.length > 0 !== check.largeVideos.length > 0) fail('large-video', c, { expect: expectLarge, got: check.largeVideos })
  } else if (check.largeVideos.length > 0) fail('large-video-not-sent', c, check.largeVideos)

  // Sửa: lưu lại y nguyên không bao giờ chặn; đổi tệp sang tệp khác mà vẫn sai thì chặn như tạo mới.
  try {
    const before = { actionId: c.actionId, accountId: 7, images: clone(c.images), extraSettings: clone(c.extra) }
    let reads = 0
    await G.assertZaloMediaOnUpdate({ name: 'Đổi tên', schedule: 'x' }, before, async () => { reads++; return clone(c.account) })
    if (reads > 0) fail('update-untouched-read', c, reads)
    await G.assertZaloMediaOnUpdate({ images: clone(c.images), extraSettings: clone(c.extra), accountId: 7 }, before, async () => clone(c.account))
  } catch (e) { fail('update-same-blocked', c, String(e?.message || e)) }

  // WebApp: cùng luật, cùng câu.
  if (L.web) {
    try {
      const wInput = L.web.guard.zaloMediaFormInput(typeof c.actionId === 'string' ? c.actionId : '', clone(c.account), clone(c.images), clone(c.extra))
      const rej = L.web.guard.zaloBrowserMediaRejection(wInput)
      const desk = guardError?.message ?? null
      if ((rej?.message ?? null) !== desk) fail('web-vs-desktop', c, { web: rej?.message ?? null, desktop: desk })
      const sameKey = L.web.shared.zaloMediaFormChangeKey(wInput) === L.web.shared.zaloMediaFormChangeKey(L.web.guard.zaloMediaFormInput(
        typeof c.actionId === 'string' ? c.actionId : '', clone(c.account), clone(c.images), clone(c.extra)))
      if (!sameKey) fail('web-key-unstable', c, null)
    } catch (e) { fail('web-throw', c, String(e?.stack || e)) }
  }
}

async function main() {
  const L = load()
  if (WEBAPP) {
    const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')
    if (md5(path.join(ROOT, 'src/shared/zaloMediaFormCheck.ts')) !== md5(path.join(WEBAPP, 'packages/control-api/src/zaloMediaFormCheck.ts'))) {
      failures.push({ kind: 'md5-webapp' }); inc('FAIL md5-webapp')
    }
  }
  const cases = []
  if (POOL) {
    const pool = JSON.parse(fs.readFileSync(POOL, 'utf8'))
    const shuffled = pool.map(row => [rnd(), row]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, Math.min(pool.length, REAL))
    cases.push(...realCampaigns(shuffled))
  }
  for (let i = 0; i < CASES; i++) cases.push(syntheticCampaign(i % 3 === 0))
  for (const c of cases) await checkCase(L, c)
  const fails = Object.entries(tally).filter(([k]) => k.startsWith('FAIL')).reduce((n, [, v]) => n + v, 0)
  console.log(JSON.stringify({ seed: SEED, cases: cases.length, fails, tally }, null, 1))
  if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(failures, null, 1))
  process.exit(fails > 0 ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })

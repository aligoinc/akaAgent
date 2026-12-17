#!/usr/bin/env electron
// TikTok - Nhắn tin trên Electron thật: bộ chạy tiktokMessageTarget.ts + BlockExecutor + PageController + đúng code 5 block của V800,
// cửa sổ ẩn như BackgroundPageManager, phiên riêng, trang TikTok giả (fake/fake-tiktok-dm.html), không ra mạng.
// Chạy: node_modules/.bin/electron scripts/tiktok-message/electron-smoke.cjs   (TTM_ONLY=<chữ trong tên ca> để chạy một ca)
'use strict'
const { app, session, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const { BLOCKS, ELEMENTS } = require('./blocks/index.cjs')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'ttm-electron-')))
app.on('window-all-closed', () => {})

globalThis.__xpaths = Object.fromEntries([
  ...require('../build-v758-sql.cjs').ELEMENTS, ...require('../build-v782-sql.cjs').ELEMENTS, ...ELEMENTS
].map(e => [e.name, e.xpath]))

async function load() {
  const out = await esbuild.build({
    stdin: { resolveDir: ROOT, contents: [
      "export * from './src/main/engineAdapters/tiktok/tiktokMessageTarget'",
      "export { BlockExecutor } from './src/main/v2/runtime/blockExecutor'",
      "export { PageController } from './src/main/v2/runtime/pageController'"
    ].join('\n') },
    bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'], logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ loader: 'js', contents:
        'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }' }))
    } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}

const OWN = '6913855099128759297'
const OWN_NAME = 'kjuenn'
let pass = 0
const failures = []
const only = process.env.TTM_ONLY
async function test(name, fn) {
  if (only && !name.includes(only)) return
  const at = Date.now()
  try { await fn(); pass += 1; console.log(`  ok  ${name} (${Date.now() - at} ms)`) } catch (e) {
    failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 8).join('\n      '))
  }
}

app.whenReady().then(async () => {
  const T = await load()
  const html = fs.readFileSync(path.join(__dirname, 'fake/fake-tiktok-dm.html'), 'utf8')
  const ses = session.fromPartition('persist:account_99001')
  const scenarios = {}
  const people = {}
  const app_ctx = { 'webapp.app-context': { user: { uid: OWN, uniqueId: OWN_NAME, nickName: 'Kju En' } } }
  const pageWith = data => `<!doctype html><html><head><meta charset="utf-8"><title>TikTok</title>
<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { ...app_ctx, ...data } })}</script>
</head><body><main>trang</main></body></html>`
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    const html200 = body => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    if (url.hostname !== 'www.tiktok.com') return new Response('', { status: 404 })
    if (url.pathname.startsWith('/messages')) {
      const scenario = scenarios[url.searchParams.get('u')] || {}
      return html200(html.replace('<script id="__UNIVERSAL', `<script>window.__SCENARIO = ${JSON.stringify(scenario)}</script><script id="__UNIVERSAL`))
    }
    const video = url.pathname.match(/^\/@([^/]+)\/video\/(\d+)$/)
    if (video) {
      const author = people[video[2]]
      if (!author) return html200(pageWith({ 'webapp.video-detail': { statusCode: 10204 } }))
      return html200(pageWith({ 'webapp.video-detail': { statusCode: 0, itemInfo: { itemStruct: { id: video[2], author } } } }))
    }
    const user = url.pathname.match(/^\/@([^/]+)$/)
    if (user) {
      const person = Object.values(people).find(p => p.uniqueId.toLowerCase() === user[1].toLowerCase())
      if (!person) return html200(pageWith({ 'webapp.user-detail': { statusCode: 10221 } }))
      return html200(pageWith({ 'webapp.user-detail': { statusCode: 0, userInfo: { user: person } } }))
    }
    return new Response('', { status: 404 })
  })
  await ses.cookies.set({ url: 'https://www.tiktok.com/', domain: '.tiktok.com', name: 'sessionid', value: 'abc',
    expirationDate: Date.now() / 1000 + 86400, httpOnly: true, secure: true })

  // Cửa sổ ẩn đúng cấu hình BackgroundPageManager (tài khoản TikTok: giữ UA Electron, script chạy ngay).
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, skipTaskbar: true, frame: false, paintWhenInitiallyHidden: true,
    webPreferences: { partition: 'persist:account_99001', sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  win.webContents.setAudioMuted(true)
  const page = new T.PageController(win.webContents, { immediateScripts: true })
  const inPage = code => win.webContents.mainFrame.executeJavaScript(code)
  const code = Object.fromEntries(BLOCKS.map(b => [b.name, b.code]))
  const executor = new T.BlockExecutor()

  const png = path.join(os.tmpdir(), 'ttm-a.png'); const png2 = path.join(os.tmpdir(), 'ttm-b.png')
  for (const f of [png, png2]) fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))

  /** Một data: như runTiktokEngineTarget của bộ lập lịch, vars mới cho mỗi data, sổ đã nhắn dùng chung trong chiến dịch. */
  async function run(uid, { content = 'Chào bạn', media = [], book = new Set(), waitMs = 8000, abortAfterMs } = {}) {
    const controller = new AbortController()
    if (abortAfterMs) setTimeout(() => controller.abort(), abortAfterMs)
    const vars = { campaignId: 1, inputDataId: 1 }
    const calls = []
    let report = null
    const api = {
      signal: controller.signal, target: { id: 1, uid }, shouldStop: () => false,
      actions: { tiktok_message: { decision: 'allow', required: true, remainingDaily: 30, remainingWindow: 9 } },
      async beginMilestone() { calls.push('begin'); return 'ok' },
      async reportMilestone(step, raw) { report = raw; return { ok: true, outcomes: [] } },
      progress() {}
    }
    const runBlock = async (name, input) => {
      calls.push(name.replace('[engine] tiktok_dm_', '') + (input.phase ? ':' + input.phase : ''))
      let src = code[name]
      if (process.env.TTM_PATCH) {
        // Thử tạm: bỏ đòi cùng phần tử DOM và so chữ sau khi gộp khoảng trắng.
        src = src.split("if ((pending || direct) && tail.some(row => !row.sameBubble)) return unknown()").join('')
        src = src.split("row.match = Boolean(text && clean(text.innerText) === clean(expected.text))").join("row.match = Boolean(text && clean(text.innerText).replace(/\\\\s+/g, ' ') === clean(expected.text).replace(/\\\\s+/g, ' '))")
      }
      if (process.env.TTM_DEBUG) src = src.replace("if (!view || signal.aborted) return unknown()", "helpers.log(JSON.stringify({ t: Date.now() - start, view: view && { text: view.text, anchor: view.anchor, rows: view.rows, mediaDialog: view.mediaDialog } }))\n    if (!view || signal.aborted) return unknown()")
      const result = await executor.execute({ code: src, blockName: name, timeoutMs: 10 * 60_000 },
        { input: { waitMs, ...input }, page, vars, signal: controller.signal, onLog: line => console.log('        log', line.slice(0, 400)) })
      if (process.env.TTM_DEBUG) console.log('      [block]', name, JSON.stringify(input).slice(0, 120), '→', JSON.stringify(result.success ? result.output : result.error).slice(0, 300))
      return result.success ? { ok: true, output: result.output || {} } : { ok: false, error: result.error || 'lỗi' }
    }
    const end = await T.runTiktokMessageTarget({
      api, runBlock,
      wasMessaged: async u => book.has(u),
      markMessaged: async u => { calls.push('mark'); const existed = book.has(u); book.add(u); return { existed } },
      prepareMessage: async () => ({ content, media })
    })
    const counts = await inPage('({ texts: window.__texts || 0, images: window.__images || 0, enters: window.__enters || 0 })').catch(() => ({}))
    return { end, report, calls, counts, code: report?.signal?.errorCode ?? (report?.ok ? 'sent' : null), book }
  }
  const person = (uid, uniqueId, nickname, videoId) => { people[videoId || uid] = { id: uid, uniqueId, nickname }; return uid }

  await test('link tài khoản, chỉ chữ nhiều dòng: một Enter, chờ lịch sử ổn định, ghi sổ trước Enter, đúng người', async () => {
    person('7040416799246484481', 'ShopAbc', 'Shop ABC')
    scenarios['7040416799246484481'] = { name: 'Shop ABC', unique: 'shopabc', rows: [{ id: '1', text: 'xin chào' }] }
    const r = await run('@shopabc', { content: 'Chào Shop ABC\ndòng 2' })
    assert.equal(r.code, 'sent', JSON.stringify(r.report))
    assert.deepEqual(r.calls, ['resolve', 'open', 'type', 'begin', 'mark', 'submit'])
    assert.deepEqual([r.counts.texts, r.counts.enters], [1, 1])
    assert.equal(r.report.data.tiktok.recipientUid, '7040416799246484481')
    assert.equal(r.report.data.tiktok.username, 'shopabc')
  })
  await test('link video (bài ảnh /photo/): nhắn chủ video hiện tại, chữ + 2 ảnh: chọn tệp bằng chuột thật qua CDP trong cửa sổ ẩn', async () => {
    person('7040416799246484482', 'newowner', 'Chủ mới', '7350000000000000001')
    scenarios['7040416799246484482'] = { name: 'Chủ mới', unique: 'newowner', rows: [] }
    const r = await run('https://www.tiktok.com/@old/photo/7350000000000000001', { content: 'Chào bạn', media: [png, png2] })
    assert.equal(r.code, 'sent', JSON.stringify(r.report))
    assert.deepEqual(r.calls, ['resolve', 'open', 'type', 'begin', 'mark', 'submit', 'images:prepare', 'images:send'])
    assert.deepEqual([r.counts.texts, r.counts.images], [1, 2])
    assert.equal(r.report.data.tiktok.username, 'newowner')
    assert.equal(r.report.data.tiktok.images, 2)
  })
  await test('chỉ ảnh: chuẩn bị trước dấu, gửi sau dấu', async () => {
    person('7040416799246484483', 'onlypic', 'Chỉ ảnh')
    scenarios['7040416799246484483'] = { name: 'Chỉ ảnh', unique: 'onlypic', rows: [{ id: '5', text: 'hi' }] }
    const r = await run('@onlypic', { content: '', media: [png] })
    assert.equal(r.code, 'sent', JSON.stringify(r.report))
    assert.deepEqual(r.calls, ['resolve', 'open', 'images:prepare', 'begin', 'mark', 'images:send'])
    assert.deepEqual([r.counts.texts, r.counts.images], [0, 1])
  })
  await test('lịch sử tải muộn 3 giây: mốc lấy sau khi lịch sử về, không nhận tin cũ là tin vừa gửi', async () => {
    person('7040416799246484484', 'late', 'Late')
    scenarios['7040416799246484484'] = { name: 'Late', unique: 'late', historyDelay: 3000,
      rows: [{ id: '11', own: true, text: 'Chào bạn' }, { id: '12', text: 'ok' }] }
    const r = await run('@late')
    assert.equal(r.code, 'sent', JSON.stringify(r.report))
    assert.equal(r.counts.texts, 1)
  })
  await test('đã nhắn người này trong chiến dịch (sổ): bỏ qua, không mở chat, không gõ', async () => {
    const book = new Set(['7040416799246484481'])
    const r = await run('@shopabc', { book })
    assert.equal(r.code, 'err_tiktok_message_duplicate')
    assert.deepEqual(r.calls, ['resolve'])
    assert.deepEqual(r.end, { done: true, skippedNote: 'Đã nhắn người này trong chiến dịch.' })
  })
  await test('hai link (tài khoản + video) cùng một chủ trong một chiến dịch: người thứ hai bị bỏ qua', async () => {
    person('7040416799246484485', 'twice', 'Twice'); person('7040416799246484485', 'twice', 'Twice', '7350000000000000002')
    scenarios['7040416799246484485'] = { name: 'Twice', unique: 'twice', rows: [] }
    const book = new Set()
    const a = await run('@twice', { book })
    const b = await run('https://www.tiktok.com/@twice/video/7350000000000000002', { book })
    assert.deepEqual([a.code, b.code], ['sent', 'err_tiktok_message_duplicate'])
  })
  await test('chính tài khoản đang gửi: bỏ qua', async () => {
    person(OWN, OWN_NAME, 'Kju En')
    const r = await run('@' + OWN_NAME)
    assert.equal(r.code, 'err_tiktok_message_self')
    assert.deepEqual(r.calls, ['resolve'])
  })
  await test('tài khoản không tồn tại / video đã xoá: TT10, không mở chat', async () => {
    let r = await run('@khongco')
    assert.equal(r.code, 'err_tiktok_target_not_found')
    r = await run('https://www.tiktok.com/@aa/video/7359999999999999999')
    assert.equal(r.code, 'err_tiktok_target_not_found')
    assert.deepEqual(r.calls, ['resolve'])
  })
  await test('người nhận bị đình chỉ: TT16, không gõ, không ghi sổ', async () => {
    person('7040416799246484486', 'banned', 'Banned')
    scenarios['7040416799246484486'] = { name: 'Banned', unique: 'banned', suspended: true }
    const r = await run('@banned')
    assert.equal(r.code, 'err_tiktok_message_recipient_suspended')
    assert.deepEqual(r.calls, ['resolve', 'open'])
    assert.equal(r.book.size, 0)
  })
  await test('đoạn chat mở ra là người khác: không gõ, TT19, không ghi sổ', async () => {
    person('7040416799246484487', 'wrong', 'Wrong')
    scenarios['7040416799246484487'] = { name: 'Wrong', unique: 'wrong', wrongConv: true }
    const r = await run('@wrong', { waitMs: 4000 })
    assert.equal(r.code, 'err_tiktok_message_box_not_found')
    assert.equal(r.book.size, 0)
    assert.equal(r.counts.texts, 0)
  })
  await test('Enter không gửi được: "không rõ" (TT18), đã ghi sổ, không gửi lại', async () => {
    person('7040416799246484488', 'broken', 'Broken')
    scenarios['7040416799246484488'] = { name: 'Broken', unique: 'broken', enterBroken: true, rows: [] }
    const book = new Set()
    const r = await run('@broken', { book })
    assert.equal(r.code, 'err_tiktok_message_unknown')
    assert.equal(r.counts.enters, 1)
    assert.ok(book.has('7040416799246484488'))
    const again = await run('@broken', { book })
    assert.equal(again.code, 'err_tiktok_message_duplicate')
  })
  await test('TikTok báo gửi quá nhanh ngay trong bong bóng vừa gửi: TT20', async () => {
    person('7040416799246484489', 'fast', 'Fast')
    scenarios['7040416799246484489'] = { name: 'Fast', unique: 'fast', textLimited: true, rows: [] }
    const r = await run('@fast')
    assert.equal(r.code, 'err_tiktok_message_rate_limited', JSON.stringify(r.report))
  })
  await test('TikTok chặn tin (câu nằm ngoài bong bóng như trang giả của bot từ khoá): "không rõ" (TT18), không gửi lại', async () => {
    person('7040416799246484490', 'blocked', 'Blocked')
    scenarios['7040416799246484490'] = { name: 'Blocked', unique: 'blocked', blocked: true, rows: [] }
    const r = await run('@blocked')
    console.log('      (TikTok chặn tin → ' + r.code + ')')
    assert.ok(['err_tiktok_message_unknown', 'err_tiktok_message_blocked'].includes(r.code))
  })
  await test('hộp ảnh giữ tiêu điểm: chuẩn bị ảnh đặt lại tiêu điểm vào ô chữ rồi mới gửi', async () => {
    person('7040416799246484491', 'steal', 'Steal')
    scenarios['7040416799246484491'] = { name: 'Steal', unique: 'steal', modalSteals: true, rows: [] }
    const r = await run('@steal', { content: 'chữ', media: [png] })
    console.log('      (hộp ảnh giữ tiêu điểm → ' + r.code + ', calls ' + r.calls.join(',') + ')')
    assert.ok(r.code === 'sent' || (r.code === 'err_tiktok_message_box_not_found' && r.book.size === 0), JSON.stringify(r.report))
  })
  await test('ảnh bấm gửi mà không lên sau khi chữ đã đi: giữ sổ, không gửi lại (TT21 hoặc TT18)', async () => {
    person('7040416799246484492', 'lost', 'Lost')
    scenarios['7040416799246484492'] = { name: 'Lost', unique: 'lost', imageLost: true, rows: [] }
    const book = new Set()
    const r = await run('@lost', { content: 'chữ', media: [png], book })
    console.log('      (ảnh không lên → ' + r.code + ')')
    assert.ok(['err_tiktok_message_partial', 'err_tiktok_message_unknown'].includes(r.code), JSON.stringify(r.report))
    assert.equal(r.counts.texts, 1)
    assert.ok(book.has('7040416799246484492'))
  })
  await test('TikTok đổi chỗ các bong bóng ảnh sau khi có mã (như trang thật 16/12): vẫn xác nhận đã gửi', async () => {
    person('7040416799246484494', 'shuffle', 'Shuffle')
    scenarios['7040416799246484494'] = { name: 'Shuffle', unique: 'shuffle', imageShuffle: true, rows: [{ id: '1', text: 'a' }] }
    const r = await run('@shuffle', { content: 'chữ kèm 2 ảnh', media: [png, png] })
    assert.equal(r.code, 'sent', JSON.stringify(r.report))
    assert.equal(r.counts.texts, 1)
    assert.equal(r.counts.images, 2)
  })
  await test('dừng lượt khi đang gõ (trước dấu): không ghi sổ, không Enter', async () => {
    person('7040416799246484493', 'stop', 'Stop')
    scenarios['7040416799246484493'] = { name: 'Stop', unique: 'stop', historyDelay: 2000, rows: [{ id: '1', text: 'a' }] }
    const r = await run('@stop', { abortAfterMs: 4000 })
    assert.ok('stop' in r.end, JSON.stringify(r.end))
    assert.equal(r.book.size, 0)
    assert.equal(r.counts.enters || 0, 0)
  })

  win.destroy()
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  app.exit(failures.length ? 1 : 0)
}).catch(e => { console.error(e); app.exit(1) })

#!/usr/bin/env electron
// THỬ THẬT trên TikTok: cửa sổ tin nhắn TikTok thật của app (tiktokDmSession.ts + block V782 sinh từ scripts/keyword-bot/tiktok/*) với phiên tài khoản
// lưu trong akaAgent. Không đăng nhập akaAgent, không DB. Phải tắt app akaAgent (và báo phiên khác đang dùng cùng tài khoản).
//   Chỉ nghe (không gửi gì):   node_modules/.bin/electron scripts/keyword-bot/tiktok-live-check.cjs --account 14842 --seconds 120 [--from <uid khách>]
//   Gửi một câu trả lời THẬT:  ... --account 14842 --reply-to <uid khách> --text "Dạ…" [--image <đường dẫn>] --send-real-messages
// Chế độ gửi chỉ dùng khi chủ tài khoản cho phép từng lần; chỉ gửi tới đúng uid khai ở dòng lệnh, và chỉ khi đoạn chat có tin của uid đó.
'use strict'
const { app } = require('electron')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const arg = name => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null }
const ACCOUNT = Number(arg('account'))
const SECONDS = Number(arg('seconds') || 60)
const FROM = arg('from')
const REPLY_TO = arg('reply-to')
const SEND = process.argv.includes('--send-real-messages')
if (!ACCOUNT) { console.log('Cần --account <mã tài khoản TikTok>'); process.exit(2) }
if (REPLY_TO && !SEND) { console.log('Gửi tin thật cần thêm --send-real-messages (chỉ khi chủ tài khoản đã cho phép).'); process.exit(2) }
app.setName('aka-biz-auto')
app.setPath('userData', path.join(app.getPath('appData'), 'aka-biz-auto'))
if (!app.requestSingleInstanceLock()) { console.log('App akaAgent (hoặc một script khác) đang mở phiên: tắt rồi chạy lại.'); app.exit(3) }
app.on('window-all-closed', () => {})
const V782 = require('../build-v782-sql.cjs')
// Chỗ tìm phần tử: bản V782 + tiktok_captcha (V758, production).
globalThis.__xpaths = Object.assign(Object.fromEntries(V782.ELEMENTS.map(e => [e.name, e.xpath])), {
  tiktok_captcha: "//*[@id='captcha-verify-container' or @id='captcha-verify-container-main-page' or contains(@class,'captcha-verify') or contains(@class,'captcha_verify')] | //iframe[contains(@src,'captcha')]"
})
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map(x => typeof x === 'string' ? x : JSON.stringify(x)))
const sleep = ms => new Promise(r => setTimeout(r, ms))

app.whenReady().then(async () => {
  const out = await esbuild.build({
    stdin: { resolveDir: ROOT, contents: "export * from './src/main/services/keywordBot/tiktokDmSession'" },
    bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' }))
    } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  const { TiktokDmSession, readTiktokDmListenConfig } = m.exports
  const config = await readTiktokDmListenConfig(V782.BLOCKS[0].code)
  const s = new TiktokDmSession(ACCOUNT, { blocks: { listenConfig: async () => config, replyCode: async () => V782.BLOCKS[1].code }, isSessionPrepared: () => true })
  const watchdog = setTimeout(() => { log('quá giờ, thoát'); s.destroy(); app.exit(9) }, (SECONDS + 240) * 1000)
  try {
    log('danh tính', await s.identity())
    await s.openListener()
    log('đã mở trang nghe')
    const seen = []
    const end = Date.now() + SECONDS * 1000
    let lastProbe = 0
    while (Date.now() < end) {
      await sleep(1000)
      const d = await s.drain()
      for (const { event, realtime } of d.events) {
        if (FROM && event.uid !== FROM) continue
        seen.push(event)
        log('TIN', { kind: event.kind, uid: event.uid, id: event.id, text: event.text.slice(0, 80), at: new Date(event.atMs).toISOString(), realtime })
      }
      if (Date.now() - lastProbe > 10_000) {
        lastProbe = Date.now()
        const p = await s.probe()
        log('TRANG', { location: d.location, installed: d.installed, packets: d.packets, unread: p ? p.unread.length : null, threads: p ? p.threads : null })
      }
      if (REPLY_TO && seen.some(e => e.uid === REPLY_TO && e.kind === 'customer_text')) break
    }
    if (REPLY_TO) {
      const question = [...seen].reverse().find(e => e.uid === REPLY_TO && e.kind === 'customer_text')
      if (!question) { log('Không thấy tin của uid khách, không gửi'); return }
      const text = arg('text') || 'Bot thử'
      const files = arg('image') ? [arg('image')] : []
      log('GỬI THẬT tới', REPLY_TO, { text, files: files.length, question: question.text })
      const r = await s.send({ uid: REPLY_TO, questionText: question.text, replyWhenStaffAnswered: true, botTexts: [], botImages: 0, files, render: () => text }, new AbortController().signal)
      log('KẾT QUẢ', r)
      await sleep(3000)
      const d = await s.drain()
      for (const { event } of d.events) if (event.uid === REPLY_TO) log('SAU GỬI', { kind: event.kind, id: event.id, text: event.text.slice(0, 80) })
    }
  } catch (error) {
    log('LỖI', String(error && error.stack || error))
  } finally {
    clearTimeout(watchdog)
    s.destroy()
    await sleep(300)
    app.exit(0)
  }
})

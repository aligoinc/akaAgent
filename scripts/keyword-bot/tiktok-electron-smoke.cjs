#!/usr/bin/env electron
// Cửa sổ tin nhắn TikTok ẩn thật (tiktokDmSession.ts + PageController + BlockExecutor + code block V782) trên trang TikTok giả, phiên riêng,
// websocket cục bộ đẩy khung thật đo 14/12/2026, không ra mạng. Chạy: node_modules/.bin/electron scripts/keyword-bot/tiktok-electron-smoke.cjs
'use strict'
const { app, session, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const assert = require('node:assert/strict')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const { WebSocketServer } = require('ws')
const V782 = require('../build-v782-sql.cjs')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tiktok-electron-')))
app.on('window-all-closed', () => {})

globalThis.__xpaths = Object.assign(Object.fromEntries(V782.ELEMENTS.map(e => [e.name, e.xpath])), {
  // Bản production của element dùng lại (V758).
  tiktok_captcha: "//*[@id='captcha-verify-container' or @id='captcha-verify-container-main-page' or contains(@class,'captcha-verify') or contains(@class,'captcha_verify')] | //iframe[contains(@src,'captcha')]"
})
async function load() {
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
  return m.exports
}

const OWN = '6913855099128759297'
const KE = '7040416799246484481'
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'tiktok/fixtures/ws-frames.json'), 'utf8'))
const varint = n => { let v = BigInt(n); const out = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b) } while (v); return Buffer.from(out) }
const field = (f, w, payload) => Buffer.concat([varint((f << 3) | w), w === 2 ? Buffer.concat([varint(payload.length), payload]) : payload])
const vInt = (f, n) => field(f, 0, varint(n))
const vStr = (f, s) => field(f, 2, Buffer.isBuffer(s) ? s : Buffer.from(String(s), 'utf8'))
const convOf = uid => BigInt(uid) < BigInt(OWN) ? `0:1:${uid}:${OWN}` : `0:1:${OWN}:${uid}`
const msg = (uid, id, text, at, sender = uid) => Buffer.concat([vStr(1, convOf(uid)), vInt(3, id), vInt(6, 7), vInt(7, sender), vStr(8, JSON.stringify({ aweType: 0, text })), vInt(10, at)])
const restBody = list => Buffer.concat([vInt(1, 203), vStr(6, vStr(203, Buffer.concat(list.map(m => vStr(1, m)))))])
const pushFrame = list => Buffer.concat([vInt(1, 1), vStr(6, 'gzip'), vStr(8, zlib.gzipSync(Buffer.concat([vInt(1, 500), vStr(6, Buffer.concat(list.map(m => vStr(2, m))))])))])

let pass = 0
const failures = []
const only = process.env.KB_ONLY
async function test(name, fn) {
  if (only && !name.includes(only)) return
  const at = Date.now()
  try { await fn(); pass += 1; console.log(`  ok  ${name} (${Date.now() - at} ms)`) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n      ')) }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await sleep(100) } }

app.whenReady().then(async () => {
  const { TiktokDmSession, readTiktokDmListenConfig } = await load()
  const html = fs.readFileSync(path.join(__dirname, 'tiktok/fake-tiktok-messages.html'), 'utf8')
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await new Promise(r => wss.on('listening', r))
  const port = wss.address().port
  const sockets = new Set()
  wss.on('connection', ws => { sockets.add(ws); ws.on('close', () => sockets.delete(ws)) })
  const broadcast = buf => { for (const ws of sockets) ws.send(buf) }
  const partition = 'persist:account_14842'
  const ses = session.fromPartition(partition)
  let rest = restBody([])
  const scenarios = {}
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    if (url.hostname.startsWith('im-api')) return new Response(rest, { headers: { 'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*' } })
    if (url.hostname === 'www.tiktok.com' && url.pathname.startsWith('/messages')) {
      const scenario = scenarios[url.searchParams.get('u')] || {}
      return new Response(html.replace('<script id="__UNIVERSAL', `<script>window.__SCENARIO = ${JSON.stringify(scenario)}</script><script id="__UNIVERSAL`), { headers: { 'content-type': 'text/html; charset=utf-8' } })
    }
    return new Response('', { status: 404 })
  })
  const loginCookie = () => ses.cookies.set({ url: 'https://www.tiktok.com/', domain: '.tiktok.com', name: 'sessionid', value: 'abc', expirationDate: Date.now() / 1000 + 86400, httpOnly: true, secure: true })
  await loginCookie()
  const real = await readTiktokDmListenConfig(V782.BLOCKS[0].code)
  const config = { ...real, url: real.url + '&wsport=' + port, ws: /^ws:\/\/127\.0\.0\.1:\d+\/ws\/v2/ }
  let prepared = true
  const s = new TiktokDmSession(14842, { blocks: { listenConfig: async () => config, replyCode: async () => V782.BLOCKS[1].code }, isSessionPrepared: () => prepared })
  const listenerWin = () => BrowserWindow.getAllWindows().find(w => { try { const u = new URL(w.webContents.getURL()); return u.pathname === '/messages' && !u.searchParams.get('u') } catch { return false } })
  const inListener = code => listenerWin().webContents.mainFrame.executeJavaScript(code)
  const png = path.join(os.tmpdir(), 'kb-tt-a.png'); const png2 = path.join(os.tmpdir(), 'kb-tt-b.png')
  for (const f of [png, png2]) fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  const send = (uid, extra = {}, signal = new AbortController().signal) => s.send({
    uid, questionText: 'giá bao nhiêu', replyWhenStaffAnswered: false, botTexts: [], botImages: 0, files: [], render: name => `Dạ ${name ?? ''} giá 100k`, ...extra
  }, signal)
  const senderWin = uid => BrowserWindow.getAllWindows().find(w => { try { return new URL(w.webContents.getURL()).searchParams.get('u') === uid } catch { return false } })
  const inSender = (uid, code) => senderWin(uid).webContents.mainFrame.executeJavaScript(code)

  await test('block nghe V782: khuôn hợp lệ, chỗ tìm captcha lấy từ element; block hỏng / url lạ bị từ chối', async () => {
    assert.equal(real.url, 'https://www.tiktok.com/messages?lang=vi-VN'); assert.deepEqual(real.pushCommands, [500])
    assert.ok(real.ws.test('wss://im-ws-sg.tiktok.com/ws/v2?aid=1988')); assert.ok(real.ws.test('wss://im-ws.tiktok.com/ws/v2')); assert.ok(!real.ws.test('wss://evil.com/ws'))
    assert.ok(real.rest.test('https://im-api-sg.tiktok.com/v2/message/get_by_user_init')); assert.ok(real.rest.test('https://im-api-sg.tiktok.com/v1/message/get'))
    assert.ok(real.state.includes('captcha-verify-container')); assert.ok(!real.state.includes('__CAPTCHA__'))
    await assert.rejects(readTiktokDmListenConfig('throw new Error("x")'), /không hợp lệ/)
    await assert.rejects(readTiktokDmListenConfig("return {version:1,url:'https://evil.com/messages',ws:'a',rest:'b',pushCommands:[500],state:'1',probe:'1'}"), /không hợp lệ/)
    await assert.rejects(readTiktokDmListenConfig("return {version:1,url:'https://www.tiktok.com/messages',ws:'(',rest:'b',pushCommands:[500],state:'1',probe:'1'}"), /không hợp lệ/)
  })
  await test('danh tính: cookie sessionid / mất cookie / phiên chưa sẵn sàng', async () => {
    assert.equal(await s.identity(), 'ok')
    await ses.clearStorageData({ storages: ['cookies'] }); assert.equal(await s.identity(), 'not_logged_in')
    prepared = false; assert.equal(await s.identity(), 'session_not_ready'); prepared = true; await loginCookie()
  })
  await test('mở trang nghe ẩn, tắt tiếng, không focus, UA gốc của app; tin tải lúc mở trang (REST) có, không phải gói đẩy', async () => {
    const at = Date.now() - 5000
    rest = restBody([msg(KE, 1001, 'tin lúc app tắt', at), msg('111', 1002, 'tin của mình', at, OWN), Buffer.concat([vStr(1, '0:2:9:9'), vInt(3, 1003), vInt(6, 7), vInt(7, 9), vStr(8, '{"text":"nhóm"}'), vInt(10, at)])])
    await s.openListener(); assert.equal(s.isListenerOpen(), true)
    const win = listenerWin(); assert.equal(win.isVisible(), false); assert.equal(win.webContents.isAudioMuted(), true); assert.equal(win.isFocused(), false)
    assert.match(win.webContents.getUserAgent(), /Electron/, 'không giả Chrome Windows như cửa sổ Facebook')
    const d = await until(async () => { const x = await s.drain(); return x.events.length ? x : null })
    assert.equal(d.location, 'ok'); assert.equal(d.installed, true); assert.equal(d.packets, 0)
    assert.deepEqual(d.events.map(e => [e.event.uid, e.event.kind, e.event.text, e.realtime]), [[KE, 'customer_text', 'tin lúc app tắt', false], ['111', 'own', 'tin của mình', false]])
    assert.equal((await s.drain()).events.length, 0, 'không giao lại')
  })
  await test('gói đẩy thật trên websocket: 4 khung = 2 tin, đếm gói tức thời; khung rác không làm hỏng', async () => {
    await until(() => sockets.size > 0)
    broadcast(Buffer.from([1, 2, 3, 255])); broadcast(Buffer.from('chữ'))
    for (const f of FIX.frames) broadcast(Buffer.from(f.payload, 'base64'))
    const d = await until(async () => { const x = await s.drain(); return x.events.length ? x : null })
    assert.deepEqual(d.events.map(e => [e.event.text, e.realtime]), [['akabot thử 2', true], ['còn hàng k', true]])
    assert.ok(d.packets >= 2)
    broadcast(pushFrame([msg(KE, 2001, 'giá bao nhiêu', Date.now())]))
    const d2 = await until(async () => { const x = await s.drain(); return x.events.length ? x : null })
    assert.equal(d2.events[0].event.id, '2001'); assert.ok(d2.packets > d.packets)
  })
  await test('đối chiếu danh sách: chỉ đoạn 1-1 có dấu chưa đọc; đổi số tin thì đổi dấu', async () => {
    await inListener(`fakeRow('0:1:${OWN}:${KE}','KE77299','hi',1); fakeRow('0:1:111:${OWN}','An','đã đọc',0); fakeRow('0:2:5:6','Nhóm','alo',3); 1`)
    const p = await s.probe(); assert.deepEqual(p.unread.map(r => r.path), [`0:1:${OWN}:${KE}`])
    await inListener(`fakeRow('0:1:${OWN}:${KE}','KE77299','hi',2); 1`); assert.notEqual((await s.probe()).unread[0].hash, p.unread[0].hash)
  })
  await test('captcha trên trang tin nhắn → checkpoint; mất cookie → not_logged_in', async () => {
    await inListener('fakeCaptcha(true); 1'); assert.equal((await s.drain()).location, 'checkpoint')
    await inListener('fakeCaptcha(false); 1'); assert.equal((await s.drain()).location, 'ok')
    await ses.cookies.remove('https://www.tiktok.com/', 'sessionid'); assert.equal((await s.drain()).location, 'not_logged_in'); await loginCookie()
  })
  await test('đóng rồi mở lại trang nghe: tin tải lại được giao lại (bộ gom đã quên lượt đang gom)', async () => {
    rest = restBody([msg(KE, 3001, 'hỏi lúc mở lại', Date.now() - 1000)])
    s.closeListener(); assert.equal(s.isListenerOpen(), false)
    await s.openListener()
    const d = await until(async () => { const x = await s.drain(); return x.events.length ? x : null })
    assert.deepEqual(d.events.map(e => e.event.id), ['3001'])
  })

  scenarios[KE] = { name: 'KE77299', unique: 'ke77299', rows: [{ id: '1', text: 'giá bao nhiêu' }] }
  await test('gửi chữ nhiều dòng: đúng đoạn chat, tên khách, dán cả đoạn giữ xuống dòng, Enter thật gửi, chờ có mã tin máy chủ', async () => {
    const r = await send(KE, { render: name => `Dạ ${name}\ndòng 2` })
    assert.deepEqual([r.outcome, r.reason, r.customerName, r.route.multiline, r.steps.map(x => [x.kind, x.status, x.text])], ['sent', null, 'KE77299', 'paste', [['text', 'sent', 'Dạ KE77299\ndòng 2']]], JSON.stringify(r))
    const w = senderWin(KE); assert.equal(w.isVisible(), false); assert.equal(w.webContents.isAudioMuted(), true)
    assert.equal(await inSender(KE, 'window.__enters'), 1, 'một cú Enter gửi')
    assert.ok(listenerWin(), 'cửa sổ nghe không điều hướng')
  })
  await test('gửi chữ + 2 ảnh (bấm thật mở hộp chọn tệp trong cửa sổ ẩn); chỉ ảnh', async () => {
    let r = await send(KE, { files: [png, png2] })
    assert.deepEqual([r.outcome, r.steps.map(x => [x.kind, x.status])], ['sent', [['text', 'sent'], ['image', 'sent'], ['image', 'sent']]], JSON.stringify(r))
    assert.equal(await inSender(KE, 'window.__images'), 2)
    r = await send(KE, { files: [png], render: () => '' })
    assert.deepEqual([r.outcome, r.steps.map(x => x.kind)], ['sent', ['image']], JSON.stringify(r))
  })
  await test('nhân viên đã trả lời sau câu hỏi thì thôi; tin của bot không tính; ô "vẫn gửi" thì gửi', async () => {
    scenarios['501'] = { name: 'An', rows: [{ id: '1', text: 'giá bao nhiêu' }, { id: '2', own: true, text: 'dạ 100k ạ' }] }
    let r = await send('501'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['staff_answered', 'staff_answered', 0])
    r = await send('501', { botTexts: ['dạ 100k ạ'] }); assert.equal(r.outcome, 'sent', 'đó là tin bot vừa gửi')
    scenarios['502'] = { name: 'Bi', rows: [{ id: '1', text: 'giá bao nhiêu' }, { id: '2', own: true, text: 'nhân viên' }] }
    r = await send('502', { replyWhenStaffAnswered: true }); assert.equal(r.outcome, 'sent')
  })
  await test('tin chờ của người lạ: bấm Chấp nhận (bấm lại khi cú đầu chưa ăn) rồi gửi', async () => {
    scenarios['601'] = { name: 'Lạ', stranger: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    let r = await send('601'); assert.equal(r.outcome, 'sent', JSON.stringify(r)); assert.equal(r.route.accepted, true)
    scenarios['602'] = { name: 'Lạ 2', stranger: true, acceptMiss: 1, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    r = await send('602'); assert.equal(r.outcome, 'sent', JSON.stringify(r)); assert.equal(JSON.stringify(r.route.trace).match(/accept/g).length, 2)
  })
  await test('không đúng đoạn chat / tài khoản khách bị đình chỉ: không gõ gì', async () => {
    scenarios['701'] = { name: 'Sai', wrongConv: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    let r = await send('701'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['failed', 'conversation_unavailable', 0])
    scenarios['702'] = { name: 'Khoá', suspended: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    r = await send('702'); assert.deepEqual([r.outcome, r.reason], ['failed', 'recipient_suspended'], JSON.stringify(r))
  })
  await test('Enter không gửi: báo thất bại, không gửi lại; TikTok chặn tin: blocked_by_tiktok', async () => {
    scenarios['801'] = { name: 'Hỏng', enterBroken: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    let r = await send('801'); assert.deepEqual([r.outcome, r.reason, r.steps.map(x => x.status)], ['failed', 'send_failed', ['failed']], JSON.stringify(r))
    assert.equal(await inSender('801', 'window.__enters'), 1)
    scenarios['802'] = { name: 'Chặn', blocked: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    r = await send('802'); assert.deepEqual([r.outcome, r.reason], ['failed', 'blocked_by_tiktok'], JSON.stringify(r))
  })
  await test('nhiều dòng mà dán không ăn: xoá ô, gửi bản gộp một dòng, một lần Enter', async () => {
    scenarios['851'] = { name: 'Dán hỏng', pasteBroken: true, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    const r = await send('851', { render: () => 'dòng 1\n  dòng 2  ' })
    assert.deepEqual([r.outcome, r.route.multiline, r.steps.map(x => [x.status, x.text])], ['sent', 'joined', [['sent', 'dòng 1 dòng 2']]], JSON.stringify(r))
    assert.equal(await inSender('851', 'window.__enters'), 1)
  })
  await test('dừng giữa lúc gửi: đã bấm gửi thì "không rõ", chưa thì "chưa gửi"', async () => {
    scenarios['901'] = { name: 'Dừng', editorDelay: 4000, rows: [{ id: '1', text: 'giá bao nhiêu' }] }
    const stop = new AbortController(); setTimeout(() => stop.abort(), 1500)
    const r = await send('901', {}, stop.signal); assert.deepEqual([r.outcome, r.reason], ['failed', 'app_stopped'], JSON.stringify(r))
  })
  s.destroy()
  await sleep(300)
  assert.equal(BrowserWindow.getAllWindows().length, 0)
  wss.close()
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  app.exit(failures.length ? 1 : 0)
}).catch(e => { console.error(e); app.exit(1) })

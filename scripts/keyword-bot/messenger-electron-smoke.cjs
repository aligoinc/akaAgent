#!/usr/bin/env electron
// Cửa sổ Messenger ẩn thật (messengerSession.ts + PageController + BlockExecutor + code block V693) trên trang Messenger giả, phiên riêng, không ra mạng.
// Chạy: node_modules/.bin/electron scripts/keyword-bot/messenger-electron-smoke.cjs   (KB_ONLY=<chữ> để lọc ca)
'use strict'
const { app, session, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const { BLOCKS, ELEMENTS } = require('../build-v693-sql.cjs')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kb-electron-')))
app.on('window-all-closed', () => {})

// Xpath production của element dùng lại (đọc chỉ đọc 30/11/2026).
const XPATHS = Object.fromEntries(ELEMENTS.map(e => [e.name, e.xpath]))
Object.assign(XPATHS, {
  fb_messenger_textbox: '[role="textbox"][contenteditable="true"]',
  FbMessengerContinueButton: "//*[@role='button' and (@aria-label='Tiếp tục' or @aria-label='Continue' or normalize-space(.)='Tiếp tục')][not(ancestor::*[@role='dialog'])]",
  FbMessengerCannotAccessChatNotice: "//text()[contains(normalize-space(.), 'chưa thể truy cập vào đoạn chat này')]/..",
  FbMessengerFriendsOnlyNotice: "//text()[starts-with(normalize-space(.), 'Bạn không thể nhắn tin cho tài khoản này')]/.."
})
globalThis.__xpaths = XPATHS
async function loadSession() {
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main/services/keywordBot/messengerSession.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{
      name: 'stub-elements',
      setup(build) {
        build.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'elements', namespace: 'stub' }))
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' }))
      }
    }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}

let pass = 0
const failures = []
const only = process.env.KB_ONLY
async function test(name, fn) {
  if (only && !name.includes(only)) return
  const at = Date.now()
  try { await fn(); pass += 1; console.log(`  ok  ${name} (${Date.now() - at} ms)`) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n      ')) }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

app.whenReady().then(async () => {
  const { ElectronMessengerSession, readMessengerScripts, interruptedOutput } = await loadSession()
  const html = fs.readFileSync(path.join(__dirname, 'fake-messenger.html'))
  const partition = 'persist:account_777'
  const ses = session.fromPartition(partition)
  let offline = false
  let checkpoint = false
  ses.protocol.handle('https', request => {
    const url = new URL(request.url)
    if (offline) return Response.error()
    if (checkpoint && !url.pathname.startsWith('/checkpoint')) return new Response('', { status: 302, headers: { location: 'https://www.facebook.com/checkpoint/1/' } })
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  })
  const cookie = (name, value) => ses.cookies.set({ url: 'https://www.facebook.com/', domain: '.facebook.com', name, value, expirationDate: Date.now() / 1000 + 86400 })
  const login = async () => { await ses.clearStorageData({ storages: ['cookies'] }); await cookie('c_user', '999'); await cookie('xs', 'abc') }
  await login()
  const blocks = {
    listenScripts: () => readMessengerScripts(BLOCKS[0].code),
    replyCode: async () => BLOCKS[1].code
  }
  let prepared = true
  const make = () => new ElectronMessengerSession(777, { blocks, isSessionPrepared: () => prepared })
  const s = make()
  const listenerWin = () => BrowserWindow.getAllWindows().find(w => /\/messages\/?$/.test(new URL(w.webContents.getURL()).pathname))
  const inListener = code => listenerWin().webContents.mainFrame.executeJavaScript(code)
  const png = path.join(os.tmpdir(), 'kb-a.png'); const png2 = path.join(os.tmpdir(), 'kb-b.png')
  for (const f of [png, png2]) fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  const send = (uid, extra = {}, signal = new AbortController().signal, target = s) => target.send({
    uid, questionText: 'giá bao nhiêu', replyWhenStaffAnswered: false, botTexts: [], botImages: 0, files: [], render: name => `Dạ ${name ?? ''} giá 100k`, ...extra
  }, signal)

  await test('block nghe: khuôn hợp lệ; code hỏng / url lạ bị từ chối', async () => {
    const r = await readMessengerScripts(BLOCKS[0].code); assert.equal(r.url, 'https://www.facebook.com/messages/')
    await assert.rejects(readMessengerScripts('throw new Error("x")'), /không hợp lệ/)
    await assert.rejects(readMessengerScripts("return {version:1,url:'https://evil.com/messages',install:'1',drain:'1',probe:'1'}"), /không hợp lệ/)
    await assert.rejects(readMessengerScripts("return {version:2,url:'https://www.facebook.com/messages/',install:'1',drain:'1',probe:'1'}"), /không hợp lệ/)
  })
  await test('danh tính: đăng nhập / chưa / Page / phiên chưa sẵn sàng', async () => {
    assert.equal(await s.identity(), 'ok'); await cookie('i_user', '5'); assert.equal(await s.identity(), 'page')
    await ses.clearStorageData({ storages: ['cookies'] }); assert.equal(await s.identity(), 'not_logged_in'); prepared = false; assert.equal(await s.identity(), 'session_not_ready'); prepared = true; await login()
  })
  await test('mở trang nghe ẩn, tắt tiếng, không focus; nghe đủ gói khách / của mình; bỏ gói rác, nhóm', async () => {
    await s.openListener(); assert.equal(s.isListenerOpen(), true)
    const win = listenerWin(); assert.equal(win.isVisible(), false); assert.equal(win.webContents.isAudioMuted(), true); assert.equal(win.isFocused(), false)
    await sleep(300); await s.drain()
    const now = Date.now(); await inListener(`fakeNoise(); fakeSend('10001','participantSendText','giá ${'x'.repeat(800)}',${now}); fakeSend('10001','currentUserSendText','dạ',${now}); fakeSend('10002','participantSendImage','',${now}); 1`)
    await sleep(200)
    const d = await s.drain(); assert.equal(d.installed, true); assert.ok(d.href.endsWith('/messages/')); assert.equal(d.items.length, 3)
    assert.equal(d.items[0].text.length, 804); assert.deepEqual(d.items.map(i => [i.uid, i.from, i.type]), [['10001', '10001', 'participantSendText'], ['10001', '999', 'currentUserSendText'], ['10002', '10002', 'participantSendImage']])
    assert.equal((await s.drain()).items.length, 0)
  })
  await test('trang nghe tự tải lại: đoạn nghe gắn lại', async () => {
    listenerWin().webContents.reload(); await sleep(1200); await s.drain(); await sleep(100)
    await inListener(`fakeSend('10001','participantSendText','alo',${Date.now()}); 1`); await sleep(200); const d = await s.drain(); assert.equal(d.items.length, 1)
  })
  await test('danh sách chat: chỉ đoạn 1-1 chưa đọc; đổi dòng xem trước thì đổi dấu; không trả chữ về app', async () => {
    await inListener(`fakeRow('111','An','xin chào',true); fakeRow('222','Bi','đã đọc',false); fakeRow('333','Nhóm chat: A, B','alo',true); 1`)
    const p = await s.probe(); assert.equal(p.threads, 3); assert.deepEqual(p.unread.map(r => r.path), ['/messages/e2ee/t/111']); assert.ok(!JSON.stringify(p).includes('xin chào'))
    await inListener(`fakeRow('111','An','tin khác',true); 1`); const p2 = await s.probe(); assert.notEqual(p2.unread[0].hash, p.unread[0].hash)
  })
  await test('gửi chữ: đúng xuống dòng, tên từ ô nhập, trạng thái Đã gửi; cửa sổ nghe không điều hướng', async () => {
    const r = await send('10001', { render: name => `Dạ ${name}\ndòng 2` })
    assert.deepEqual([r.outcome, r.reason, r.customerName, r.steps.map(x => [x.kind, x.status, x.text])], ['sent', null, 'Quang Nhựt Lê', [['text', 'sent', 'Dạ Quang Nhựt Lê\ndòng 2']]])
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/t/10001')); assert.match(w.getTitle(), /dòng 2/); assert.equal(w.isVisible(), false); assert.equal(w.webContents.isAudioMuted(), true)
    assert.ok(listenerWin()); const d = await s.drain(); assert.ok(d.items.some(i => i.type === 'currentUserSendText' && i.uid === '10001'), 'cửa sổ nghe nghe được tin bot vừa gửi ở cửa sổ kia')
  })
  await test('lịch sử hiện chậm vẫn chờ; đoạn chat cũ (Tiếp tục); tin chờ (Chấp nhận, không bấm Chặn); hộp khôi phục', async () => {
    let r = await send('10002'); assert.equal(r.outcome, 'sent'); assert.equal(r.customerName, 'My Hu')
    r = await send('10003'); assert.equal(r.outcome, 'sent'); assert.equal(r.route.continueClicks, 2)
    r = await send('10004'); assert.equal(r.outcome, 'sent'); assert.equal(r.route.accepted, true); assert.ok(!BrowserWindow.getAllWindows().some(w => w.getTitle() === 'BLOCKED'))
    r = await send('10005'); assert.equal(r.outcome, 'sent')
  })
  await test('gửi chữ + 2 ảnh; chỉ ảnh', async () => {
    let r = await send('10001', { files: [png, png2] }); assert.equal(r.outcome, 'sent'); assert.deepEqual(r.steps.map(x => [x.kind, x.status]), [['text', 'sent'], ['image', 'sent'], ['image', 'sent']])
    r = await send('10001', { files: [png], render: () => '' }); assert.equal(r.outcome, 'sent'); assert.deepEqual(r.steps.map(x => x.kind), ['image'])
    r = await send('10001', { files: ['/khong/co.png'], render: () => 'chữ' }); assert.ok(['partial', 'sent'].includes(r.outcome), JSON.stringify(r)); assert.equal(r.steps[0].status, 'sent')
  })
  await test('nhân viên đã trả lời thì thôi; tin của bot không tính; ô "vẫn gửi" thì gửi', async () => {
    let r = await send('10010'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['staff_answered', 'staff_answered', 0])
    r = await send('10010', { replyWhenStaffAnswered: true }); assert.equal(r.outcome, 'sent')
    r = await send('10011', { botTexts: ['Dạ câu bot'] }); assert.equal(r.outcome, 'sent'); r = await send('10011'); assert.equal(r.outcome, 'staff_answered')
    r = await send('10023', { questionText: 'x' }); assert.equal(r.outcome, 'sent', 'ảnh của mình ở trước câu hỏi không tính')
  })
  await test('không gửi được: giới hạn tin chờ, không vào được đoạn chat, chỉ bạn bè, không ô nhập, Tiếp tục mãi, bị đẩy ra trang đăng nhập', async () => {
    const jobs = [['10006', 'request_limit'], ['10007', 'recipient_cannot_access'], ['10008', 'friends_only'], ['10009', 'no_textbox'], ['10021', 'conversation_unavailable'], ['10020', 'conversation_unavailable']]
    for (const [uid, reason] of jobs) { const r = await send(uid); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['failed', reason, 0], uid + ' ' + JSON.stringify(r)) }
  })
  await test('trạng thái sau khi bấm gửi: Không gửi được → lỗi; treo Đang gửi / biến mất → không rõ; Enter không ăn → lỗi', async () => {
    let r = await send('10012'); assert.deepEqual([r.outcome, r.reason], ['failed', 'send_failed'])
    r = await send('10013'); assert.deepEqual([r.outcome, r.reason], ['unknown', 'send_unknown'])
    r = await send('10018'); assert.deepEqual([r.outcome, r.reason], ['unknown', 'send_unknown'])
    r = await send('10014'); assert.deepEqual([r.outcome, r.reason], ['failed', 'send_failed'])
  })
  await test('khách đã xem / khách trả lời ngay cũng là đã gửi; chữ "Đã gửi 500k" của khách không phải trạng thái; lỗi cũ trong đoạn chat không tính', async () => {
    let r = await send('10015'); assert.equal(r.outcome, 'sent'); r = await send('10016'); assert.equal(r.outcome, 'sent')
    r = await send('10017'); assert.equal(r.outcome, 'unknown'); r = await send('10019'); assert.equal(r.outcome, 'sent', JSON.stringify(r))
  })
  await test('đúng đoạn chat mới gửi: mã đoạn chat khác UID thì phải thấy tin khách hỏi; lạc sang đoạn chat khác thì không gửi', async () => {
    let r = await send('10024'); assert.equal(r.outcome, 'sent', JSON.stringify(r))
    r = await send('10025'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['failed', 'conversation_unavailable', 0], JSON.stringify(r))
    r = await send('10026'); assert.deepEqual([r.outcome, r.reason, r.steps.map(x => x.status)], ['failed', 'conversation_unavailable', ['failed']], JSON.stringify(r))
  })
  await test('phiên chuyển sang Page ngay trước lúc gửi: không gửi', async () => {
    const r = await send('10022'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['failed', 'conversation_unavailable', 0]); await login()
  })
  await test('ngắt trước lúc bấm gửi: chưa gửi; ngắt sau lúc bấm: không rõ; không treo', async () => {
    let c = new AbortController(); let at = Date.now(); let p = send('10009', {}, c.signal); setTimeout(() => c.abort(), 1500); let r = await p
    assert.deepEqual([r.outcome, r.reason], ['failed', 'app_stopped']); assert.ok(Date.now() - at < 4000)
    c = new AbortController(); p = send('10013', {}, c.signal); setTimeout(() => c.abort(), 6000); r = await p; assert.deepEqual([r.outcome, r.reason, r.steps.map(x => x.status)], ['unknown', 'app_stopped', ['unknown']])
    c = new AbortController(); c.abort(); r = await send('10001', {}, c.signal); assert.equal(r.outcome, 'failed')
    r = await send('10001'); assert.equal(r.outcome, 'sent', 'sau khi ngắt vẫn gửi tiếp được')
  })
  await test('block lỗi / trả kết quả lạ: coi là chưa gửi', async () => {
    const x = new ElectronMessengerSession(777, { blocks: { ...blocks, replyCode: async () => 'throw new Error("hỏng")' }, isSessionPrepared: () => true })
    let r = await send('10001', {}, new AbortController().signal, x); assert.deepEqual([r.outcome, r.reason], ['failed', 'send_failed']); assert.match(r.errorMessage, /hỏng/); x.destroy()
    const y = new ElectronMessengerSession(777, { blocks: { ...blocks, replyCode: async () => 'return 5' }, isSessionPrepared: () => true }); r = await send('10001', {}, new AbortController().signal, y); assert.equal(r.outcome, 'failed'); y.destroy()
    assert.equal(interruptedOutput({ phase: 'text_done', result: { steps: [{ kind: 'text', status: 'sent', text: 'a' }] } }, new AbortController().signal, 'x').outcome, 'partial')
    assert.equal(interruptedOutput({ phase: 'image_commit', result: { steps: [{ kind: 'text', status: 'sent', text: 'a' }] } }, new AbortController().signal, 'x').outcome, 'unknown')
  })
  await test('cửa sổ gửi rảnh thì đóng, trang nghe còn; mất mạng lúc mở thì ném lỗi; trang xác minh đọc được địa chỉ', async () => {
    await send('10001'); s.closeIdleSender(0); await sleep(200); assert.equal(BrowserWindow.getAllWindows().length, 1); assert.equal(s.isListenerOpen(), true)
    offline = true; await assert.rejects(s.openListener()); assert.equal(s.isListenerOpen(), false); offline = false
    checkpoint = true; await s.openListener(); assert.match((await s.drain()).href, /\/checkpoint\//); checkpoint = false
  })
  await test('trang nghe bị sập: coi là đã đóng, mở lại được', async () => {
    await s.openListener(); listenerWin().webContents.forcefullyCrashRenderer(); await sleep(800); assert.equal(s.isListenerOpen(), false); await s.openListener(); assert.equal(s.isListenerOpen(), true)
  })
  await test('đóng hết: không còn cửa sổ nào', async () => { s.destroy(); await sleep(200); assert.equal(BrowserWindow.getAllWindows().length, 0); await assert.rejects(s.openListener()) })

  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  app.exit(failures.length ? 1 : 0)
}).catch(e => { console.error(e); app.exit(1) })

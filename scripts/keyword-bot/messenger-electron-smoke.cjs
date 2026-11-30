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
const { BLOCKS, ELEMENTS } = require('../build-v695-sql.cjs')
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
    stdin: { resolveDir: ROOT, contents: ['src/main/services/keywordBot/messengerSession', 'src/main/services/keywordBot/keywordBotEvidence', 'src/main/engineAdapters/facebook/errorScreenshots'].map(f => `export * from './${f}'`).join('\n') },
    bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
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
  const { ElectronMessengerSession, readMessengerScripts, interruptedOutput, captureKeywordBotEvidence, findErrorEvidence } = await loadSession()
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
  await test('tin chờ: chấp nhận xong trang không hiện ô nhập thì mở lại đoạn chat; nút chưa ăn thì bấm lại; mãi không có thì báo lỗi, không bấm Chặn', async () => {
    let r = await send('10027'); assert.equal(r.outcome, 'sent', JSON.stringify(r)); assert.equal(r.route.accepted, true); assert.match(JSON.stringify(r.route.trace), /accept.*reopen.*continue.*box/)
    r = await send('10028'); assert.equal(r.outcome, 'sent', JSON.stringify(r)); assert.equal(JSON.stringify(r.route.trace).match(/accept/g).length, 2)
    r = await send('10029'); assert.deepEqual([r.outcome, r.reason, r.steps.length], ['failed', 'no_textbox', 0], JSON.stringify(r)); assert.equal(JSON.stringify(r.route.trace).match(/reopen/g).length, 3); assert.match(r.route.trace.at(-1), /timeout/)
    assert.ok(!BrowserWindow.getAllWindows().some(w => w.getTitle() === 'BLOCKED'))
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
  // ---- Ảnh + DOM lúc lỗi (dùng kho ảnh lỗi thật errorScreenshots.ts) ----
  const zlib = require('node:zlib')
  const withEvidence = (account, replyCode, evidence = captureKeywordBotEvidence) => {
    const t = new ElectronMessengerSession(account, { blocks: { ...blocks, ...(replyCode ? { replyCode: async () => replyCode } : {}) }, isSessionPrepared: () => true, evidence })
    if (account !== 777) session.fromPartition('persist:account_' + account).protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    return t
  }
  const stored = filter => findErrorEvidence(filter ?? {}, 100)
  await test('lượt lỗi: có ảnh JPEG + DOM, mã ảnh trong kết quả lượt; DOM không có script, mã phiên, giá trị ô ẩn; đủ mô tả để tìm', async () => {
    const t = withEvidence(777); const from = new Date().toISOString(); const r = await send('10007', {}, undefined, t)
    assert.deepEqual([r.outcome, r.reason], ['failed', 'recipient_cannot_access']); assert.match(r.route.screenshotId, /^[0-9a-f-]{36}$/); assert.ok(JSON.stringify(r.route).length < 2000)
    const [e] = stored({ imageIds: [r.route.screenshotId] }); const jpeg = fs.readFileSync(e.jpegPath); assert.equal(jpeg.subarray(0, 2).toString('hex'), 'ffd8'); assert.ok(jpeg.length > 3000)
    const dom = zlib.gunzipSync(fs.readFileSync(e.domPath)).toString(); assert.match(dom, /role="main"/); assert.match(dom, /chưa thể truy cập/); assert.doesNotMatch(dom, /<script|MA_PHIEN_GIA|MA_DANG_XUAT_GIA/)
    assert.deepEqual([e.meta.source, e.meta.accountId, e.meta.campaignId, e.meta.targetRunId, e.meta.stepKey, e.meta.code, e.meta.blockName], ['keyword_bot', 777, 0, 0, 'keyword-bot:reply', 'recipient_cannot_access', '[bot] fb_messenger_reply'])
    assert.match(e.meta.url, /^https:\/\/www\.facebook\.com\/messages\/t\/10007$/); assert.match(e.meta.message, /timeout/); assert.equal(stored({ from }).length, 1); assert.equal(stored({ campaignId: 5 }).length, 0); t.destroy()
  })
  await test('gửi được / nhân viên đã trả lời / dừng app: không chụp', async () => {
    let calls = 0; const t = withEvidence(777, null, async () => { calls += 1; return 'x' })
    assert.equal((await send('10001', {}, undefined, t)).route.screenshotId, undefined); assert.equal((await send('10010', {}, undefined, t)).outcome, 'staff_answered')
    const c = new AbortController(); const p = send('10009', {}, c.signal, t); setTimeout(() => c.abort(), 1500); assert.equal((await p).reason, 'app_stopped'); assert.equal(calls, 0)
    assert.equal((await send('10013', {}, undefined, t)).route.screenshotId, 'x'); assert.equal(calls, 1, 'không rõ đã gửi thì chụp'); t.destroy()
  })
  await test('block hỏng: chụp rồi mới đóng cửa sổ; cùng lý do tối đa 5 lần mỗi giờ; lý do khác / tài khoản khác tính riêng', async () => {
    const t = withEvidence(777, "await page.navigate('https://www.facebook.com/messages/t/10001'); throw new Error('hỏng')"); const ids = []
    for (let i = 0; i < 6; i += 1) { const r = await send('10001', {}, undefined, t); assert.equal(r.reason, 'send_failed'); ids.push(r.route?.screenshotId ?? null) }
    assert.equal(ids.filter(Boolean).length, 5); assert.equal(ids[5], null); assert.equal(new Set(ids.filter(Boolean)).size, 5); t.destroy()
    assert.equal(stored({ imageIds: [ids[0]] })[0].meta.message, 'hỏng')
    const u = withEvidence(778, "await page.navigate('https://www.facebook.com/messages/t/10001'); throw new Error('hỏng')"); assert.ok((await send('10001', {}, undefined, u)).route.screenshotId); u.destroy()
    const v = withEvidence(777, "await page.navigate('https://www.facebook.com/messages/t/10001'); return { outcome: 'failed', reason: 'no_textbox' }"); assert.ok((await send('10001', {}, undefined, v)).route.screenshotId); v.destroy()
  })
  await test('chụp lỗi / cửa sổ đã sập: kết quả lượt không đổi', async () => {
    const t = withEvidence(777, "await page.navigate('https://www.facebook.com/messages/t/10001'); return { outcome: 'failed', reason: 'no_textbox' }", async () => { throw new Error('đĩa đầy') })
    assert.deepEqual([(await send('10001', {}, undefined, t)).reason], ['no_textbox']); t.destroy()
    const c = withEvidence(779, "await page.navigate('https://www.facebook.com/messages/t/10001'); await page.evaluate('setTimeout(() => {}, 0)'); throw new Error('x')", async wc => { wc.forcefullyCrashRenderer(); await sleep(300); return captureKeywordBotEvidence(wc, { accountId: 779, step: 'reply', code: 'x', message: null, blockName: 'b' }) })
    const r = await send('10001', {}, undefined, c); assert.equal(r.outcome, 'failed'); assert.equal(r.route?.screenshotId, undefined); c.destroy()
  })
  await test('trang treo cứng: chụp bỏ cuộc sau khoảng 3 giây, không kẹt', async () => {
    const t = withEvidence(780, "await page.navigate('https://www.facebook.com/messages/t/10001'); page.evaluate('while (true) {}').catch(() => {}); await helpers.sleep(500, signal); throw new Error('treo')")
    const at = Date.now(); const r = await send('10001', {}, undefined, t); assert.equal(r.reason, 'send_failed'); assert.ok(Date.now() - at < 12_000, String(Date.now() - at)); t.destroy()
  })
  await test('hết giờ giữa lượt: trong lúc chụp block không bấm gửi thêm (báo chưa gửi thì đúng là chưa gửi)', async () => {
    const seen = []
    for (let ms = 200; ms <= 4600; ms += 200) {
      let enters = null
      const t = withEvidence(777, null, async wc => { await sleep(2500); enters = await wc.mainFrame.executeJavaScript('window.fakeEnters || 0'); return 'anh' })
      const c = new AbortController(); const p = send('10001', {}, c.signal, t); setTimeout(() => c.abort('timeout'), ms); const r = await p; t.destroy()
      if (r.outcome === 'sent') { assert.equal(enters, null); continue }
      seen.push(r.outcome); assert.equal(r.route.screenshotId, 'anh'); if (r.outcome === 'failed') assert.equal(enters, 0, `${ms} ms: báo chưa gửi mà đã bấm`); else assert.ok(enters <= 1)
    }
    assert.ok(seen.includes('failed') && seen.includes('unknown'), seen.join())
    // Đúng khe hở: trang đang trả lời chậm ngay trước cú bấm gửi lúc hết giờ.
    let enters = null
    const slow = withEvidence(777, `const box = '//*[@role="textbox"]'; await page.navigate('https://www.facebook.com/messages/t/10001'); await page.waitForSelector(box, { timeout: 8000 }); await page.click(box); await page.fill(box, 'chữ'); vars.phase = 'ready'; await page.evaluate('document.title = "SAP_GUI"; await new Promise(r => setTimeout(r, 2500))'); vars.phase = 'text_commit'; await page.press('Enter'); return { outcome: 'sent' }`,
      async wc => { await sleep(4000); enters = await wc.mainFrame.executeJavaScript('window.fakeEnters || 0'); return 'anh' })
    const c = new AbortController(); const p = send('10001', {}, c.signal, slow)
    for (let i = 0; i < 100 && !BrowserWindow.getAllWindows().some(w => w.getTitle() === 'SAP_GUI'); i += 1) await sleep(50)
    c.abort('timeout'); const r = await p; assert.deepEqual([r.outcome, r.reason, enters], ['failed', 'send_failed', 0]); slow.destroy()
  })
  await test('trang nghe lỗi: mở không được / bị đẩy sang trang xác minh đều chụp được rồi mới đóng', async () => {
    const t = withEvidence(777); const from = new Date().toISOString(); offline = true; await assert.rejects(t.openListener()); offline = false; assert.equal(t.isListenerOpen(), false)
    await t.captureListener('open_failed', 'ERR_FAILED'); t.closeListener(); checkpoint = true; await t.openListener(); await t.captureListener('checkpoint', '/checkpoint/1/'); checkpoint = false; t.closeListener(); await t.captureListener('open_failed', 'đã đóng')
    const found = stored({ from }).map(e => [e.meta.stepKey, e.meta.code, e.meta.message, Boolean(e.jpegPath || e.domPath)]); assert.deepEqual(found.sort((a, b) => a[1].localeCompare(b[1])), [['keyword-bot:listen', 'checkpoint', '/checkpoint/1/', true], ['keyword-bot:listen', 'open_failed', 'ERR_FAILED', true]]); t.destroy()
  })
  await test('đóng hết: không còn cửa sổ nào', async () => { s.destroy(); await sleep(200); assert.equal(BrowserWindow.getAllWindows().length, 0); await assert.rejects(s.openListener()) })

  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  app.exit(failures.length ? 1 : 0)
}).catch(e => { console.error(e); app.exit(1) })

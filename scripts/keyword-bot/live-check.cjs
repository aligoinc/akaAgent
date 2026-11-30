#!/usr/bin/env electron
// THỬ THẬT trên Messenger: bộ chạy thật + cửa sổ ẩn thật (phiên tài khoản lưu trong akaAgent) + RPC V692 trên PostgreSQL cục bộ. Gửi TIN NHẮN THẬT,
// chỉ giữa hai tài khoản thử khai ở dòng lệnh. Không đăng nhập akaAgent, không đụng production. Phải tắt app akaAgent và được chủ tài khoản cho phép trước khi chạy.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node_modules/.bin/electron scripts/keyword-bot/live-check.cjs --bot 135 --customer 149 --send-real-messages
'use strict'
const { app, BrowserWindow, session } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const arg = name => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null }
if (!process.argv.includes('--send-real-messages')) { console.log('Thiếu --send-real-messages (script gửi tin thật).'); process.exit(2) }
const BOT = Number(arg('bot')); const CUSTOMER = Number(arg('customer'))
if (!BOT || !CUSTOMER || BOT === CUSTOMER) { console.log('Cần --bot <mã tài khoản> --customer <mã tài khoản>'); process.exit(2) }
app.setName('aka-biz-auto')
app.setPath('userData', path.join(app.getPath('appData'), 'aka-biz-auto'))
if (!app.requestSingleInstanceLock()) { console.log('App akaAgent đang mở: tắt app rồi chạy lại.'); app.exit(3) }
app.on('window-all-closed', () => {})
const esbuild = require('esbuild')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, callRpc } = require('./db-fixture.cjs')
const { BLOCKS, ELEMENTS } = require('../build-v695-sql.cjs')
// Element dùng lại: XPath production đọc chỉ đọc 30/11/2026.
globalThis.__xpaths = Object.assign(Object.fromEntries(ELEMENTS.map(e => [e.name, e.xpath])), {
  fb_messenger_textbox: '[role="textbox"][contenteditable="true"]',
  FbMessengerContinueButton: "//*[@role='button' and (@aria-label='Tiếp tục' or @aria-label='Continue' or normalize-space(.)='Tiếp tục')][not(ancestor::*[@role='dialog'])]",
  FbMessengerCannotAccessChatNotice: "//text()[contains(normalize-space(.), 'chưa thể truy cập vào đoạn chat này')]/..",
  FbMessengerFriendsOnlyNotice: "//text()[starts-with(normalize-space(.), 'Bạn không thể nhắn tin cho tài khoản này')]/.."
})
async function load(file) {
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' })) } }]
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const uidOf = async account => (await session.fromPartition(`persist:account_${account}`).cookies.get({ domain: 'facebook.com', name: 'c_user' }))[0]?.value ?? null

app.whenReady().then(async () => {
  const { ElectronMessengerSession, readMessengerScripts } = await load('src/main/services/keywordBot/messengerSession.ts')
  const { KeywordBotRuntime } = await load('src/main/services/keywordBot/keywordBotRuntime.ts')
  const { PageController } = await load('src/main/v2/runtime/pageController.ts')
  const botUid = await uidOf(BOT); const customerUid = await uidOf(CUSTOMER)
  // Đúng hai tài khoản thử đã được anh cho phép, không nhầm phiên người khác.
  const expected = { bot: arg('bot-uid'), customer: arg('customer-uid') }
  if (botUid && customerUid && ((expected.bot && expected.bot !== botUid) || (expected.customer && expected.customer !== customerUid))) { log('UID không khớp tài khoản thử, dừng', { botUid, customerUid }); app.exit(5); return }
  if (!botUid || !customerUid) { log('Tài khoản chưa đăng nhập trong akaAgent', { bot: Boolean(botUid), customer: Boolean(customerUid) }); app.exit(4); return }
  const cluster = startCluster({ port: 55695, label: 'aka-kb-live-', timeoutMs: 1_800_000 })
  const db = await cluster.connect()
  let runtime = null; let packets = 0; let others = 0
  const failures = []
  const blocks = { listenScripts: () => readMessengerScripts(BLOCKS[0].code), replyCode: async () => BLOCKS[1].code }
  try {
    await db.query(FIXTURE); await db.query(UP)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    await db.query("UPDATE public.auto_accounts SET id = $1 WHERE id = 135 AND $1 <> 135", [BOT])
    let queue = Promise.resolve()
    const rpc = (action, payload = {}) => { const p = queue.then(() => callRpc(db, 4, action, payload)); queue = p.catch(() => {}); return p.then(v => { if (!v.ok) throw Object.assign(new Error(v.message), { code: v.code }); return v.data }) }
    const COND = keywords => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords })
    await rpc('create', { name: 'Thử thật', isEnabled: true, accounts: [{ accountId: BOT, channel: 'facebook_messenger', endpointKey: '', isEnabled: true, waitSeconds: 10 }], rules: [
      { name: 'Giá', isEnabled: true, conditions: [COND(['giá', 'bao nhiêu'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ #{FULL_NAME}, {giá thử|giá thử nghiệm} #{TODAY(dd/MM)}\nDòng hai của bot', minGapMinutes: 0, mediaFileIds: [] },
      { name: 'Ảnh', isEnabled: true, conditions: [COND(['xem mẫu'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Ảnh mẫu đây ạ', minGapMinutes: 0, mediaFileIds: [1, 2] },
      { name: 'Icon', isEnabled: true, conditions: [COND(['icon'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: '😀👍', minGapMinutes: 0, mediaFileIds: [] }
    ] })
    // Ảnh thử: hai ảnh PNG tạo tại chỗ.
    const images = [0, 1].map(i => { const win = path.join(os.tmpdir(), `kb-live-${i}.png`); const { nativeImage } = require('electron'); const size = 240; const buf = Buffer.alloc(size * size * 4); for (let p = 0; p < size * size; p += 1) { buf[p * 4] = i ? 220 : 60; buf[p * 4 + 1] = 120; buf[p * 4 + 2] = i ? 60 : 220; buf[p * 4 + 3] = 255 } fs.writeFileSync(win, nativeImage.createFromBitmap(buf, { width: size, height: size }).toPNG()); return win })
    runtime = new KeywordBotRuntime({
      active: () => true, canStartWork: () => true, mono: () => performance.now(), sleep,
      loadConfig: () => rpc('runner_config'), reserve: p => rpc('runner_reserve', { ...p, runner: 'live' }), report: p => rpc('runner_report', p), log: items => rpc('runner_log', { items, runner: 'live' }),
      isRpcMissing: () => false,
      createSession: target => {
        // Chốt an toàn: chỉ nghe và chỉ gửi cho đúng tài khoản khách thử; người khác đang nhắn cho tài khoản này thì bài thử không thấy, không trả lời, không ghi.
        const inner = new ElectronMessengerSession(target.accountId, { blocks, isSessionPrepared: () => true })
        return {
          identity: () => inner.identity(), openListener: () => inner.openListener(), isListenerOpen: () => inner.isListenerOpen(), probe: () => inner.probe(),
          closeListener: () => inner.closeListener(), captureListener: (c, m) => inner.captureListener(c, m), closeIdleSender: ms => inner.closeIdleSender(ms), destroy: () => inner.destroy(),
          async drain() { const d = await inner.drain(); packets += d.items.length; others += d.items.filter(i => i.uid !== customerUid).length; return { ...d, items: d.items.filter(i => i.uid === customerUid) } },
          send(input, signal) { if (input.uid !== customerUid) throw new Error('CHẶN: không phải tài khoản khách thử'); return inner.send(input, signal) }
        }
      },
      loadMedia: async media => ({ files: media.map((_m, i) => images[i]), items: media, failed: [], cleanup() {} }),
      newRequestKey: () => require('node:crypto').randomUUID(),
      onStates: s => log('trạng thái', s.items.map(i => i.state).join(',')), warn: (kind, d) => log('cảnh báo', kind, JSON.stringify(d).slice(0, 200))
    })
    runtime.start()
    // Cửa sổ của khách thử: chỉ mở đoạn chat với tài khoản bot.
    const win = new BrowserWindow({ width: 1920, height: 1080, show: false, paintWhenInitiallyHidden: true, webPreferences: { partition: `persist:account_${CUSTOMER}`, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
    win.webContents.setAudioMuted(true)
    const page = new PageController(win.webContents)
    const customer = async text => {
      if (!/\/messages\//.test(win.webContents.getURL())) {
        await page.navigate('https://www.facebook.com/messages/t/' + botUid); await sleep(4000)
        for (let i = 0; i < 3; i += 1) { if (await page.evaluate("return !!document.querySelector('[role=\"textbox\"][contenteditable=\"true\"]')")) break; await page.click(globalThis.__xpaths.FbMessengerContinueButton).catch(() => {}); await sleep(5000) }
      }
      await page.waitForSelector(globalThis.__xpaths.fb_messenger_textbox, { timeout: 30000 })
      await page.click(globalThis.__xpaths.fb_messenger_textbox); await page.fill(globalThis.__xpaths.fb_messenger_textbox, text); await sleep(800); await page.press('Enter'); log('khách nhắn:', text)
    }
    const runs = async () => (await db.query('SELECT id, status, reason_code, rule_name, question_text, customer_name, steps, data FROM public.auto_keyword_bot_runs ORDER BY id')).rows
    const waitRun = async (n, seconds = 120) => { for (let i = 0; i < seconds; i += 1) { const r = await runs(); if (r.length >= n && r[n - 1].status !== 'sending') return r[n - 1]; await sleep(1000) } return (await runs())[n - 1] ?? null }
    const check = (name, value, detail) => { log(value ? 'ĐẠT' : 'HỎNG', name, detail ?? ''); if (!value) failures.push(name) }
    for (let i = 0; i < 90 && runtime.states().items[0]?.state !== 'running'; i += 1) await sleep(1000)
    check('mở trang nghe', runtime.states().items[0]?.state === 'running', JSON.stringify(runtime.states()))
    await sleep(5000)

    // --pending: khách là người lạ (tin nhắn chờ). Câu không khớp phải để yên tin chờ; câu khớp mới bấm Chấp nhận rồi trả lời.
    const pending = process.argv.includes('--pending'); let base = 0
    if (pending) {
      await customer('chào buổi tối nha')
      log('khách thấy đoạn chat:', JSON.stringify((await page.evaluate("return (document.querySelector('[role=\"main\"]')||document.body).innerText").catch(() => '')).normalize('NFC').replace(/\n+/g, ' | ').slice(0, 500)))
      const first = await waitRun(1, 60); check('người lạ nhắn câu không khớp: chỉ ghi nhật ký, không chấp nhận', first?.status === 'no_match', JSON.stringify(first))
      const still = await page.evaluate("return Array.from(document.querySelectorAll('[role=\"main\"] img')).some(n => /đã xem/i.test((n.alt || '').normalize('NFC')))").catch(() => null); check('khách chưa thấy "Đã xem"', still === false, String(still))
      base = 1
    }
    await customer('giá bao nhiêu vậy shop')
    let run = await waitRun(base + 1); if (pending) check('đã bấm Chấp nhận tin chờ', run?.data?.accepted === true, JSON.stringify(run?.data))
    check('chữ, tên, ngày, hai dòng', run?.status === 'sent', JSON.stringify(run))
    await sleep(3000)
    await customer('shop ơi'); await sleep(3000); await customer('cho mình xem mẫu')
    run = await waitRun(base + 2); check('gom hai tin, trả lời chữ + 2 ảnh', run?.status === 'sent' && run.question_text === 'shop ơi\ncho mình xem mẫu' && run.steps.length === 3, JSON.stringify(run))
    await customer('icon thôi'); await sleep(1000)
    run = await waitRun(base + 3); check('câu trả lời chỉ có emoji', run?.status === 'sent', JSON.stringify(run))
    await customer('chào buổi sáng')
    run = await waitRun(base + 4, 60); check('không khớp: chỉ ghi nhật ký', run?.status === 'no_match', JSON.stringify(run))
    const seen = await page.evaluate("return Array.from(document.querySelectorAll('[role=\"main\"] span, [role=\"main\"] img')).some(n => /đã xem/i.test(n.getAttribute('alt') || n.getAttribute('title') || ''))").catch(() => null)
    log('khách thấy "Đã xem" ở tin không khớp:', seen)
    for (const r of await runs()) log('lượt', r.id, r.status, r.reason_code ?? '', JSON.stringify(r.steps))
    log('gói nghe được', packets, 'trong đó của người khác (bỏ qua)', others)
    const image = await win.webContents.capturePage(); fs.writeFileSync(path.join(os.tmpdir(), 'kb-live-customer.png'), image.resize({ width: 1300 }).toPNG()); log('ảnh phía khách:', path.join(os.tmpdir(), 'kb-live-customer.png'))
    win.destroy()
  } catch (error) { failures.push(String(error && error.stack || error)); log('LỖI', error) } finally {
    if (runtime) await runtime.stop().catch(() => {})
    for (const a of [BOT, CUSTOMER]) await session.fromPartition(`persist:account_${a}`).cookies.flushStore().catch(() => {})
    await db.end().catch(() => {}); cluster.stop()
  }
  log(failures.length ? 'HỎNG: ' + failures.join(' | ') : 'XONG, mọi ca đạt')
  app.exit(failures.length ? 1 : 0)
}).catch(e => { console.error(e); app.exit(1) })

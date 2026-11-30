#!/usr/bin/env electron
// Giả lập một buổi của shop: bộ chạy thật + cửa sổ ẩn Electron thật (code block V693) + RPC V692 thật trên PG17 + Messenger giả có lịch sử; nhiều tài khoản, nhiều khách
// nhắn cùng lúc, nhân viên chen trả lời, khách lạ / đoạn chat cũ / chuyển mã đoạn chat / nháp sẵn / emoji, gửi lỗi, trang sập, mất mạng, sửa quy tắc, tắt bật, mở lại app.
// Không ra mạng, không dùng phiên thật. Kiểm: mỗi câu hỏi khớp được trả lời đúng một lần, đúng quy tắc, đúng người, đúng nội dung.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node_modules/.bin/electron scripts/keyword-bot/shop-day-electron.cjs [--seed 1] [--minutes 5] [--customers 16]
'use strict'
const { app, session, BrowserWindow, nativeImage } = require('electron')
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, callRpc } = require('./db-fixture.cjs')
const { BLOCKS, ELEMENTS } = require('../build-v693-sql.cjs')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const SEED = arg('seed', 1); const MINUTES = arg('minutes', 5); const CUSTOMERS = arg('customers', 16)
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kb-day-')))
app.on('window-all-closed', () => {})
let finished = false
app.on('will-quit', () => { if (!finished) { console.error('HỎNG: app thử bị tắt từ ngoài trước khi xong'); process.exitCode = 2 } })
for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(name, () => { console.error('HỎNG: nhận ' + name + ', dừng trước khi xong'); process.exit(2) })
globalThis.__xpaths = Object.assign(Object.fromEntries(ELEMENTS.map(e => [e.name, e.xpath])), {
  fb_messenger_textbox: '[role="textbox"][contenteditable="true"]',
  FbMessengerContinueButton: "//*[@role='button' and (@aria-label='Tiếp tục' or @aria-label='Continue' or normalize-space(.)='Tiếp tục')][not(ancestor::*[@role='dialog'])]",
  FbMessengerCannotAccessChatNotice: "//text()[contains(normalize-space(.), 'chưa thể truy cập vào đoạn chat này')]/..",
  FbMessengerFriendsOnlyNotice: "//text()[starts-with(normalize-space(.), 'Bạn không thể nhắn tin cho tài khoản này')]/.."
})
async function load(file) {
  const out = await esbuild.build({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' })) } }] })
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const CH = 'facebook_messenger'
const r = rng(SEED * 7717); const pick = l => l[Math.floor(r() * l.length)]; const yes = p => r() < p
const NAMES = ['Nguyễn Thị Hoa', 'Trần Văn Bình', 'Lê $ơn', 'Phạm {Minh}', 'My Hu', 'Đặng Ánh 🌸', "O'Neil Trần", 'Bùi "Tèo"', 'Hồ A|B', 'Vũ Thuý', 'Cửa hàng #1', 'Lý Lan', 'Đỗ Đức', 'Mai & Con', 'Quách <Tĩnh>', 'Âu Dương Phong']
const ASK = ['giá bao nhiêu vậy shop', 'GIA sao b', 'bao nhiêu 1 cái ạ', 'báo giá mình với', 'Cho hỏi giá nhé 😀', 'https://shop.vn/bang-gia cái này giá sao', 'gía nhiêu', 'mở cửa mấy giờ', 'mấy giờ đóng cửa, có mở cửa CN k', 'cho xem mẫu đi', 'xem mẫu màu đen', 'alo', 'shop ơi', 'còn hàng không', 'ok cảm ơn', '👍', 'giá này khiếu nại ở đâu', 'đám giỗ xong chưa', 'ship đi ĐN mấy ngày', 'giám đốc đâu', 'khoá học thủy lực', 'x'.repeat(620) + ' giá 😀😀😀', 'dòng 1\ndòng 2 giá', 'cho mình địa chỉ', 'icon thôi 😂😂']
const COND = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })
const RULES = version => [
  { name: 'Giá', isEnabled: true, conditions: [COND(['giá', 'bao nhiêu']), COND(['khiếu nại'], { operator: 'not_contains' })], matchWholeWord: true, matchIgnoreAccents: true, replyText: `Dạ #{FULL_NAME} ơi, {giá|bảng giá} v${version} ngày #{TODAY(dd/MM)} là 100k ạ 😀\nDòng hai`, minGapMinutes: 0, mediaFileIds: [] },
  { name: 'Giờ', isEnabled: true, conditions: [COND(['mở cửa', 'mấy giờ'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: `Shop mở 8h-21h v${version} nhé #{FULL_NAME}`, minGapMinutes: 0, mediaFileIds: [] },
  { name: 'Mẫu', isEnabled: true, conditions: [COND(['xem mẫu'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Mẫu đây ạ', minGapMinutes: 0, mediaFileIds: [1, 2] },
  { name: 'Icon', isEnabled: true, conditions: [COND(['icon'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: '😀👍', minGapMinutes: 0, mediaFileIds: [] }
]

app.whenReady().then(async () => {
  const { ElectronMessengerSession, readMessengerScripts } = await load('src/main/services/keywordBot/messengerSession.ts')
  const { KeywordBotRuntime } = await load('src/main/services/keywordBot/keywordBotRuntime.ts')
  const { evaluateKeywordRule } = await load('src/shared/keywordBotMatch.ts')
  const { keywordBotDbPayload } = await load('src/shared/keywordBot.ts')
  const html = fs.readFileSync(path.join(__dirname, 'fake-messenger-live.html'))
  const cluster = startCluster({ port: 55701, label: 'aka-kb-day-', timeoutMs: (MINUTES + 6) * 60_000 }); const db = await cluster.connect()
  const bad = []; const note = t => { bad.push(t); console.log('  HỎNG ' + t) }
  const ACCOUNTS = [135, 152, 149, 160]
  let runtime = null
  try {
    await db.query(FIXTURE); await db.query(UP)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    await db.query("UPDATE public.auto_accounts SET login_status = 'đã đăng nhập'"); await db.query("INSERT INTO public.auto_accounts VALUES (160, 4, 1, 'fb bốn', 'facebook', 'đã đăng nhập', false, null)")
    const images = [0, 1].map(i => { const f = path.join(os.tmpdir(), `kb-day-${process.pid}-${i}.png`); const b = Buffer.alloc(16 * 16 * 4, i ? 200 : 60); fs.writeFileSync(f, nativeImage.createFromBitmap(b, { width: 16, height: 16 }).toPNG()); return f })
    // --- Messenger giả: dữ liệu theo tài khoản ---------------------------------------------------------------------------
    const worlds = new Map(); let seq = 0
    for (const acc of ACCOUNTS) {
      const threads = new Map()
      for (let i = 0; i < CUSTOMERS; i += 1) {
        const uid = `1000${acc}${String(i).padStart(3, '0')}`; const name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + i : '')
        threads.set(uid, { uid, name, shortName: name.split(' ').slice(-1)[0], threadId: yes(0.3) ? '7' + uid.slice(1) : uid, redirect: yes(0.5), quirk: i === 1 ? 'continue' : i === 2 || i === 3 ? 'accept' : i === 4 && acc === 160 ? 'none' : null, quirkClicks: 1 + (i % 2), historyMs: 100 + Math.floor(r() * 2500), boxMs: 100 + Math.floor(r() * 1500), emojiImages: i % 3 === 0, draft: i === 5 ? 'nháp của nhân viên' : '', rows: Array.from({ length: Math.floor(r() * 6) }, (_x, n) => ({ who: n % 2 ? 'me' : 'c', text: 'cũ ' + n, at: Date.now() - 864e5 + n * 1000 })) })
      }
      const w = { acc, threads, events: [], offline: false, sends: [], blocked: 0, failRate: acc === 160 ? 0.12 : 0 }
      for (const t of threads.values()) t.rows = t.rows.map(x => ({ ...x, uid: t.uid, id: `${t.uid}@msgr.${(BigInt(x.at) << 22n) + BigInt(++seq)}`, time: '10:40' }))
      w.add = (uid, who, text, extra = {}) => { const t = threads.get(uid); const at = Date.now(); const e = { uid, who, text, at, id: `${uid}@msgr.${(BigInt(at) << 22n) + BigInt(++seq % 4000000)}`, time: new Date(at + 7 * 3600e3).toISOString().slice(11, 16), ...extra }; t.rows.push(e); w.events.push({ ...e, seq: ++seq }); return e }
      worlds.set(acc, w)
      const ses = session.fromPartition(`persist:account_${acc}`)
      ses.protocol.handle('https', async request => {
        const url = new URL(request.url)
        if (w.offline) return Response.error()
        const json = v => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
        const uid = url.searchParams.get('uid'); const t = threads.get(uid)
        const view = x => ({ uid: x.uid, threadId: x.threadId, name: x.name, unread: x.rows.at(-1)?.who === 'c', preview: x.rows.at(-1)?.text?.slice(0, 40) ?? '' })
        if (url.pathname === '/__fake/boot') return json({ seq, threads: uid ? [] : [...threads.values()].map(x => ({ ...view(x), last: x.rows.at(-1) })), thread: t ? { ...t, rows: undefined } : null })
        if (url.pathname === '/__fake/history') return json({ rows: t.rows.slice(-30) })
        if (url.pathname === '/__fake/quirk') { t.quirk = null; return json({}) }
        if (url.pathname === '/__fake/blocked') { w.blocked += 1; return json({}) }
        if (url.pathname === '/__fake/events') { const since = Number(url.searchParams.get('since')); const events = w.events.filter(e => e.seq > since).map(e => ({ ...e, thread: view(threads.get(e.uid)) })); return json({ seq, events }) }
        if (url.pathname === '/__fake/send') {
          const body = JSON.parse(await request.text()); const failed = yes(w.failRate); const hang = !failed && yes(w.failRate / 2); const rows = []
          if (body.text) rows.push(w.add(body.uid, 'me', body.text, { bot: true, failed })); for (const f of body.images) rows.push(w.add(body.uid, 'me', '', { bot: true, image: true, file: f, failed }))
          w.sends.push({ uid: body.uid, text: body.text, images: body.images.length, at: Date.now(), failed, hang, lastCustomer: threads.get(body.uid).rows.filter(x => x.who === 'c').at(-1) })
          return json({ rows, failed, hang })
        }
        return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      })
      for (const [name, value] of [['c_user', '999'], ['xs', 'a']]) await ses.cookies.set({ url: 'https://www.facebook.com/', domain: '.facebook.com', name, value, expirationDate: Date.now() / 1000 + 86400 })
    }
    // --- RPC, bot ------------------------------------------------------------------------------------------------------------
    let queue = Promise.resolve(); let rpcDown = false
    const rpc = (action, payload = {}) => { if (rpcDown) return Promise.reject(new Error('fetch failed')); const p = queue.then(() => callRpc(db, 4, action, keywordBotDbPayload(payload))); queue = p.catch(() => {}); return p.then(v => { if (!v.ok) throw Object.assign(new Error(v.message), { code: v.code }); return v.data }) }
    const target = (id, extra = {}) => ({ accountId: id, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 5, ...extra })
    let version = 1
    const bot = (await rpc('create', { name: 'Shop', isEnabled: true, accounts: [target(135), target(152), target(160)], rules: RULES(1) })).bot
    const bot2 = (await rpc('create', { name: 'Shop 2', isEnabled: true, accounts: [target(149)], rules: RULES(1) })).bot
    const blocks = { listenScripts: () => readMessengerScripts(BLOCKS[0].code), replyCode: async () => BLOCKS[1].code }
    const warns = {}
    const boot = () => { runtime = new KeywordBotRuntime({ active: () => true, canStartWork: () => true, mono: () => performance.now(), sleep, loadConfig: () => rpc('runner_config'), reserve: p => rpc('runner_reserve', { ...p, runner: 'day' }), report: p => rpc('runner_report', p), log: items => rpc('runner_log', { items, runner: 'day' }), isRpcMissing: () => false,
      createSession: t => new ElectronMessengerSession(t.accountId, { blocks, isSessionPrepared: () => true }), loadMedia: async media => ({ files: media.map((_m, i) => images[i]), items: media, failed: [], cleanup() {} }), newRequestKey: () => require('node:crypto').randomUUID(), onStates: () => {}, warn: (k, d) => { warns[k] = (warns[k] || 0) + 1; if (process.env.KB_VERBOSE) console.log('   cảnh báo', k, JSON.stringify(d).slice(0, 200)) } }); runtime.start() }
    boot()
    for (let i = 0; i < 60 && !(runtime.states().items.length === 4 && runtime.states().items.every(x => x.state === 'running')); i += 1) await sleep(1000)
    if (runtime.states().items.length !== 4 || !runtime.states().items.every(x => x.state === 'running')) note('không mở đủ 4 tài khoản: ' + JSON.stringify(runtime.states()))
    const windows = () => BrowserWindow.getAllWindows(); if (windows().length !== 4) note('mở bot mà số cửa sổ là ' + windows().length)
    // --- Khách ---------------------------------------------------------------------------------------------------------------
    const start = Date.now(); const end = start + MINUTES * 60_000; const questions = []
    const matchOf = text => { for (const x of RULES(1)) if (evaluateKeywordRule(x, text).matched) return x.name; return null }
    const customerLoop = async (w, t, index) => {
      await sleep(r() * 20_000)
      while (Date.now() < end) {
        const texts = Array.from({ length: yes(0.35) ? 2 + Math.floor(r() * 2) : 1 }, () => pick(ASK)); const rows = []
        for (const text of texts) { if (yes(0.08)) w.add(t.uid, 'c', '', { image: true }); rows.push(w.add(t.uid, 'c', text)); await sleep(300 + r() * 2500) }
        const q = { acc: w.acc, uid: t.uid, rows, text: rows.map(x => x.text).join('\n'), at: Date.now(), staff: false }
        // Một phần khách được nhân viên trả lời ngay.
        if (yes(0.12)) { await sleep(500 + r() * 2500); w.add(t.uid, 'me', 'NV trả lời ' + index); q.staff = true }
        questions.push(q)
        const wait = Date.now(); const before = w.sends.filter(s => s.uid === t.uid).length
        // Khách chờ trả lời (hoặc biết chắc không có), rồi mới hỏi câu sau.
        while (Date.now() < end + 60_000 && Date.now() - wait < 45_000) { await sleep(500); if (w.sends.filter(s => s.uid === t.uid).length > before) { await sleep(5000); break } if (q.staff && Date.now() - wait > 10_000) break; if (!matchOf(q.text) && Date.now() - wait > 12_000) break }
        await sleep(2000 + r() * 12_000)
      }
    }
    const loops = []
    for (const w of worlds.values()) { let i = 0; for (const t of w.threads.values()) loops.push(customerLoop(w, t, i++)) }
    // --- Sự cố -----------------------------------------------------------------------------------------------------------------
    const marks = []; const mark = (acc, kind) => { marks.push({ acc, kind, at: Date.now() }); console.log(`   ${((Date.now() - start) / 1000).toFixed(0)}s ${kind}${acc ? ' ' + acc : ''}`) }
    const listener = acc => windows().find(x => x.webContents.session === session.fromPartition(`persist:account_${acc}`) && /\/messages\/?$/.test(new URL(x.webContents.getURL() || 'https://x/').pathname))
    const events = (async () => {
      const at = async f => { const t = start + f * MINUTES * 60_000; while (Date.now() < t) await sleep(200) }
      await at(0.2); mark(152, 'sập trang nghe'); listener(152)?.webContents.forcefullyCrashRenderer()
      await at(0.3); mark(152, 'mất mạng 12 giây'); worlds.get(152).offline = true; await sleep(12_000); worlds.get(152).offline = false
      await at(0.45); mark(0, 'sửa quy tắc'); version = 2; const v = await rpc('get', { botId: bot.id }); await rpc('save', { botId: bot.id, expectedRevision: v.revision, name: v.name, isEnabled: true, replyWhenStaffAnswered: false, rules: RULES(2).map(x => ({ ...x, id: v.rules.find(o => o.name === x.name).id })) }); await runtime.reload()
      await at(0.6); mark(0, 'DB mất 8 giây'); rpcDown = true; await sleep(8000); rpcDown = false
      await at(0.7); mark(0, 'mở lại app'); await runtime.stop(); if (windows().length) note(`dừng bộ chạy còn ${windows().length} cửa sổ`); boot()
    })()
    await Promise.all([...loops, events])
    // Đợi hàng đợi chạy hết (máy chậm thì một câu có thể chờ hơn 100 giây): 30 giây không có lượt mới và không lượt nào đang gửi.
    for (let i = 0, same = 0, last = ''; i < 60 && same < 6; i += 1) {
      await sleep(5000)
      const now = JSON.stringify((await db.query("SELECT count(*) n, count(*) FILTER (WHERE status = 'sending') s, max(updated_at) u FROM public.auto_keyword_bot_runs")).rows[0])
      same = now === last && /"s":"?0"?/.test(now) ? same + 1 : 0; last = now
    }
    const peak = windows().length; if (peak > 8) note(`quá 2 cửa sổ mỗi tài khoản: ${peak}`)
    await runtime.stop(); if (windows().length) note(`kết thúc còn ${windows().length} cửa sổ`)
    // --- Kiểm --------------------------------------------------------------------------------------------------------------------
    const runs = (await db.query('SELECT * FROM public.auto_keyword_bot_runs ORDER BY id')).rows
    const today = new Date(Date.now() + 7 * 3600e3).toISOString(); const dm = `${today.slice(8, 10)}/${today.slice(5, 7)}`
    const restart = marks.find(m => m.kind === 'mở lại app')?.at ?? Infinity; let replies = 0; let latency = []
    for (const w of worlds.values()) {
      if (w.blocked) note(`${w.acc}: đã bấm nút Chặn ${w.blocked} lần`)
      for (const t of w.threads.values()) {
        const sends = w.sends.filter(s => s.uid === t.uid); const mine = runs.filter(x => x.account_id === w.acc && x.conversation_key === t.uid)
        for (const s of sends) {
          replies += 1
          // Đúng nội dung của một quy tắc, đúng tên khách của chính đoạn chat này (đoạn chat khác tên thì là gửi nhầm người).
          const ok = s.images ? s.text === '' && s.images === 2 : new RegExp(`^Dạ ${t.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ơi, (giá|bảng giá) v[12] ngày ${dm} là 100k ạ 😀\\nDòng hai$`).test(s.text.replace(/\n+/g, '\n')) || new RegExp(`^Shop mở 8h-21h v[12] nhé ${t.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(s.text) || s.text === 'Mẫu đây ạ' || s.text === '😀👍'
          if (!ok) note(`${w.acc}/${t.uid} (${t.name}): nội dung lạ ${JSON.stringify(s.text)} ảnh ${s.images}`)
          if (s.lastCustomer) latency.push(s.at - s.lastCustomer.at)
        }
        // Mỗi lần bấm gửi có một lượt DB, và ngược lại (lượt "Mẫu" gồm chữ + ảnh là hai lần bấm).
        const textSends = sends.filter(s => !s.images).length; const count = f => mine.filter(f).length
        // "Không rõ" (mất mạng đúng lúc bấm gửi) và "gửi lỗi sau khi bấm" có thể có hoặc không có lần bấm tới nơi; còn lại phải đúng một đổi một.
        const sure = count(x => ['sent', 'partial'].includes(x.status)); const maybe = count(x => x.status === 'send_unknown' || (x.status === 'send_failed' && x.steps.some(p => p.status === 'failed' && p.text)))
        if (textSends < sure || textSends > sure + maybe) note(`${w.acc}/${t.uid}: bấm gửi ${textSends} lần, lượt chắc chắn ${sure}, có thể ${maybe} ${JSON.stringify(mine.map(x => [x.status, x.reason_code]))}`)
      }
    }
    if (new Set(runs.map(x => x.account_id + x.question_key)).size !== runs.length) note('trùng câu hỏi trong DB')
    for (const run of runs) if (run.status === 'sending') note(`lượt ${run.id} còn treo "đang gửi"`)
    // Kiểm chặt theo lượt: câu hỏi của khách → lượt DB (mã tin cuối) → đúng quy tắc theo code so khớp → đúng câu đã gửi, đúng thứ tự trong đoạn chat.
    let clean = 0; const reason = {}
    const textOf = (rule, t) => ({ Giá: new RegExp('^Dạ '), Giờ: /^Shop mở/, Mẫu: /^Mẫu đây/, Icon: /^😀👍$/ })[rule]
    for (const q of questions.filter(x => x.at < end - 5000)) {
      const run = runs.find(x => x.account_id === q.acc && q.rows.some(o => o.id === x.question_key)); const want = matchOf(q.text); clean += 1
      // Lúc mở lại app / trang sập / mất mạng có thể mất câu đang chờ (trang chỉ phát lại tin cuối của mỗi đoạn chat).
      const near = Math.abs(q.at - restart) < 90_000 || (q.acc === 152 && marks.some(m => m.acc === 152 && Math.abs(q.at - m.at) < 60_000))
      const key = `${want ?? 'không khớp'}→${run ? run.status + (run.reason_code ? '/' + run.reason_code : '') : 'không có lượt'}`; reason[key] = (reason[key] || 0) + 1
      if (!run) {
        // Mở lại app: trang phát lại tin cuối của mỗi đoạn chat, nên câu hỏi còn là tin cuối lúc mở lại thì vẫn phải được xét.
        const lastId = q.rows.at(-1).id; const rows = worlds.get(q.acc).threads.get(q.uid).rows; const after = rows.slice(rows.findIndex(x => x.id === lastId) + 1).find(x => x.at < Math.max(restart, q.at) + 60_000)
        const waiting = q.at > restart - 150_000 && q.at < restart + 60_000 // có thể còn nằm trong hàng đợi lúc mở lại app
        if (!(near || (waiting && after)) || (Math.abs(q.at - restart) < 90_000 && !after)) note(`${q.acc}/${q.uid}: câu hỏi không có lượt nào ${JSON.stringify(q.text.slice(0, 60))} (${((q.at - restart) / 1000).toFixed(0)} giây so với lúc mở lại app)`)
        else reason['(mất vì khách nhắn tiếp trước khi app mở lại)'] = (reason['(mất vì khách nhắn tiếp trước khi app mở lại)'] || 0) + 1
        continue
      }
      // Lượt gộp thêm tin sau của cùng khách (khách hỏi tiếp trước khi hết thời gian chờ) thì so theo chữ thật của lượt.
      const real = run.question_text.length >= 500 ? q.text : run.question_text; const rule = matchOf(real)
      if (!rule && run.status !== 'no_match') note(`${q.acc}/${q.uid}: không khớp mà lượt ${run.status} ${JSON.stringify(real.slice(0, 80))}`)
      if (rule && run.status === 'no_match') note(`${q.acc}/${q.uid}: khớp "${rule}" mà ghi không khớp ${JSON.stringify(real.slice(0, 80))}`)
      if (rule && run.rule_name && run.rule_name !== rule) note(`${q.acc}/${q.uid}: chạy quy tắc ${run.rule_name}, đúng ra ${rule}`)
      // Đang gửi dở đúng lúc app tắt (câu có thể đã chờ trong hàng đợi hơn 90 giây): "Dừng giữa lúc gửi" và không gửi lại là đúng.
      const stopped = run.reason_code === 'app_stopped' && q.at > restart - 150_000 && q.at < restart
      if (rule && !q.staff && q.acc !== 160 && !near && !stopped && !['sent', 'skipped'].includes(run.status)) note(`${q.acc}/${q.uid}: khớp mà lượt ${run.status}/${run.reason_code} ${run.error_message ?? ''}`)
      if (rule && !q.staff && run.status === 'skipped' && run.reason_code !== 'staff_answered') note(`${q.acc}/${q.uid}: bỏ qua lạ ${run.reason_code}`)
    }
    for (const w of worlds.values()) for (const t of w.threads.values()) {
      const done = runs.filter(x => x.account_id === w.acc && x.conversation_key === t.uid && x.sent_at).sort((a, b) => a.sent_at - b.sent_at)
      const sure = done.every(x => x.status === 'sent') && !runs.some(x => x.account_id === w.acc && x.conversation_key === t.uid && x.status === 'send_failed' && x.steps.length)
      if (!sure) continue
      const sends = w.sends.filter(s => s.uid === t.uid); const texts = sends.filter(s => !s.images)
      if (texts.length !== done.length) { note(`${w.acc}/${t.uid}: ${done.length} lượt đã gửi mà có ${texts.length} câu trả lời`); continue }
      done.forEach((x, n) => { if (!textOf(x.rule_name, t).test(texts[n].text)) note(`${w.acc}/${t.uid}: lượt ${x.id} quy tắc ${x.rule_name} mà gửi ${JSON.stringify(texts[n].text.slice(0, 40))}`); if (x.customer_name !== t.name) note(`${w.acc}/${t.uid}: tên khách ghi "${x.customer_name}", thật là "${t.name}"`) })
      const pics = sends.filter(s => s.images).length; const wantPics = done.filter(x => x.rule_name === 'Mẫu').length; if (pics !== wantPics) note(`${w.acc}/${t.uid}: ${wantPics} lượt có ảnh mà gửi ảnh ${pics} lần`)
    }
    // Sau khi sửa quy tắc, câu trả lời mới dùng bản mới (trừ lượt đã xin gửi trước đó vài giây).
    const changed = marks.find(m => m.kind === 'sửa quy tắc')?.at
    if (changed) for (const acc of [135, 152, 160]) for (const s of worlds.get(acc).sends) if (s.at > changed + 15_000 && / v1 /.test(s.text)) note(`${acc}: sau khi sửa quy tắc vẫn gửi bản cũ: ${s.text.slice(0, 60)}`)
    latency.sort((a, b) => a - b)
    const by = runs.reduce((m, x) => { const k = x.status + (x.reason_code ? '/' + x.reason_code : ''); m[k] = (m[k] || 0) + 1; return m }, {})
    console.log(`\n${questions.length} câu hỏi, ${replies} lần bấm gửi, ${runs.length} lượt: ${JSON.stringify(by)}`)
    console.log(`câu hỏi kiểm chặt ${clean}: ${JSON.stringify(reason)}`)
    console.log(`từ tin cuối của khách tới lúc gửi: giữa ${(latency[Math.floor(latency.length / 2)] / 1000).toFixed(1)} giây, p95 ${(latency[Math.floor(latency.length * 0.95)] / 1000).toFixed(1)} giây, lâu nhất ${(latency.at(-1) / 1000).toFixed(1)} giây; cảnh báo ${JSON.stringify(warns)}`)
  } catch (e) { bad.push(String(e.stack || e)); console.log('LỖI', e) } finally { if (runtime) await runtime.stop().catch(() => {}); await db.end().catch(() => {}); cluster.stop() }
  finished = true
  console.log(bad.length ? `${bad.length} vấn đề` : 'sạch'); app.exit(bad.length ? 1 : 0)
}).catch(e => { console.error(e); process.exit(1) })

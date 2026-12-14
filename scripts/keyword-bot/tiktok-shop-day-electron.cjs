#!/usr/bin/env electron
// Giả lập một buổi bán hàng trên TikTok: bộ chạy thật + cửa sổ TikTok ẩn thật (tiktokDmSession.ts, block V782) + RPC V692/V782 thật trên PG17 + TikTok giả "sống"
// (tiktok/fake-tiktok-live.html, máy chủ giả đẩy khung protobuf như im-ws thật). Hai tài khoản, nhiều khách nhắn cùng lúc, nhân viên chen trả lời, người lạ
// (Chấp nhận), câu nhiều dòng (dán), ảnh, gửi lỗi / treo, trang sập, mất mạng, sửa quy tắc, DB mất, mở lại app. Không ra mạng, không dùng phiên thật.
// Kiểm: câu hỏi khớp được trả lời đúng một lần, đúng quy tắc, đúng người, đúng nội dung; nhân viên trả lời thì không gửi; không gửi tới uid lạ.
//   LC_ALL=C node_modules/.bin/electron scripts/keyword-bot/tiktok-shop-day-electron.cjs [--seed 1] [--minutes 5] [--customers 12]
'use strict'
const { app, session, BrowserWindow, nativeImage } = require('electron')
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const zlib = require('node:zlib')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const { WebSocketServer } = require('ws')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
requireFrom('pg').types.setTypeParser(20, Number)
const { FIXTURE, UP, TIKTOK_CLIENT, TIKTOK_FIXTURE, callRpc } = require('./db-fixture.cjs')
const V782 = require('../build-v782-sql.cjs')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const SEED = arg('seed', 1); const MINUTES = arg('minutes', 5); const CUSTOMERS = arg('customers', 12)
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tt-day-')))
app.on('window-all-closed', () => {})
let finished = false
app.on('will-quit', () => { if (!finished) { console.error('HỎNG: app thử bị tắt từ ngoài trước khi xong'); process.exitCode = 2 } })
globalThis.__xpaths = Object.assign(Object.fromEntries(V782.ELEMENTS.map(e => [e.name, e.xpath])), {
  tiktok_captcha: "//*[@id='captcha-verify-container' or @id='captcha-verify-container-main-page' or contains(@class,'captcha-verify') or contains(@class,'captcha_verify')] | //iframe[contains(@src,'captcha')]"
})
async function load(entry) {
  const out = await esbuild.build({ stdin: { resolveDir: ROOT, contents: entry }, bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'],
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'e', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export async function resolveXpathByName(n){ const x = globalThis.__xpaths[n]; if(!x) throw new Error("Element không tìm thấy: "+n); return x }', loader: 'js' })) } }] })
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const CH = 'tiktok_dm'
const r = rng(SEED * 9137); const pick = l => l[Math.floor(r() * l.length)]; const yes = p => r() < p
const NAMES = ['Nguyễn Thị Hoa', 'Trần Văn Bình', 'Lê $ơn', 'Phạm {Minh}', 'KE77299', 'Đặng Ánh 🌸', "O'Neil Trần", 'Bùi "Tèo"', 'Hồ A|B', 'Vũ Thuý', 'Cửa hàng #1', 'Lý Lan']
const ASK = ['giá bao nhiêu vậy shop', 'GIA sao b', 'bao nhiêu 1 cái ạ', 'báo giá mình với', 'Cho hỏi giá nhé 😀', 'mở cửa mấy giờ', 'cho xem mẫu đi', 'xem mẫu màu đen', 'alo', 'shop ơi',
  'còn hàng không', 'ok cảm ơn', '👍', 'giá này khiếu nại ở đâu', 'ship đi ĐN mấy ngày', 'x'.repeat(620) + ' giá 😀😀😀', 'dòng 1\ndòng 2 giá', 'icon thôi 😂😂', 'akabot thử']
const COND = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })
const RULES = version => [
  { name: 'Giá', isEnabled: true, conditions: [COND(['giá', 'bao nhiêu']), COND(['khiếu nại'], { operator: 'not_contains' })], matchWholeWord: true, matchIgnoreAccents: true, replyText: `Dạ #{FULL_NAME} ơi, {giá|bảng giá} v${version} ngày #{TODAY(dd/MM)} là 100k ạ 😀\nDòng hai`, minGapMinutes: 0, mediaFileIds: [] },
  { name: 'Giờ', isEnabled: true, conditions: [COND(['mở cửa', 'mấy giờ'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: `Shop mở 8h-21h v${version} nhé #{FULL_NAME}`, minGapMinutes: 0, mediaFileIds: [] },
  { name: 'Mẫu', isEnabled: true, conditions: [COND(['xem mẫu'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Mẫu đây ạ', minGapMinutes: 0, mediaFileIds: [1, 2] },
  { name: 'Icon', isEnabled: true, conditions: [COND(['icon'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: '😀👍', minGapMinutes: 0, mediaFileIds: [] }
]
// --- protobuf như im-ws / im-api thật ---
const varint = n => { let v = BigInt(n); const out = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b) } while (v); return Buffer.from(out) }
const field = (f, w, payload) => Buffer.concat([varint((f << 3) | w), w === 2 ? Buffer.concat([varint(payload.length), payload]) : payload])
const vInt = (f, n) => field(f, 0, varint(n)); const vStr = (f, s) => field(f, 2, Buffer.isBuffer(s) ? s : Buffer.from(String(s), 'utf8'))
const msgBuf = m => Buffer.concat([vStr(1, m.conv), vInt(3, m.id), vInt(6, m.type), vInt(7, m.sender), vStr(8, m.type === 7 ? JSON.stringify({ aweType: 0, text: m.text }) : m.type === 1802 ? '{"hack":"1"}' : '{}'), vInt(10, m.at)])
const pushFrame = list => Buffer.concat([vInt(1, 1), vStr(6, 'gzip'), vStr(8, zlib.gzipSync(Buffer.concat([vInt(1, 500), vStr(6, Buffer.concat(list.map(m => vStr(2, msgBuf(m)))))])))])
const restBody = list => Buffer.concat([vInt(1, 203), vStr(6, vStr(203, Buffer.concat(list.map(m => vStr(1, msgBuf(m))))))])

app.whenReady().then(async () => {
  const { TiktokDmSession, readTiktokDmListenConfig, KeywordBotRuntime, evaluateKeywordRule, keywordBotDbPayload } = await load([
    "export * from './src/main/services/keywordBot/tiktokDmSession'",
    "export { KeywordBotRuntime } from './src/main/services/keywordBot/keywordBotRuntime'",
    "export { evaluateKeywordRule } from './src/shared/keywordBotMatch'",
    "export { keywordBotDbPayload } from './src/shared/keywordBot'"
  ].join('\n'))
  const html = fs.readFileSync(path.join(__dirname, 'tiktok/fake-tiktok-live.html'), 'utf8')
  const cluster = startCluster({ port: 55783, label: 'aka-kb-tt-day-', timeoutMs: (MINUTES + 8) * 60_000 }); const db = await cluster.connect()
  const bad = []; const note = t => { bad.push(t); console.log('  HỎNG ' + t) }
  const ACCOUNTS = [14842, 14846]
  const OWN = { 14842: '6913855099128759297', 14846: '6913855099128759999' }
  let runtime = null
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' }); await new Promise(res => wss.on('listening', res)); const port = wss.address().port
  const sockets = new Map(); wss.on('connection', (ws, req) => { const acc = new URL(req.url, 'http://x').searchParams.get('acc'); if (!sockets.has(acc)) sockets.set(acc, new Set()); sockets.get(acc).add(ws); ws.on('close', () => sockets.get(acc).delete(ws)) })
  try {
    await db.query(FIXTURE); await db.query(UP); await db.query(TIKTOK_FIXTURE)
    await db.query("INSERT INTO public.auto_elements (name, xpath, category, is_builtin) VALUES ('tiktok_captcha', '//x', 'tiktok', true)")
    await db.query(V782.up)
    await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"},\"tiktok_dm\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
    await db.query("INSERT INTO public.auto_accounts VALUES (14846, 4, 1, 'TikTok hai', 'tiktok', 'đã đăng nhập', false, null)")
    const images = [0, 1].map(i => { const f = path.join(os.tmpdir(), `kb-tt-day-${process.pid}-${i}.png`); fs.writeFileSync(f, nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, i ? 200 : 60), { width: 16, height: 16 }).toPNG()); return f })
    // --- TikTok giả theo tài khoản -----------------------------------------------------------------------------------------
    const worlds = new Map(); let nextId = 7719100000000000000n
    for (const acc of ACCOUNTS) {
      const own = OWN[acc]
      const threads = new Map()
      for (let i = 0; i < CUSTOMERS; i += 1) {
        const uid = String(7040000000000000000n + BigInt(acc) * 1000n + BigInt(i))
        const name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + i : '')
        const conv = BigInt(uid) < BigInt(own) ? `0:1:${uid}:${own}` : `0:1:${own}:${uid}`
        threads.set(uid, { uid, name, unique: 'khach' + i, conv, stranger: i === 2, unread: 0, rows: [] })
      }
      const w = { acc, own, threads, offline: false, sends: [], failRate: acc === 14846 ? 0.1 : 0, accepts: 0, strange: [] }
      const push = list => { for (const ws of sockets.get(String(acc)) ?? []) { const f = pushFrame(list); ws.send(f); ws.send(f) } }
      w.add = (uid, who, text, extra = {}) => {
        const t = threads.get(uid); const at = Date.now(); const id = String(nextId++)
        const row = { id, own: who === 'me', text: extra.image ? null : text, image: !!extra.image, at, who, ...extra }
        t.rows.push(row); if (who === 'c') t.unread += 1
        if (!w.offline) push([{ conv: t.conv, id, type: extra.image ? 1802 : 7, sender: who === 'me' ? own : uid, text, at }])
        return row
      }
      worlds.set(acc, w)
      const ses = session.fromPartition(`persist:account_${acc}`)
      ses.protocol.handle('https', async request => {
        const url = new URL(request.url)
        if (w.offline) return Response.error()
        const json = v => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
        if (url.hostname.startsWith('im-api')) {
          // Tải lại tin lúc mở trang: tin 15 phút gần nhất của mọi đoạn chat.
          const list = []; for (const t of threads.values()) for (const x of t.rows) if (Date.now() - x.at < 15 * 60_000) list.push({ conv: t.conv, id: x.id, type: x.image ? 1802 : 7, sender: x.own ? own : t.uid, text: x.text ?? '', at: x.at })
          return new Response(restBody(list), { headers: { 'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*' } })
        }
        if (url.pathname === '/__fake/list') return json([...threads.values()].filter(t => t.rows.length && !t.stranger).map(t => ({ conv: t.conv, name: t.name, preview: (t.rows.at(-1).text ?? '📷').slice(0, 40), unread: t.unread })))
        if (url.pathname === '/__fake/thread') {
          const t = threads.get(url.searchParams.get('u'))
          if (!t) { w.strange.push(url.searchParams.get('u')); return json({ conv: '0:1:1:2', name: 'Lạ', unique: 'la', rows: [] }) }
          return json({ conv: t.conv, name: t.name, unique: t.unique, stranger: t.stranger, rows: t.rows.slice(-40).map(x => ({ id: x.failed ? '' : x.hang ? '' : x.id, own: x.own, text: x.text, image: x.image, warn: x.failed ? 'Không gửi được' : '' })) })
        }
        if (url.pathname === '/__fake/accept') { const body = JSON.parse(await request.text()); threads.get(body.uid).stranger = false; w.accepts += 1; return json({}) }
        if (url.pathname === '/__fake/send') {
          const body = JSON.parse(await request.text()); const t = threads.get(body.uid)
          if (!t) { w.strange.push(body.uid); return json({ failed: true }) }
          const failed = yes(w.failRate); const hang = !failed && yes(w.failRate / 2)
          const lastCustomer = t.rows.filter(x => x.who === 'c').at(-1)
          const rows = body.images ? Array.from({ length: body.images }, () => w.add(t.uid, 'me', '', { image: true, bot: true, failed, hang })) : [w.add(t.uid, 'me', body.text, { bot: true, failed, hang })]
          t.unread = 0
          // TikTok còn đẩy một gói "của mình" không hiện trong khung chat sau khi gửi.
          push([{ conv: t.conv, id: String(nextId++), type: 50, sender: own, text: '', at: Date.now() }])
          w.sends.push({ uid: t.uid, text: body.text ?? '', images: body.images ?? 0, at: Date.now(), failed, hang, lastCustomer })
          return json(failed ? { failed: true } : { id: rows[0].id, ids: rows.map(x => x.id), hang })
        }
        if (url.hostname === 'www.tiktok.com' && url.pathname === '/messages') return new Response(html.split('__OWN__').join(own).split('__ACC__').join(String(acc)), { headers: { 'content-type': 'text/html; charset=utf-8' } })
        return new Response('', { status: 404 })
      })
      await ses.cookies.set({ url: 'https://www.tiktok.com/', domain: '.tiktok.com', name: 'sessionid', value: 'x' + acc, expirationDate: Date.now() / 1000 + 86400, secure: true, httpOnly: true })
    }
    // --- RPC, bot ------------------------------------------------------------------------------------------------------------
    let queue = Promise.resolve(); let rpcDown = false
    const rpc = (action, payload = {}) => { if (rpcDown) return Promise.reject(new Error('fetch failed')); const p = queue.then(() => callRpc(db, 4, action, keywordBotDbPayload(payload), TIKTOK_CLIENT)); queue = p.catch(() => {}); return p.then(v => { if (!v.ok) throw Object.assign(new Error(v.message), { code: v.code }); return v.data }) }
    const target = id => ({ accountId: id, channel: CH, endpointKey: '', isEnabled: true, waitSeconds: 5 })
    let version = 1
    const bot = (await rpc('create', { name: 'Shop TikTok', isEnabled: true, accounts: ACCOUNTS.map(target), rules: RULES(1) })).bot
    const real = await readTiktokDmListenConfig(V782.BLOCKS[0].code)
    const config = { ...real, url: real.url + '&wsport=' + port, ws: /^ws:\/\/127\.0\.0\.1:\d+\/ws\/v2/ }
    const blocks = { listenConfig: async () => config, replyCode: async () => V782.BLOCKS[1].code }
    const warns = {}
    const boot = () => { runtime = new KeywordBotRuntime({ active: () => true, canStartWork: () => true, mono: () => performance.now(), sleep, loadConfig: () => rpc('runner_config'), reserve: p => rpc('runner_reserve', { ...p, runner: 'day' }), report: p => rpc('runner_report', p), log: items => rpc('runner_log', { items, runner: 'day' }), isRpcMissing: () => false,
      createSession: t => new TiktokDmSession(t.accountId, { blocks, isSessionPrepared: () => true }), loadMedia: async media => ({ files: media.map((_m, i) => images[i]), items: media, failed: [], cleanup() {} }), newRequestKey: () => require('node:crypto').randomUUID(), onStates: () => {}, warn: (k, d) => { warns[k] = (warns[k] || 0) + 1; if (process.env.KB_VERBOSE) console.log('   cảnh báo', k, JSON.stringify(d).slice(0, 200)) } }); runtime.start() }
    boot()
    for (let i = 0; i < 60 && !(runtime.states().items.length === ACCOUNTS.length && runtime.states().items.every(x => x.state === 'running')); i += 1) await sleep(1000)
    if (!runtime.states().items.every(x => x.state === 'running') || runtime.states().items.length !== ACCOUNTS.length) note('không mở đủ tài khoản: ' + JSON.stringify(runtime.states()))
    const windows = () => BrowserWindow.getAllWindows()
    // --- Khách ---------------------------------------------------------------------------------------------------------------
    const start = Date.now(); const end = start + MINUTES * 60_000; const questions = []
    const matchOf = text => { for (const x of RULES(1)) if (evaluateKeywordRule(x, text).matched) return x.name; return null }
    const customerLoop = async (w, t, index) => {
      await sleep(r() * 20_000)
      while (Date.now() < end) {
        const texts = Array.from({ length: yes(0.35) ? 2 + Math.floor(r() * 2) : 1 }, () => pick(ASK)); const rows = []
        for (const text of texts) { if (yes(0.08)) w.add(t.uid, 'c', '', { image: true }); rows.push(w.add(t.uid, 'c', text)); await sleep(300 + r() * 2500) }
        const q = { acc: w.acc, uid: t.uid, rows, text: rows.map(x => x.text).join('\n'), at: Date.now(), staff: false }
        if (yes(0.12)) { await sleep(500 + r() * 2500); w.add(t.uid, 'me', 'NV trả lời ' + index); t.unread = 0; q.staff = true }
        questions.push(q)
        const wait = Date.now(); const before = w.sends.filter(s => s.uid === t.uid).length
        while (Date.now() < end + 60_000 && Date.now() - wait < 45_000) { await sleep(500); if (w.sends.filter(s => s.uid === t.uid).length > before) { await sleep(5000); break } if (q.staff && Date.now() - wait > 10_000) break; if (!matchOf(q.text) && Date.now() - wait > 12_000) break }
        await sleep(2000 + r() * 12_000)
      }
    }
    const loops = []
    for (const w of worlds.values()) { let i = 0; for (const t of w.threads.values()) loops.push(customerLoop(w, t, i++)) }
    // --- Sự cố -----------------------------------------------------------------------------------------------------------------
    const marks = []; const mark = (acc, kind) => { marks.push({ acc, kind, at: Date.now() }); console.log(`   ${((Date.now() - start) / 1000).toFixed(0)}s ${kind}${acc ? ' ' + acc : ''}`) }
    const listener = acc => windows().find(x => x.webContents.session === session.fromPartition(`persist:account_${acc}`) && !new URL(x.webContents.getURL() || 'https://x/').searchParams.get('u') && /\/messages/.test(x.webContents.getURL()))
    const events = (async () => {
      const at = async f => { const t = start + f * MINUTES * 60_000; while (Date.now() < t) await sleep(200) }
      await at(0.2); mark(14846, 'sập trang nghe'); listener(14846)?.webContents.forcefullyCrashRenderer()
      await at(0.3); mark(14846, 'mất mạng 12 giây'); worlds.get(14846).offline = true; for (const ws of sockets.get('14846') ?? []) ws.terminate(); await sleep(12_000); worlds.get(14846).offline = false
      await at(0.45); mark(0, 'sửa quy tắc'); version = 2; const v = await rpc('get', { botId: bot.id }); await rpc('save', { botId: bot.id, expectedRevision: v.revision, name: v.name, isEnabled: true, replyWhenStaffAnswered: false, rules: RULES(2).map(x => ({ ...x, id: v.rules.find(o => o.name === x.name).id })) }); await runtime.reload()
      await at(0.6); mark(0, 'DB mất 8 giây'); rpcDown = true; await sleep(8000); rpcDown = false
      await at(0.7); mark(0, 'mở lại app'); await runtime.stop(); if (windows().length) note(`dừng bộ chạy còn ${windows().length} cửa sổ`); boot()
    })()
    await Promise.all([...loops, events])
    for (let i = 0, same = 0, last = ''; i < 60 && same < 6; i += 1) {
      await sleep(5000)
      const now = JSON.stringify((await db.query("SELECT count(*) n, count(*) FILTER (WHERE status = 'sending') s, max(updated_at) u FROM public.auto_keyword_bot_runs")).rows[0])
      same = now === last && /"s":"?0"?/.test(now) ? same + 1 : 0; last = now
    }
    const peak = windows().length; if (peak > ACCOUNTS.length * 2) note(`quá 2 cửa sổ mỗi tài khoản: ${peak}`)
    await runtime.stop(); if (windows().length) note(`kết thúc còn ${windows().length} cửa sổ`)
    // --- Kiểm --------------------------------------------------------------------------------------------------------------------
    const runs = (await db.query('SELECT * FROM public.auto_keyword_bot_runs ORDER BY id')).rows
    const today = new Date(Date.now() + 7 * 3600e3).toISOString(); const dm = `${today.slice(8, 10)}/${today.slice(5, 7)}`
    const restart = marks.find(m => m.kind === 'mở lại app')?.at ?? Infinity; let replies = 0; const latency = []
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    for (const w of worlds.values()) {
      if (w.strange.length) note(`${w.acc}: mở / gửi tới uid lạ ${JSON.stringify(w.strange.slice(0, 5))}`)
      for (const t of w.threads.values()) {
        const sends = w.sends.filter(s => s.uid === t.uid); const mine = runs.filter(x => x.account_id === w.acc && x.conversation_key === t.uid)
        for (const s of sends) {
          replies += 1
          const ok = s.images ? s.text === '' && s.images === 2 : new RegExp(`^Dạ ${esc(t.name)} ơi, (giá|bảng giá) v[12] ngày ${dm} là 100k ạ 😀\\nDòng hai$`).test(s.text) || new RegExp(`^Shop mở 8h-21h v[12] nhé ${esc(t.name)}$`).test(s.text) || s.text === 'Mẫu đây ạ' || s.text === '😀👍'
          if (!ok) note(`${w.acc}/${t.uid} (${t.name}): nội dung lạ ${JSON.stringify(s.text)} ảnh ${s.images}`)
          if (s.lastCustomer) latency.push(s.at - s.lastCustomer.at)
        }
        const textSends = sends.filter(s => !s.images).length; const count = f => mine.filter(f).length
        const sure = count(x => ['sent', 'partial'].includes(x.status)); const maybe = count(x => x.status === 'send_unknown' || (x.status === 'send_failed' && x.steps.some(p => p.status === 'failed' && p.text)))
        if (textSends < sure || textSends > sure + maybe) note(`${w.acc}/${t.uid}: bấm gửi ${textSends} lần, lượt chắc chắn ${sure}, có thể ${maybe} ${JSON.stringify(mine.map(x => [x.status, x.reason_code]))}`)
      }
    }
    if (new Set(runs.map(x => x.account_id + ':' + x.question_key)).size !== runs.length) note('trùng câu hỏi trong DB')
    for (const run of runs) if (run.status === 'sending') note(`lượt ${run.id} còn treo "đang gửi"`)
    let clean = 0; const reason = {}
    for (const q of questions.filter(x => x.at < end - 5000)) {
      const run = runs.find(x => x.account_id === q.acc && q.rows.some(o => o.id === x.question_key)); const want = matchOf(q.text); clean += 1
      const key = `${want ?? 'không khớp'}→${run ? run.status + (run.reason_code ? '/' + run.reason_code : '') : 'không có lượt'}`; reason[key] = (reason[key] || 0) + 1
      // TikTok tải lại mọi tin 15 phút gần nhất lúc mở trang: câu hỏi không được mất kể cả lúc app mở lại / trang sập / mất mạng (khác Messenger).
      if (!run) {
        // Tin tải lại sau sự cố cùng lúc với câu sau của khách thì được gom chung một lượt (mã tin cuối là của câu sau): câu không mất.
        const merged = runs.find(x => x.account_id === q.acc && x.conversation_key === q.uid && Number(x.question_last_at) >= q.rows.at(-1).at
          && q.rows.every(o => x.question_text.includes(o.text.slice(0, 40))))
        if (merged) { reason['(gom chung với câu sau)'] = (reason['(gom chung với câu sau)'] || 0) + 1; continue }
        note(`${q.acc}/${q.uid}: câu hỏi không có lượt nào ${JSON.stringify(q.text.slice(0, 60))} (${((q.at - restart) / 1000).toFixed(0)} giây so với lúc mở lại app)`); continue
      }
      const real = run.question_text.length >= 500 ? q.text : run.question_text; const rule = matchOf(real)
      if (!rule && run.status !== 'no_match') note(`${q.acc}/${q.uid}: không khớp mà lượt ${run.status} ${JSON.stringify(real.slice(0, 80))}`)
      if (rule && run.status === 'no_match') note(`${q.acc}/${q.uid}: khớp "${rule}" mà ghi không khớp ${JSON.stringify(real.slice(0, 80))}`)
      if (rule && run.rule_name && run.rule_name !== rule) note(`${q.acc}/${q.uid}: chạy quy tắc ${run.rule_name}, đúng ra ${rule}`)
      const stopped = run.reason_code === 'app_stopped' && q.at > restart - 150_000 && q.at < restart
      if (rule && !q.staff && q.acc !== 14846 && !stopped && !['sent', 'skipped'].includes(run.status)) note(`${q.acc}/${q.uid}: khớp mà lượt ${run.status}/${run.reason_code} ${run.error_message ?? ''}`)
      if (rule && !q.staff && run.status === 'skipped' && run.reason_code !== 'staff_answered') note(`${q.acc}/${q.uid}: bỏ qua lạ ${run.reason_code}`)
      if (rule && q.staff && run.status === 'sent') note(`${q.acc}/${q.uid}: nhân viên đã trả lời mà bot vẫn gửi ${JSON.stringify(q.text.slice(0, 40))}`)
    }
    for (const w of worlds.values()) for (const t of w.threads.values()) {
      const done = runs.filter(x => x.account_id === w.acc && x.conversation_key === t.uid && x.status === 'sent')
      for (const x of done) if (x.customer_name !== t.name) note(`${w.acc}/${t.uid}: tên khách ghi "${x.customer_name}", thật là "${t.name}"`)
    }
    const changed = marks.find(m => m.kind === 'sửa quy tắc')?.at
    if (changed) for (const w of worlds.values()) for (const s of w.sends) if (s.at > changed + 15_000 && / v1 /.test(s.text)) note(`${w.acc}: sau khi sửa quy tắc vẫn gửi bản cũ: ${s.text.slice(0, 60)}`)
    const strangerAccepted = [...worlds.values()].reduce((n, w) => n + w.accepts, 0)
    latency.sort((a, b) => a - b)
    const by = runs.reduce((m, x) => { const k = x.status + (x.reason_code ? '/' + x.reason_code : ''); m[k] = (m[k] || 0) + 1; return m }, {})
    console.log(`\n${questions.length} câu hỏi, ${replies} lần bấm gửi, ${runs.length} lượt, ${strangerAccepted} lần Chấp nhận: ${JSON.stringify(by)}`)
    console.log(`câu hỏi kiểm chặt ${clean}: ${JSON.stringify(reason)}`)
    console.log(`từ tin cuối của khách tới lúc gửi: giữa ${(latency[Math.floor(latency.length / 2)] / 1000).toFixed(1)} giây, p95 ${(latency[Math.floor(latency.length * 0.95)] / 1000).toFixed(1)} giây, lâu nhất ${(latency.at(-1) / 1000).toFixed(1)} giây; cảnh báo ${JSON.stringify(warns)}`)
  } catch (e) { bad.push(String(e.stack || e)); console.log('LỖI', e) } finally { if (runtime) await runtime.stop().catch(() => {}); wss.close(); await db.end().catch(() => {}); cluster.stop() }
  finished = true
  console.log(bad.length ? `${bad.length} vấn đề` : 'sạch'); app.exit(bad.length ? 1 : 0)
}).catch(e => { console.error(e); process.exit(1) })

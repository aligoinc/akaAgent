#!/usr/bin/env node
// Bộ chạy thật (KeywordBotRuntime) + RPC V692 thật trên PostgreSQL 17 + Messenger mô phỏng, có chèn lỗi: mất mạng trước / sau khi DB ghi, app chết giữa chừng,
// dừng êm, trang tải lại (mất tin), tắt / sửa / xoá bot, loại trừ khách, nhân viên trả lời chen, Facebook hạn chế, gửi không rõ kết quả.
//   CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/keyword-bot/e2e-fuzz.cjs [--seeds 8] [--seed 5] [--steps 220]
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const { startCluster, requireFrom } = require('../fixtures/campaign-outcome-engine/pg-fixture.cjs')
const { Client, types } = requireFrom('pg')
types.setTypeParser(20, Number)
const { FIXTURE, UP, callRpc } = require('./db-fixture.cjs')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'] })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const { KeywordBotRuntime } = load('src/main/services/keywordBot/keywordBotRuntime.ts')
const { evaluateKeywordRule } = load('src/shared/keywordBotMatch.ts')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const STEPS = arg('steps', 220)
const ACCOUNTS = [135, 152, 149]
const CHANNEL = 'facebook_messenger'

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const KW = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })
const TEXTS = ['giá bao nhiêu vậy', 'shop ơi', 'mở cửa mấy giờ', 'GIA sao shop', 'cho xin địa chỉ', 'giá này khiếu nại', 'ship không', 'chào', '👍', 'bao nhiêu 1 cái', 'mở cửa chưa, giá sao']

class World {
  constructor(db, seed) {
    this.db = db; this.rand = rng(seed); this.now = 1000; this.real0 = Date.now(); this.pending = 0; this.faults = true
    this.chats = new Map()      // key acc:uid -> [{ who:'c'|'staff'|'bot', text, at, id, run? }]
    this.sends = []             // lần bấm gửi thật ở Messenger
    this.waiters = []; this.sessions = new Set(); this.generation = 0; this.seq = 0; this.waiting = new Set()
    this.reserved = new Map()
    this.start()
  }
  pick(list) { return list[Math.floor(this.rand() * list.length)] }
  chance(p) { return this.rand() < p }
  /** Giờ mô phỏng: DB chạy giờ thật nên mọi mốc gửi xuống DB được dời về giờ thật tương ứng. */
  sim() { return this.real0 + this.now }
  shift() { return this.sim() - Date.now() }
  async rpc(action, payload = {}) {
    this.pending += 1
    try {
      if (this.faults && this.chance(0.04)) throw Object.assign(new Error('fetch failed'), { code: 'network' })
      const body = { ...payload }
      // Đối chứng (KB_MUTATE): bài thử phải bắt được khi khoá chống trùng hỏng / báo kết quả sai.
      if (process.env.KB_MUTATE === 'dup' && action === 'runner_reserve') body.questionKey += '#' + (++this.seq)
      if (process.env.KB_MUTATE === 'report' && action === 'runner_report' && this.chance(0.2)) body.status = 'send_failed'
      for (const key of ['questionFirstAt', 'questionLastAt']) if (body[key] !== undefined) body[key] = Math.round(body[key] - this.shift())
      if (Array.isArray(body.items)) body.items = body.items.map(item => ({ ...item, questionFirstAt: Math.round(item.questionFirstAt - this.shift()), questionLastAt: Math.round(item.questionLastAt - this.shift()) }))
      const run = this.dbQueue = (this.dbQueue ?? Promise.resolve()).catch(() => {}).then(() => callRpc(this.db, 4, action, body))
      const value = await run
      if (this.faults && this.chance(0.04)) throw Object.assign(new Error('fetch failed (mất câu trả lời)'), { code: 'network' })
      if (!value.ok) throw Object.assign(new Error(value.message), { code: value.code })
      const data = value.data
      if (action === 'runner_reserve' && data.decision === 'send') this.reserved.set(`${body.accountId}:${body.conversationKey}`, { runId: data.runId, questionKey: body.questionKey, at: Date.now() })
      if (action === 'runner_config') { data.now = new Date(this.sim()).toISOString(); for (const t of data.targets) if (t.pausedUntil) t.pausedUntil = new Date(Date.parse(t.pausedUntil) + this.shift()).toISOString() }
      if (action === 'runner_report' && data?.pausedUntil) data.pausedUntil = new Date(Date.parse(data.pausedUntil) + this.shift()).toISOString()
      return data
    } finally { this.pending -= 1 }
  }
  start() {
    const world = this
    const generation = ++this.generation
    const alive = () => generation === this.generation
    const guard = fn => async (...a) => { if (!alive()) return new Promise(() => {}); const r = await fn(...a); if (!alive()) return new Promise(() => {}); return r }
    this.runtime = new KeywordBotRuntime({
      active: () => true, canStartWork: () => true, mono: () => this.now,
      sleep: () => new Promise(r => setTimeout(r, 400)),
      loadConfig: guard(() => this.rpc('runner_config')),
      reserve: guard(p => this.rpc('runner_reserve', { ...p, runner: 'g' + generation })),
      report: guard(p => this.rpc('runner_report', p)),
      log: guard(items => this.rpc('runner_log', { items, runner: 'g' + generation })),
      isRpcMissing: () => false,
      createSession: target => world.session(target, alive),
      loadMedia: async () => ({ files: [], items: [], failed: [], cleanup() {} }),
      newRequestKey: () => `00000000-0000-4000-8000-${String(++this.seq).padStart(12, '0')}`,
      onStates: () => {}, random: () => 0
    })
    this.runtime.start()
    clearInterval(this.runtime.timer)
  }
  session(target, alive) {
    const world = this
    const s = {
      target, open: false, items: [], destroyed: false,
      async identity() { return 'ok' },
      async openListener() {
        if (world.faults && world.chance(0.1)) throw new Error('mở trang lỗi')
        s.open = true; s.items = []
        // Trang vừa mở phát lại tin cuối của từng đoạn chat.
        for (const [key, rows] of world.chats) { const [acc, uid] = key.split(':'); const last = rows[rows.length - 1]; if (Number(acc) === target.accountId && last) s.items.push(world.item(uid, last, 'cache-invalidation')) }
      },
      isListenerOpen: () => s.open,
      async drain() { if (!s.open) throw new Error('đóng'); const items = s.items.splice(0); return { href: 'https://www.facebook.com/messages/', ready: 'complete', installed: true, packets: 1, items } },
      async probe() { return { threads: 0, unread: [] } },
      closeListener() { s.open = false; s.items = [] },
      async captureListener() {},
      closeIdleSender() {},
      destroy() { s.destroyed = true; s.open = false; world.sessions.delete(s) },
      send: (input, signal) => world.send(target, input, signal, alive)
    }
    this.sessions.add(s)
    return s
  }
  item(uid, row, source) { return { uid, from: row.who === 'c' ? uid : '999', type: row.who === 'c' ? (row.image ? 'participantSendImage' : 'participantSendText') : 'currentUserSendText', text: row.text, id: row.id, source } }
  rows(acc, uid) { const key = `${acc}:${uid}`; if (!this.chats.has(key)) this.chats.set(key, []); return this.chats.get(key) }
  say(acc, uid, who, text, extra = {}) {
    const row = { who, text, at: this.sim(), id: `${uid}@msgr.${(BigInt(Math.round(this.sim())) << 22n) + BigInt(++this.seq)}`, ...extra }
    this.rows(acc, uid).push(row)
    for (const s of this.sessions) if (s.open && s.target.accountId === acc) s.items.push(this.item(uid, row, 'realtime-update'))
    return row
  }
  wait(seconds) { return new Promise(resolve => this.waiters.push({ at: this.now + seconds * 1000, resolve })) }
  async send(target, input, signal, alive) {
    const acc = target.accountId
    const reserved = this.reserved.get(`${acc}:${input.uid}`)
    let aborted = signal.aborted
    signal.addEventListener('abort', () => { aborted = true; for (const w of this.waiters) if (w.signal === signal) w.resolve() })
    const pause = seconds => new Promise(resolve => this.waiters.push({ at: this.now + seconds * 1000, resolve, signal }))
    await pause(1 + Math.floor(this.rand() * 4))
    if (!alive()) return new Promise(() => {})
    if (aborted) return { outcome: 'failed', reason: 'app_stopped', customerName: null, steps: [] }
    const kind = this.faults ? this.rand() : 1
    if (kind < 0.05) return { outcome: 'failed', reason: 'conversation_unavailable', customerName: null, steps: [] }
    if (kind < 0.07) throw new Error('block hỏng')
    const rows = this.rows(acc, input.uid)
    if (!input.replyWhenStaffAnswered) {
      let anchor = -1
      rows.forEach((r, i) => { if (r.who === 'c' && r.text === input.questionText) anchor = i })
      const staff = rows.slice(anchor + 1).some(r => r.who !== 'c' && !input.botTexts.some(t => t.replace(/\s+/g, ' ') === r.text.replace(/\s+/g, ' ')))
      if (staff) return { outcome: 'staff_answered', reason: 'staff_answered', customerName: 'Khách', steps: [] }
    }
    if (kind < 0.09) return { outcome: 'failed', reason: 'request_limit', customerName: 'Khách', steps: [{ kind: 'text', status: 'failed' }] }
    const text = input.render('Khách')
    const row = this.say(acc, input.uid, 'bot', text, { questionText: input.questionText })
    this.sends.push({ acc, uid: input.uid, row, runId: reserved.runId, questionKey: reserved.questionKey, questionText: input.questionText, generation: this.generation, at: this.sim() })
    await pause(1 + Math.floor(this.rand() * 3))
    if (!alive()) return new Promise(() => {})
    if (aborted) return { outcome: 'unknown', reason: 'app_stopped', customerName: 'Khách', steps: [{ kind: 'text', status: 'unknown', text }] }
    if (kind < 0.13) return { outcome: 'unknown', reason: 'send_unknown', customerName: 'Khách', steps: [{ kind: 'text', status: 'unknown', text }] }
    return { outcome: 'sent', reason: null, customerName: 'Khách', steps: [{ kind: 'text', status: 'sent', text }] }
  }
  async settle() {
    for (let quiet = 0; quiet < 3;) { await new Promise(r => setImmediate(r)); quiet = this.pending === 0 ? quiet + 1 : 0 }
  }
  async tick(seconds = 1) {
    for (let i = 0; i < seconds; i += 1) {
      this.now += 1000
      const due = this.waiters.filter(w => w.at <= this.now); this.waiters = this.waiters.filter(w => w.at > this.now)
      due.forEach(w => w.resolve())
      const t = this.runtime.tick()
      await Promise.race([t, new Promise(r => setTimeout(r, 2000))])
      await this.settle()
    }
  }
  async stop() {
    const p = this.runtime.stop()
    for (let i = 0; i < 8; i += 1) { this.now += 1000; const due = this.waiters.splice(0); due.forEach(w => w.resolve()); await this.settle() }
    await p; await this.settle()
  }
  crash() { this.generation += 1; for (const s of [...this.sessions]) s.destroy(); this.waiters = []; this.runtime.started = false; clearInterval(this.runtime.timer); this.start() }
}

async function runSeed(cluster, seed) {
  const name = `kb_${seed}_${Date.now()}`
  const admin = await cluster.connect()
  await admin.query(`CREATE DATABASE ${name}`)
  const db = new Client({ host: cluster.temp, port: 55693, user: 'postgres', database: name })
  await db.connect()
  for (const sql of [FIXTURE.replace(/CREATE ROLE [^;]+;/g, m => `DO $r$ BEGIN ${m} EXCEPTION WHEN duplicate_object THEN NULL; END $r$;`), UP]) await db.query(sql)
  await db.query("UPDATE public.auto_system_settings SET value = '{\"channels\":{\"facebook_messenger\":{\"audience\":\"all\"}}}' WHERE key = 'keyword_bot'")
  await db.query("UPDATE public.auto_accounts SET login_status = 'đã đăng nhập'")
  const ok = async (action, payload) => { const v = await callRpc(db, 4, action, payload); assert.equal(v.ok, true, action + ' ' + JSON.stringify(v)); return v.data }
  const rules = gap => [
    { name: 'Giá', isEnabled: true, conditions: [KW(['giá', 'bao nhiêu']), KW(['khiếu nại'], { operator: 'not_contains' })], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ giá 100k', minGapMinutes: gap, mediaFileIds: [] },
    { name: 'Giờ', isEnabled: true, conditions: [KW(['mở cửa'])], matchWholeWord: true, matchIgnoreAccents: true, replyText: 'Dạ 8h tới 21h', minGapMinutes: 0, mediaFileIds: [] }
  ]
  const target = (id, extra = {}) => ({ accountId: id, channel: CHANNEL, endpointKey: '', isEnabled: true, waitSeconds: 5 + (id % 3) * 5, ...extra })
  const r = rng(seed * 7919)
  const gap = seed % 3 === 0 ? 60 : 0
  const bot = (await ok('create', { name: 'Một', isEnabled: true, accounts: [target(135), target(152)], rules: rules(gap) })).bot.id
  const bot2 = (await ok('create', { name: 'Hai', isEnabled: true, accounts: [target(149)], rules: rules(0) })).bot.id
  const w = new World(db, seed)
  await w.tick(20)
  const uids = ['100100', '100200', '100300', '100400']
  const excluded = new Map()
  const disabledAt = []
  let counts = { msg: 0, staff: 0, crash: 0, stop: 0, drop: 0, edit: 0 }
  for (let step = 0; step < STEPS; step += 1) {
    const p = r()
    const acc = ACCOUNTS[Math.floor(r() * 3)]; const uid = uids[Math.floor(r() * uids.length)]
    if (p < 0.4) { counts.msg += 1; w.say(acc, uid, 'c', TEXTS[Math.floor(r() * TEXTS.length)]) }
    else if (p < 0.44) w.say(acc, uid, 'c', '', { image: true })
    else if (p < 0.52) { counts.staff += 1; w.say(acc, uid, 'staff', 'nhân viên trả lời ' + step) }
    else if (p < 0.535) { counts.crash += 1; w.crash() }
    else if (p < 0.55) { counts.stop += 1; await w.stop(); w.generation += 1; w.start() }
    else if (p < 0.57) { counts.drop += 1; for (const s of w.sessions) if (s.target.accountId === acc) { s.closeListener() } }
    else if (p < 0.6) {
      counts.edit += 1
      const id = r() < 0.5 ? bot : bot2
      const v = await ok('get', { botId: id })
      const kind = r()
      if (kind < 0.4) { const on = !v.isEnabled; await ok('set_enabled', { botId: id, isEnabled: on }) }
      else if (kind < 0.8) { const next = rules(id === bot ? gap : 0); if (r() < 0.5) next.reverse(); await ok('save', { botId: id, expectedRevision: v.revision, name: v.name, isEnabled: true, replyWhenStaffAnswered: r() < 0.3, rules: next.map((x, i) => ({ ...x, id: v.rules.find(o => o.name === x.name)?.id ?? null })) }) }
      else { await ok('save_accounts', { botId: id, expected: v.accounts.map(a => `${a.accountId}:${a.channel}:${a.endpointKey}`), accounts: v.accounts.map(a => ({ ...a, isEnabled: r() < 0.7 })) }) }
      // Trang lưu xong thì bộ chạy đọc lại; đôi khi lượt đọc lại hỏng.
      if (r() < 0.8) void w.runtime.reload().catch(() => {})
    } else if (p < 0.61) {
      const run = (await db.query("SELECT id, account_id, customer_key FROM public.auto_keyword_bot_runs WHERE customer_key IS NOT NULL ORDER BY random() LIMIT 1")).rows[0]
      if (run && !excluded.has(`${run.account_id}:${run.customer_key}`)) { await ok('exclusion_add', { runId: run.id }); excluded.set(`${run.account_id}:${run.customer_key}`, w.sends.length) }
    }
    await w.tick(1 + Math.floor(r() * 4))
    if (step % 37 === 36) { for (const acc2 of ACCOUNTS) await callRpc(db, 4, 'resume', { accountId: acc2, channel: CHANNEL, endpointKey: '' }) }
  }
  // Hết lỗi: bật lại mọi thứ, để lắng.
  const beforeFinal = w.sends.length
  w.faults = false
  for (const id of [bot, bot2]) {
    const v = await ok('get', { botId: id })
    await ok('save_accounts', { botId: id, expected: v.accounts.map(a => `${a.accountId}:${a.channel}:${a.endpointKey}`), accounts: v.accounts.map(a => ({ ...a, isEnabled: true })) })
    await ok('save', { botId: id, expectedRevision: v.revision, name: v.name, isEnabled: true, replyWhenStaffAnswered: false, rules: rules(0).map(x => ({ ...x, id: v.rules.find(o => o.name === x.name)?.id ?? null })) })
  }
  for (const acc of ACCOUNTS) await ok('resume', { accountId: acc, channel: CHANNEL, endpointKey: '' })
  await w.runtime.reload()
  await w.tick(120)
  const before = w.sends.length
  for (const acc of ACCOUNTS) for (const uid of uids) w.say(acc, uid, 'c', 'giá bao nhiêu nhỉ')
  await w.tick(120)
  const bad = []
  // L: hết lỗi thì mỗi khách nhắn đúng một câu khớp được trả lời đúng một lần (khách bị loại trừ thì không).
  for (const acc of ACCOUNTS) for (const uid of uids) {
    const n = w.sends.slice(before).filter(s => s.acc === acc && s.uid === uid).length
    const want = excluded.has(`${acc}:${uid}`) ? 0 : 1
    if (n !== want) bad.push(`L ${acc}/${uid}: gửi ${n}, mong ${want}; trạng thái ${JSON.stringify(w.runtime.states().items.filter(i => i.accountId === acc))}`)
  }
  const runs = (await db.query('SELECT * FROM public.auto_keyword_bot_runs ORDER BY id')).rows
  const byRun = new Map()
  const lastQuestion = new Map()
  for (const s of w.sends) {
    const rows = w.rows(s.acc, s.uid); const i = rows.indexOf(s.row); const q = rows.findIndex(o => o.id === s.questionKey); const chat = `${s.acc}:${s.uid}`
    // A: mỗi câu hỏi trả lời tối đa một lần, và chỉ trả lời câu mới hơn câu đã trả lời.
    if (q < 0 || q >= i || rows[q].who !== 'c') bad.push(`A ${chat}: lần gửi không gắn với tin khách`)
    if (q <= (lastQuestion.get(chat) ?? -1)) bad.push(`A ${chat}: trả lời lại câu cũ "${s.questionText}"`)
    lastQuestion.set(chat, q)
    // B: mỗi lần bấm gửi có đúng một lượt ở DB.
    const run = runs.find(x => x.id === s.runId)
    if (!run || run.question_key !== s.questionKey || run.account_id !== s.acc || run.conversation_key !== s.uid) { bad.push(`B ${chat}: lượt DB lệch`); continue }
    if (byRun.has(run.id)) bad.push(`B ${chat}: lượt ${run.id} gửi hai lần`)
    byRun.set(run.id, s)
    // C: câu hỏi là các tin khách liền nhau; quy tắc ghi ở lượt khớp câu hỏi và đúng câu trả lời của nó.
    const rule = rules(0).find(x => x.name === run.rule_name)
    if (!rule || rule.replyText !== s.row.text || !evaluateKeywordRule(rule, run.question_text).matched) bad.push(`C ${chat}: "${s.row.text}" / quy tắc ${run.rule_name} / hỏi ${JSON.stringify(run.question_text)}`)
    const lines = run.question_text.split('\n')
    const texts = rows.slice(0, q + 1).filter(o => o.who === 'c' && !o.image).map(o => o.text)
    if (texts.slice(-lines.length).join('\n') !== run.question_text) bad.push(`C ${chat}: câu hỏi ${JSON.stringify(run.question_text)} không phải ${lines.length} tin cuối ${JSON.stringify(texts.slice(-lines.length))}`)
    // S: không bật "vẫn gửi" thì không gửi khi nhân viên đã trả lời sau câu hỏi trước lúc bộ chạy kiểm lần cuối (mô phỏng kiểm ngay trước cú gửi).
  }
  // D: lượt 'sent' ⇔ đúng số lần bấm gửi; không lượt nào vừa báo chắc chắn chưa gửi vừa có lần bấm gửi.
  for (const run of runs) {
    const s = byRun.get(run.id)
    if ((run.status === 'sent' || run.status === 'send_unknown') && !s && run.reason_code !== 'runner_lost') bad.push(`D lượt ${run.id} ghi ${run.status} mà không có lần bấm gửi`)
    if (s && ['skipped', 'send_failed', 'expired', 'no_match'].includes(run.status)) bad.push(`D lượt ${run.id} báo ${run.status} (${run.reason_code}) mà đã bấm gửi`)
  }
  // E: khách bị loại trừ không nhận thêm câu nào bắt đầu xin gửi sau đó.
  for (const [k, n] of excluded) { const [acc, uid] = k.split(':'); const late = w.sends.slice(n).filter(s => s.acc === Number(acc) && s.uid === uid); if (late.length > 1) bad.push(`E ${k}: vẫn gửi ${late.length} câu sau khi loại trừ`) }
  // F: khoảng cách 60 phút: mỗi khách mỗi quy tắc một lần (trước đoạn cuối, khi quy tắc đặt 60 phút).
  if (gap) {
    const seen = new Map()
    for (const s of w.sends.slice(0, beforeFinal)) if (s.acc !== 149 && s.row.text === 'Dạ giá 100k') { const k = `${s.acc}:${s.uid}`; seen.set(k, [...(seen.get(k) || []), runs.find(x => x.id === s.runId)]) }
    for (const [k, list] of seen) { if (list.length > 1) bad.push(`F ${k}: ${list.length} câu giá trong 60 phút`) }
  }
  // G: lượt treo chỉ do app chết; job dọn chốt hết.
  const stuck = runs.filter(x => x.status === 'sending')
  if (stuck.length > counts.crash * 3) bad.push(`G ${stuck.length} lượt treo / ${counts.crash} lần chết`)
  await db.query("UPDATE public.auto_keyword_bot_runs SET updated_at = now() - interval '11 minutes' WHERE status = 'sending'")
  await db.query('SELECT private.aka_agent_keyword_bot_maintenance()')
  if ((await db.query("SELECT count(*) n FROM public.auto_keyword_bot_runs WHERE status = 'sending'")).rows[0].n) bad.push('G job dọn không chốt hết')
  // H: hỏi trùng: mỗi câu hỏi một dòng (ràng buộc), và nhật ký đúng tổng.
  const page = await ok('log', { botId: bot, from: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), to: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), limit: 100 })
  const total = (await db.query('SELECT count(*) n FROM public.auto_keyword_bot_runs WHERE bot_id = $1', [bot])).rows[0].n
  if (Object.values(page.totals).reduce((a, b) => a + b, 0) !== total) bad.push(`H tổng nhật ký ${JSON.stringify(page.totals)} khác ${total}`)
  const summary = runs.reduce((m, x) => { m[x.status + (x.reason_code ? '/' + x.reason_code : '')] = (m[x.status + (x.reason_code ? '/' + x.reason_code : '')] || 0) + 1; return m }, {})
  await w.stop(); await db.end(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`).catch(() => {}); await admin.end()
  return { bad, counts, sends: w.sends.length, runs: summary }
}

async function main() {
  const cluster = startCluster({ port: 55693, label: 'aka-v692-fuzz-', timeoutMs: 3_600_000 })
  let failed = 0
  const total = {}
  try {
    const one = arg('seed', 0)
    const seeds = one ? [one] : Array.from({ length: arg('seeds', 6) }, (_x, i) => i + 1)
    for (const seed of seeds) {
      const at = Date.now()
      const result = await runSeed(cluster, seed)
      for (const [k, n] of Object.entries(result.runs)) total[k] = (total[k] || 0) + n
      if (result.bad.length) failed += 1
      console.log(`${result.bad.length ? 'FAIL' : '  ok'}  hạt ${seed}: ${result.sends} lần gửi, ${JSON.stringify(result.counts)} (${Date.now() - at} ms)`)
      result.bad.slice(0, 12).forEach(line => console.log('      ' + line))
    }
  } finally { cluster.stop() }
  console.log('\nlượt theo kết quả: ' + JSON.stringify(total))
  console.log(failed ? `${failed} hạt hỏng` : 'sạch')
  process.exit(failed ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })

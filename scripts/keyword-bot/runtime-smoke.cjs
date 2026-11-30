#!/usr/bin/env node
// Bộ chạy Bot từ khoá (src/main/services/keywordBot/keywordBotRuntime.ts) với trang Messenger giả, DB giả và đồng hồ giả.
// Chạy: node scripts/keyword-bot/runtime-smoke.cjs
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'] })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const { KeywordBotRuntime } = load('src/main/services/keywordBot/keywordBotRuntime.ts')
const { parseMessengerItem, messengerMessageTime } = load('src/main/services/keywordBot/keywordBotGather.ts')
const { renderKeywordReply, keywordRuleIssues, emptyKeywordRule, resolveKeywordBotAccountState, formatKeywordBotTime, splitKeywordInput, keywordDbText, keywordBotDbPayload } = load('src/shared/keywordBot.ts')

const SERVER0 = Date.parse('2026-11-30T05:00:00Z')
const idFor = (uid, atMs, n = 0) => `${uid}@msgr.${(BigInt(atMs) << 22n) + BigInt(n)}`
const flush = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve() }
const COND = (keywords, extra = {}) => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords, ...extra })

class World {
  constructor(options = {}) {
    this.now = 1000
    this.serverSkew = options.serverSkew ?? 0
    this.openError = options.openError ?? null
    this.config = {
      now: null, channels: ['facebook_messenger'],
      bots: [{ id: 1, revision: 3, replyWhenStaffAnswered: false, rules: [
        { id: 11, revision: 1, name: 'Giá', conditions: [COND(['giá', 'bao nhiêu'])], matchWholeWord: true, matchIgnoreAccents: true },
        { id: 12, revision: 1, name: 'Giờ', conditions: [COND(['mở cửa'])], matchWholeWord: true, matchIgnoreAccents: true }
      ] }],
      targets: [{ accountId: 135, channel: 'facebook_messenger', endpointKey: '', botId: 1, accountName: 'fb LD', proxyId: null, waitSeconds: 20, pausedUntil: null, pauseCode: null, settings: {} }]
    }
    this.sessions = []
    this.calls = { config: 0, reserve: [], report: [], log: [], warn: [] }
    this.states = []
    this.canStart = true
    this.identity = 'ok'
    this.reserveImpl = async p => ({ decision: 'send', runId: 100 + this.calls.reserve.length, claimToken: p.requestKey, replyText: 'Dạ {a|a} #{FULL_NAME}', media: [], missingMedia: 0 })
    this.reportImpl = async () => ({ status: 'sent', applied: true })
    this.sendImpl = async input => { const text = input.render('My Hu'); return { outcome: 'sent', reason: null, customerName: 'My Hu', steps: [{ kind: 'text', status: 'sent', text }], route: { accepted: false } } }
    this.requestSeq = 0
    this.runtime = new KeywordBotRuntime({
      active: () => true,
      canStartWork: () => this.canStart,
      mono: () => this.now,
      sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 50))),
      loadConfig: async () => { this.calls.config += 1; if (this.configError) throw this.configError; return { ...structuredClone(this.config), now: new Date(this.server()).toISOString() } },
      reserve: async p => { this.calls.reserve.push(p); return this.reserveImpl(p) },
      report: async r => { this.calls.report.push(r); return this.reportImpl(r) },
      log: async items => { if (this.logError) throw this.logError; this.calls.log.push(...items) },
      isRpcMissing: e => e && e.code === 'PGRST202',
      createSession: target => this.createSession(target),
      loadMedia: async media => ({ files: media.filter(m => m.url !== 'bad').map(m => '/tmp/' + m.fileName), items: media.filter(m => m.url !== 'bad'), failed: media.filter(m => m.url === 'bad'), cleanup: () => { this.cleaned = (this.cleaned || 0) + 1 } }),
      newRequestKey: () => `00000000-0000-4000-8000-${String(++this.requestSeq).padStart(12, '0')}`,
      onStates: s => this.states.push(structuredClone(s)),
      random: () => 0,
      warn: (kind, d) => this.calls.warn.push([kind, d])
    })
    this.runtime.start()
    clearInterval(this.runtime.timer)
  }
  server() { return SERVER0 + this.now + this.serverSkew }
  createSession(target) {
    const world = this
    const s = {
      target, open: false, items: [], packets: 0, href: 'https://www.facebook.com/messages/', opens: 0, closes: 0, sends: [], destroyed: false, probeRows: [], drainError: null, openError: world.openError,
      async identity() { return typeof world.identity === 'function' ? world.identity(target) : world.identity },
      async openListener() { s.opens += 1; if (s.openError) throw s.openError; s.open = true; s.packets = 0; s.openedAt = world.now },
      isListenerOpen: () => s.open,
      async drain() { if (s.drainError) throw s.drainError; const items = s.items.splice(0); return { href: s.href, ready: 'complete', installed: true, packets: s.packets, items } },
      async probe() { return { threads: s.probeRows.length, unread: s.probeRows.map(r => ({ ...r })) } },
      closeListener() { if (s.open) s.closes += 1; s.open = false },
      captures: [], async captureListener(code, message) { s.captures.push([code, message, s.open || Boolean(s.openError)]); if (world.captureImpl) await world.captureImpl(s) },
      async send(input, signal) { s.sends.push(input); return world.sendImpl(input, signal, s) },
      closeIdleSender() {},
      destroy() { s.destroyed = true; s.open = false }
    }
    this.sessions.push(s)
    return s
  }
  get s() { return this.sessions[this.sessions.length - 1] }
  push(type, uid, text, { ageMs = 0, n = 0, from = uid, source = 'realtime-update', session = this.s } = {}) {
    const id = idFor(uid, this.server() - ageMs, ++this.seq || (this.seq = 1) + n)
    session.items.push({ uid, from, type, text, id, source })
    session.packets += 1
    return id
  }
  customer(uid, text, o) { return this.push('participantSendText', uid, text, o) }
  own(uid, text, o = {}) { return this.push('currentUserSendText', uid, text, { from: '999', ...o }) }
  async tick(seconds = 1, stepMs = 1000) { for (let i = 0; i < seconds; i += 1) { this.now += stepMs; await this.runtime.tick(); await flush() } }
  state() { return this.runtime.states().items[0]?.state }
}
let pass = 0
const failures = []
async function test(name, fn) {
  try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 7).join('\n      ')) }
}

async function main() {
  await test('mã tin → giờ gửi; loại gói; gói lạ bị bỏ', async () => {
    assert.equal(messengerMessageTime(idFor('1', SERVER0)), SERVER0)
    assert.equal(messengerMessageTime('abc'), null)
    const item = (o = {}) => ({ uid: '100000000000149', from: '100000000000149', type: 'participantSendText', text: 'x', id: idFor('1', SERVER0), source: 'realtime-update', ...o })
    assert.equal(parseMessengerItem(item()).kind, 'customer_text')
    assert.equal(parseMessengerItem(item({ type: 'participantSendImage' })).kind, 'customer_other')
    assert.equal(parseMessengerItem(item({ type: 'currentUserSendText', from: '9' })).kind, 'own')
    for (const o of [{ from: '5' }, { type: 'emptySnippet' }, { type: 'currentUserUnsentMessage' }, { type: 'participantReacted' }, { uid: 'abc' }, { id: '' }, { id: 'x.1' }]) assert.equal(parseMessengerItem(item(o)), null, JSON.stringify(o))
    assert.equal(parseMessengerItem(null), null)
  })
  await test('khách hỏi, đợi đúng 20 giây rồi trả lời một lần; chữ có tên khách; báo kết quả', async () => {
    const w = new World(); await w.tick(2)
    assert.equal(w.state(), 'running')
    const id = w.customer('100100', 'giá bao nhiêu vậy shop'); await w.tick(19)
    assert.equal(w.calls.reserve.length, 0)
    await w.tick(3)
    assert.equal(w.calls.reserve.length, 1)
    const r = w.calls.reserve[0]
    assert.deepEqual([r.ruleId, r.botId, r.botRevision, r.questionKey, r.conversationKey, r.matchedKeywords], [11, 1, 3, id, '100100', ['giá', 'bao nhiêu']])
    assert.equal(w.s.sends.length, 1); assert.equal(w.s.sends[0].questionText, 'giá bao nhiêu vậy shop')
    assert.deepEqual(w.calls.report[0].steps, [{ kind: 'text', status: 'sent', text: 'Dạ a My Hu' }]); assert.equal(w.calls.report[0].status, 'sent')
    await w.tick(60); assert.equal(w.calls.reserve.length, 1)
  })
  await test('khách nhắn thêm thì đếm lại; gộp các tin; quy tắc khớp đầu tiên thắng', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100100', 'shop ơi'); await w.tick(15)
    w.customer('100100', 'mở cửa mấy giờ'); await w.tick(15)
    w.customer('100100', 'giá sao'); await w.tick(19); assert.equal(w.calls.reserve.length, 0)
    await w.tick(3); assert.equal(w.calls.reserve[0].ruleId, 11); assert.equal(w.calls.reserve[0].questionText, 'shop ơi\nmở cửa mấy giờ\ngiá sao')
  })
  await test('không khớp: ghi một dòng no_match kèm chữ, theo lô, không mở đoạn chat', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100100', 'chào shop'); w.customer('100200', 'alo'); await w.tick(35)
    assert.equal(w.s.sends.length, 0); assert.equal(w.calls.reserve.length, 0)
    assert.deepEqual(w.calls.log.map(l => [l.conversationKey, l.status, l.questionText]), [['100100', 'no_match', 'chào shop'], ['100200', 'no_match', 'alo']])
  })
  await test('ảnh / sticker của khách không mở lượt gom, chỉ kéo dài lượt đang gom', async () => {
    const w = new World(); await w.tick(2)
    w.push('participantSendImage', '100100', ''); await w.tick(30); assert.equal(w.calls.log.length + w.calls.reserve.length, 0)
    w.customer('100100', 'giá này'); await w.tick(15); w.push('participantSendImage', '100100', ''); await w.tick(15); assert.equal(w.calls.reserve.length, 0); await w.tick(8); assert.equal(w.calls.reserve.length, 1)
  })
  await test('nhân viên trả lời trong lúc gom: không gửi, ghi staff_answered; khách hỏi tiếp là lượt mới', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100100', 'giá sao'); await w.tick(5); w.own('100100', 'dạ 100k'); await w.tick(30)
    assert.equal(w.calls.reserve.length, 0)
    assert.deepEqual(w.calls.log.map(l => [l.status, l.reasonCode, l.ruleId]), [['skipped', 'staff_answered', 11]])
    w.customer('100100', 'giá sỉ bao nhiêu'); await w.tick(23); assert.equal(w.calls.reserve.length, 1)
  })
  await test('bật "vẫn gửi khi nhân viên đã trả lời": tin của nhân viên không chặn', async () => {
    const w = new World(); w.config.bots[0].replyWhenStaffAnswered = true; await w.runtime.reload(); await w.tick(2)
    w.customer('100100', 'giá sao'); await w.tick(5); w.own('100100', 'dạ 100k'); await w.tick(20)
    assert.equal(w.calls.reserve.length, 1); assert.equal(w.s.sends[0].replyWhenStaffAnswered, true)
  })
  await test('tin của chính bot (trong lúc gửi và sau khi gửi) không làm mất câu khách hỏi thêm', async () => {
    const w = new World(); await w.tick(2)
    let release
    w.sendImpl = input => new Promise(r => { release = () => { const text = input.render('My'); r({ outcome: 'sent', reason: null, customerName: 'My', steps: [{ kind: 'text', status: 'sent', text }] }) } })
    w.customer('100100', 'giá sao'); await w.tick(22); assert.equal(w.s.sends.length, 1)
    w.customer('100100', 'mở cửa mấy giờ'); await w.tick(2); w.own('100100', 'bất kỳ'); await w.tick(1)
    release(); await flush(); w.own('100100', 'Dạ a My'); await w.tick(12); w.own('100100', 'Dạ  a My'); await w.tick(10)
    assert.equal(w.calls.reserve.length, 2); assert.equal(w.calls.reserve[1].ruleId, 12)
    assert.deepEqual(w.s.sends[1].botTexts, ['Dạ a My'])
  })
  await test('đang chờ tới lượt gửi mà nhân viên trả lời: bỏ, ghi staff_answered', async () => {
    const w = new World(); await w.tick(2)
    let release; w.sendImpl = input => new Promise(r => { release = () => r({ outcome: 'sent', reason: null, customerName: null, steps: [{ kind: 'text', status: 'sent', text: input.render(null) }] }) })
    w.customer('100100', 'giá 1'); w.customer('100200', 'giá 2'); await w.tick(23); assert.equal(w.calls.reserve.length, 1)
    w.own('100200', 'dạ em trả lời rồi'); await w.tick(2); release(); await w.tick(12)
    assert.equal(w.calls.reserve.length, 1); assert.deepEqual(w.calls.log.map(l => [l.conversationKey, l.reasonCode]), [['100200', 'staff_answered']])
  })
  await test('mở app: gói phát lại cũ hơn 15 phút bị bỏ; gói mới 12 giây chờ phần còn lại', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100100', 'giá cũ', { ageMs: 16 * 60000, source: 'cache-invalidation' }); w.customer('100200', 'giá mới', { ageMs: 12000, source: 'cache-invalidation' })
    await w.tick(8); assert.equal(w.calls.reserve.length, 0); await w.tick(3)
    assert.deepEqual(w.calls.reserve.map(r => r.conversationKey), ['100200']); await w.tick(30); assert.equal(w.calls.log.length, 0)
  })
  await test('cùng một mã tin báo nhiều lần chỉ tính một lần; tải lại trang phát lại không trả lời lại', async () => {
    const w = new World(); await w.tick(2)
    const id = w.customer('100100', 'giá sao'); const dup = { ...w.s.items[0] }; w.s.items.push({ ...dup }, { ...dup }); await w.tick(23)
    assert.equal(w.calls.reserve.length, 1); assert.equal(w.calls.reserve[0].questionText, 'giá sao')
    w.s.items.push({ ...dup, source: 'cache-invalidation' }); await w.tick(30); assert.equal(w.calls.reserve.length, 1); assert.ok(id)
  })
  await test('giờ máy khách sai không ảnh hưởng (giờ tính theo máy chủ)', async () => {
    const w = new World({ serverSkew: -13 * 3600_000 }); await w.tick(2)
    w.customer('100100', 'giá sao'); await w.tick(23); assert.equal(w.calls.reserve.length, 1)
  })
  await test('DB trả skip / duplicate thì không mở đoạn chat', async () => {
    const w = new World(); await w.tick(2)
    w.reserveImpl = async () => ({ decision: 'skip', reason: 'min_gap', runId: 5 }); w.customer('100100', 'giá'); await w.tick(23)
    w.reserveImpl = async () => ({ decision: 'duplicate' }); w.customer('100200', 'giá'); await w.tick(23)
    assert.equal(w.calls.reserve.length, 2); assert.equal(w.s.sends.length, 0); assert.equal(w.calls.report.length, 0)
  })
  await test('quy tắc vừa đổi: đọc lại cấu hình, so lại; hết khớp thì no_match; vẫn khớp thì gửi theo bản mới', async () => {
    const w = new World(); await w.tick(2)
    let first = true
    w.reserveImpl = async p => first ? (first = false, w.config.bots[0].revision = 4, { decision: 'rule_changed' }) : { decision: 'send', runId: 9, claimToken: p.requestKey, replyText: 'x', media: [], missingMedia: 0 }
    w.customer('100100', 'giá'); await w.tick(23)
    assert.equal(w.calls.reserve.length, 2); assert.equal(w.calls.reserve[1].botRevision, 4); assert.notEqual(w.calls.reserve[0].requestKey, w.calls.reserve[1].requestKey); assert.equal(w.s.sends.length, 1)
    w.reserveImpl = async () => { w.config.bots[0].rules = [w.config.bots[0].rules[1]]; w.config.bots[0].revision = 5; return { decision: 'rule_changed' } }
    w.customer('100200', 'giá'); await w.tick(40); assert.deepEqual(w.calls.log.map(l => l.status), ['no_match'])
  })
  await test('xin gửi lỗi mạng: thử lại cùng mã; quá 15 phút thì bỏ, ghi quá hạn', async () => {
    const w = new World(); await w.tick(2)
    let n = 0; w.reserveImpl = async p => { n += 1; if (n < 3) throw new Error('fetch failed'); return { decision: 'send', runId: 1, claimToken: p.requestKey, replyText: 'x', media: [], missingMedia: 0 } }
    w.customer('100100', 'giá'); await w.tick(40); assert.equal(n, 3); assert.equal(new Set(w.calls.reserve.map(r => r.requestKey)).size, 1); assert.equal(w.s.sends.length, 1)
    w.reserveImpl = async () => { throw new Error('fetch failed') }
    w.customer('100200', 'giá'); await w.tick(16 * 60); assert.ok(w.calls.log.some(l => l.conversationKey === '100200' && l.reasonCode === 'question_too_old')); const at = w.calls.reserve.length; await w.tick(120); assert.equal(w.calls.reserve.length, at)
  })
  await test('báo kết quả lỗi mạng: giữ lại báo tiếp, không gửi lại tin; DB từ chối thì thôi', async () => {
    const w = new World(); await w.tick(2)
    let n = 0; w.reportImpl = async () => { n += 1; if (n < 4) throw new Error('fetch failed'); return { status: 'sent', applied: true } }
    w.customer('100100', 'giá'); await w.tick(60); assert.equal(n, 4); assert.equal(w.s.sends.length, 1); assert.equal(new Set(w.calls.report.map(r => r.runId)).size, 1)
    w.reportImpl = async () => { throw Object.assign(new Error('x'), { code: 'run_not_found' }) }
    w.customer('100200', 'giá'); const before = w.calls.report.length; await w.tick(90); assert.equal(w.calls.report.length, before + 1)
  })
  await test('kết quả gửi → trạng thái báo: lỗi, không rõ, một phần, nhân viên đã trả lời, hạn chế (tạm dừng)', async () => {
    const w = new World(); await w.tick(2)
    const run = async (output, uid) => { w.sendImpl = async () => output; w.customer(uid, 'giá'); await w.tick(23); return w.calls.report[w.calls.report.length - 1] }
    const base = { customerName: null, steps: [] }
    let r = await run({ ...base, outcome: 'failed', reason: 'no_textbox' }, '1'.repeat(5)); assert.deepEqual([r.status, r.reasonCode, r.pause], ['send_failed', 'no_textbox', false])
    r = await run({ ...base, outcome: 'unknown', reason: 'send_unknown' }, '22222'); assert.equal(r.status, 'send_unknown')
    r = await run({ ...base, outcome: 'partial', reason: 'media_failed' }, '33333'); assert.equal(r.status, 'partial')
    r = await run({ ...base, outcome: 'staff_answered', reason: 'staff_answered' }, '44444'); assert.deepEqual([r.status, r.reasonCode], ['skipped', 'staff_answered'])
    w.reportImpl = async () => ({ status: 'send_failed', applied: true, pausedUntil: new Date(w.server() + 24 * 3600_000).toISOString() })
    r = await run({ ...base, outcome: 'failed', reason: 'request_limit' }, '55555'); assert.equal(r.pause, true)
    await w.tick(2); assert.equal(w.state(), 'restricted'); assert.equal(w.s.open, false)
    w.customer('66666', 'giá'); const n = w.calls.reserve.length; await w.tick(60); assert.equal(w.calls.reserve.length, n)
    w.now += 24 * 3600_000; await w.tick(8); assert.equal(w.state(), 'running', 'hết 24 giờ tự chạy lại')
  })
  await test('chạy lại ngay: cấu hình mới bỏ tạm dừng thì nghe lại', async () => {
    const w = new World(); w.config.targets[0].pausedUntil = new Date(w.server() + 3600_000).toISOString(); await w.runtime.reload(); await w.tick(2)
    assert.equal(w.state(), 'restricted'); assert.equal(w.s.open, false)
    w.config.targets[0].pausedUntil = null; await w.runtime.reload(); await w.tick(7); assert.equal(w.state(), 'running')
  })
  await test('ảnh: thiếu trong thư viện / tải lỗi / chỉ có ảnh mà tải lỗi hết', async () => {
    const w = new World(); await w.tick(2)
    const media = (...urls) => urls.map((url, i) => ({ mediaFileId: i, fileName: `f${i}.jpg`, url, mimeType: 'image/jpeg', sizeBytes: 1, available: true }))
    w.reserveImpl = async p => ({ decision: 'send', runId: 1, claimToken: p.requestKey, replyText: 'x', media: media('ok', 'bad'), missingMedia: 1 })
    w.sendImpl = async i => ({ outcome: 'sent', reason: null, customerName: null, steps: [{ kind: 'text', status: 'sent', text: i.render(null) }, ...i.files.map(() => ({ kind: 'image', status: 'sent' }))] })
    w.customer('100100', 'giá'); await w.tick(23)
    let r = w.calls.report[0]; assert.equal(r.status, 'partial'); assert.equal(r.reasonCode, 'media_failed'); assert.deepEqual(r.steps.map(s => [s.kind, s.status, s.fileName]), [['text', 'sent', undefined], ['image', 'sent', 'f0.jpg'], ['image', 'failed', 'f1.jpg'], ['image', 'skipped', undefined]]); assert.equal(w.cleaned, 1)
    w.reserveImpl = async p => ({ decision: 'send', runId: 2, claimToken: p.requestKey, replyText: ' ', media: media('bad'), missingMedia: 0 })
    w.customer('100200', 'giá'); await w.tick(23); r = w.calls.report[1]; assert.deepEqual([r.status, r.reasonCode], ['send_failed', 'media_failed']); assert.equal(w.s.sends.length, 1)
  })
  await test('danh tính: chưa đăng nhập / Page / phiên chưa sẵn sàng thì đóng trang; trở lại thì mở lại và nhận gói phát lại', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100100', 'giá sao'); const replay = { ...w.s.items[0], source: 'cache-invalidation' }; await w.tick(3)
    w.identity = 'page'; await w.tick(6); assert.equal(w.state(), 'page_identity'); assert.equal(w.s.open, false)
    w.identity = 'ok'; await w.tick(7); assert.equal(w.state(), 'running'); w.s.items.push(replay); await w.tick(20)
    assert.equal(w.calls.reserve.length, 1, 'câu đang gom dở lúc chuyển Page được nhận lại')
    w.identity = 'not_logged_in'; await w.tick(6); assert.equal(w.state(), 'not_logged_in')
    w.identity = 'session_not_ready'; await w.tick(2); assert.equal(w.state(), 'starting')
  })
  await test('trang xác minh / đăng nhập: báo trạng thái, đóng trang, lâu mới thử lại', async () => {
    const w = new World(); await w.tick(2)
    w.s.href = 'https://www.facebook.com/checkpoint/123'; await w.tick(1); assert.equal(w.state(), 'checkpoint'); const opens = w.s.opens
    await w.tick(120); assert.equal(w.s.opens, opens); assert.equal(w.state(), 'checkpoint'); await w.tick(200); assert.ok(w.s.opens > opens)
    w.s.href = 'https://www.facebook.com/messages/'; await w.tick(320); assert.equal(w.state(), 'running')
  })
  await test('mở trang lỗi: giãn dần, báo không mở được; mở được thì chạy', async () => {
    const w = new World({ openError: new Error('ERR_INTERNET_DISCONNECTED') }); await w.tick(3)
    assert.equal(w.state(), 'open_failed'); assert.equal(w.s.opens, 1)
    await w.tick(27); assert.equal(w.s.opens, 1); await w.tick(6); assert.equal(w.s.opens, 2)
    await w.tick(50); assert.equal(w.s.opens, 2); await w.tick(15); assert.equal(w.s.opens, 3); assert.equal(w.state(), 'open_failed')
    w.s.openError = null; await w.tick(130); assert.equal(w.state(), 'running')
  })
  await test('đọc trang treo / lỗi 5 lần liền thì mở lại', async () => {
    const w = new World(); await w.tick(2); w.s.drainError = new Error('gone'); await w.tick(6); assert.equal(w.state(), 'open_failed'); w.s.drainError = null; await w.tick(40); assert.equal(w.state(), 'running')
  })
  await test('ảnh lỗi trang nghe: chụp trước khi đóng; mở lỗi chụp lần 1 và 3; xác minh / đăng nhập chụp một lần lúc vừa chuyển; chạy tốt thì không chụp', async () => {
    let w = new World({ openError: new Error('ERR_INTERNET_DISCONNECTED') }); await w.tick(400)
    assert.ok(w.s.opens >= 4); assert.deepEqual(w.s.captures.map(c => c.slice(0, 2)), [['open_failed', 'ERR_INTERNET_DISCONNECTED'], ['open_failed', 'ERR_INTERNET_DISCONNECTED']])
    w = new World(); await w.tick(2); w.customer('100100', 'giá'); await w.tick(120); assert.equal(w.s.captures.length, 0)
    w.s.drainError = new Error('treo'); await w.tick(6); assert.deepEqual(w.s.captures, [['open_failed', 'treo', true]])
    w = new World(); await w.tick(2); w.s.href = 'https://www.facebook.com/checkpoint/123?next=secret'; await w.tick(1000)
    assert.ok(w.s.opens >= 3); assert.deepEqual(w.s.captures, [['checkpoint', '/checkpoint/123', true]])
    w = new World(); await w.tick(2); w.s.href = 'https://www.facebook.com/login/?next=x'; await w.tick(400); assert.deepEqual(w.s.captures, [['not_logged_in', '/login/', true]])
    w = new World(); await w.tick(2); w.s.href = 'https://example.com/'; await w.tick(25); assert.equal(w.s.captures[0][0], 'open_failed'); assert.match(w.s.captures[0][1], /example\.com/)
  })
  await test('đang chụp mà bot bị tắt: không mở lại trang, không treo', async () => {
    const w = new World(); await w.tick(2); let release; w.captureImpl = () => new Promise(r => { release = r })
    w.s.drainError = new Error('treo'); await w.tick(4); w.now += 1000; const tick = w.runtime.tick(); await flush(); assert.equal(w.s.captures.length, 1)
    const opens = w.s.opens; const stop = w.runtime.stop(); await flush(); release(); await tick; await stop; assert.equal(w.s.destroyed, true); await w.tick(60); assert.equal(w.s.opens, opens)
  })
  await test('kênh hỏng: đoạn chat chuyển chưa đọc mà kênh im lặng hai lần thì tải lại, vẫn vậy thì báo không nghe được; nghe lại được thì hết', async () => {
    const w = new World(); await w.tick(25)
    const row = (p, h) => { w.s.probeRows = [...w.s.probeRows.filter(r => r.path !== p), { path: p, hash: h }] }
    row('/a', '1'); await w.tick(12); assert.equal(w.s.closes, 0, 'kênh vừa có gói gần đây? không; một lần hụt chưa tải lại'); row('/b', '1'); await w.tick(16); assert.equal(w.s.closes, 1)
    await w.tick(30); row('/c', '1'); await w.tick(16); row('/d', '1'); await w.tick(16); assert.equal(w.state(), 'not_hearing'); assert.deepEqual(w.s.captures, [['channel_silent', 'Lần 1', true], ['channel_silent', 'Lần 2', true]])
    await w.tick(90); assert.equal(w.state(), 'not_hearing'); w.customer('100100', 'xin chào'); await w.tick(2); assert.equal(w.state(), 'running')
    const closes = w.s.closes; w.customer('100200', 'chào'); row('/e', '9'); await w.tick(30); assert.equal(w.s.closes, closes, 'có gói quanh lúc đó thì không tính hụt')
  })
  await test('không có bot: đọc cấu hình đúng một lần, không mở cửa sổ nào; lưu bot xong chạy ngay; tắt bot đóng ngay', async () => {
    const w = new World(); const keep = w.config; w.config = { ...keep, bots: [], targets: [] }
    await w.runtime.reload(); await w.tick(1200); const n = w.calls.config; assert.ok(n <= 2); assert.equal(w.sessions.filter(s => !s.destroyed).length, 0)
    w.config = keep; await w.runtime.reload(); await w.tick(7); assert.equal(w.state(), 'running')
    w.config = { ...keep, bots: [], targets: [] }; await w.runtime.reload(); await flush(); assert.equal(w.s.destroyed, true); assert.deepEqual(w.runtime.states().items, [])
  })
  await test('có bot thì đọc lại cấu hình mỗi 10 phút; DB chưa có hàm thì tắt im lặng; lỗi mạng thì 30 giây thử lại', async () => {
    const w = new World(); await w.tick(2); const n = w.calls.config; await w.tick(610); assert.equal(w.calls.config, n + 1)
    const w2 = new World(); w2.configError = Object.assign(new Error('x'), { code: 'PGRST202' }); await w2.runtime.reload().catch(() => {}); const k = w2.calls.config; await w2.tick(1300); assert.equal(w2.calls.config, k)
    const w3 = new World(); w3.configError = new Error('fetch failed'); await w3.runtime.reload().catch(() => {}); const m = w3.calls.config; await w3.tick(65); assert.ok(w3.calls.config - m >= 2 && w3.calls.config - m <= 3)
  })
  await test('nhiều tài khoản: mở lần lượt cách 5 giây, chạy độc lập; một tài khoản treo không kẹt tài khoản khác', async () => {
    const w = new World(); w.config.targets = [1, 2, 3].map(i => ({ ...w.config.targets[0], accountId: i })); await w.runtime.reload(); await flush()
    await w.tick(1); const opened = () => w.sessions.filter(s => s.opens > 0 && !s.destroyed).length
    const first = opened(); assert.ok(first <= 1); await w.tick(4); assert.ok(opened() <= 2); await w.tick(12); assert.equal(opened(), 3)
    const [a, , c] = w.sessions.filter(s => [1, 2, 3].includes(s.target.accountId)); a.drain = () => new Promise(() => {})
    w.customer('100100', 'giá', { session: c }); for (let i = 0; i < 25; i += 1) { w.now += 1000; void w.runtime.tick(); await flush() }
    assert.equal(c.sends.length, 1)
  })
  await test('gửi lần lượt từng câu trong một tài khoản', async () => {
    const w = new World(); await w.tick(2); let active = 0; let max = 0
    w.sendImpl = async i => { active += 1; max = Math.max(max, active); await new Promise(r => setTimeout(r, 5)); active -= 1; return { outcome: 'sent', reason: null, customerName: null, steps: [{ kind: 'text', status: 'sent', text: i.render(null) }] } }
    for (let i = 0; i < 6; i += 1) w.customer('100' + i + '0', 'giá'); await w.tick(22)
    for (let i = 0; i < 40; i += 1) { await w.tick(1); await new Promise(r => setTimeout(r, 3)) }
    assert.equal(w.s.sends.length, 6); assert.equal(max, 1)
  })
  await test('máy vừa thức tạm: không làm việc mới; được phép thì chạy tiếp', async () => {
    const w = new World(); await w.tick(2); w.customer('100100', 'giá'); await w.tick(1); w.canStart = false; await w.tick(60); assert.equal(w.calls.reserve.length, 0); w.canStart = true; await w.tick(2); assert.equal(w.calls.reserve.length, 1)
  })
  await test('máy thức dậy: tải lại trang và đọc lại cấu hình', async () => {
    const w = new World(); await w.tick(2); const n = w.calls.config; w.runtime.onResume(); assert.equal(w.s.open, false); await w.tick(7); assert.equal(w.s.opens, 2); assert.equal(w.calls.config, n + 1); assert.equal(w.state(), 'running')
  })
  await test('trang nghe quá 6 giờ thì mở lại', async () => {
    const w = new World(); await w.tick(2); w.now += 6 * 3600_000; await w.tick(8); assert.equal(w.s.opens, 2)
  })
  await test('dừng (đăng xuất / thoát) giữa lúc gửi: huỷ, báo kết quả, đẩy nốt nhật ký, đóng cửa sổ, không làm gì nữa', async () => {
    const w = new World(); await w.tick(2)
    w.sendImpl = (input, signal) => new Promise(r => signal.addEventListener('abort', () => r({ outcome: 'unknown', reason: 'app_stopped', customerName: null, steps: [] })))
    w.customer('100100', 'giá'); w.customer('100200', 'xin chào'); await w.tick(22); assert.equal(w.s.sends.length, 1)
    await w.runtime.stop()
    assert.deepEqual([w.calls.report[0].status, w.calls.report[0].reasonCode], ['send_unknown', 'app_stopped']); assert.equal(w.calls.log.length, 1); assert.equal(w.s.destroyed, true)
    const n = w.calls.reserve.length; await w.tick(60); assert.equal(w.calls.reserve.length, n); assert.deepEqual(w.runtime.states(), { ready: false, enabled: false, items: [] })
    w.runtime.start(); clearInterval(w.runtime.timer); await w.tick(8); assert.equal(w.state(), 'running', 'đăng nhập lại chạy tiếp')
    await w.runtime.stop()
  })
  await test('gửi ném lỗi: báo lỗi, không kẹt hàng đợi', async () => {
    const w = new World(); await w.tick(2); w.sendImpl = async () => { throw new Error('boom') }; w.customer('100100', 'giá'); await w.tick(23); assert.equal(w.calls.report[0].status, 'send_failed')
    w.sendImpl = async i => ({ outcome: 'sent', reason: null, customerName: null, steps: [{ kind: 'text', status: 'sent', text: i.render(null) }] }); w.customer('100200', 'giá'); await w.tick(23); assert.equal(w.calls.report[1].status, 'sent')
  })
  await test('ghi nhật ký lỗi mạng: giữ lại; DB từ chối thì bỏ', async () => {
    const w = new World(); await w.tick(2); w.logError = new Error('fetch failed'); w.customer('100100', 'chào'); await w.tick(40); w.logError = null; await w.tick(12); assert.equal(w.calls.log.length, 1)
    w.logError = Object.assign(new Error('x'), { code: 'not_enabled' }); w.customer('100200', 'chào'); await w.tick(40); w.logError = null; await w.tick(20); assert.equal(w.calls.log.length, 1)
  })
  await test('câu trả lời: xoay vòng, tên, ngày chữ thường, xoay ra rỗng thì lấy lựa chọn có chữ', async () => {
    const now = new Date('2026-11-30T18:00:00Z')
    assert.equal(renderKeywordReply('Chào #{FULL_NAME}, hôm nay #{TODAY(dd/MM)} mai #{TOMORROW(DD/MM/YYYY)} qua #{YESTERDAY(dd/MM/yy)}', { displayName: 'My Hu', now }), 'Chào My Hu, hôm nay 01/12 mai 02/12/2026 qua 30/11/26')
    assert.equal(renderKeywordReply('{a|b}', { displayName: null, now, random: () => 0.99 }), 'b')
    assert.equal(renderKeywordReply('{|xin chào}', { displayName: null, now, random: () => 0 }), 'xin chào')
    assert.equal(renderKeywordReply('dòng 1\ndòng 2', { displayName: null, now }), 'dòng 1\ndòng 2')
  })
  await test('chữ ghi xuống DB: không cắt giữa emoji, bỏ ký tự Postgres không nhận', async () => {
    assert.equal(keywordDbText('a'.repeat(499) + '😀b', 500), 'a'.repeat(499) + '😀')
    assert.equal(keywordDbText('x\u0000y\ud83dz\ude00\u0007\n\t', 100), 'xyz\n\t')
    assert.equal(keywordDbText('😀😀😀', 2), '😀😀')
    assert.equal(keywordDbText(null, 5), '')
    assert.deepEqual(keywordBotDbPayload({ a: ['x\u0000', { b: '\ud83d' }], n: 1, t: true, z: null, e: '👨‍👩‍👧' }), { a: ['x', { b: '' }], n: 1, t: true, z: null, e: '👨‍👩‍👧' })
    const w = new World(); await w.tick(2)
    // 499 ký tự rồi tới emoji: câu hỏi và bước gửi cắt đúng ký tự, JSON không có nửa emoji.
    w.reserveImpl = async p => ({ decision: 'send', runId: 1, claimToken: p.requestKey, replyText: 'b'.repeat(499) + '😀'.repeat(20), media: [], missingMedia: 0 })
    w.customer('100100', 'giá ' + 'c'.repeat(495) + '😀😀\u0000'); await w.tick(23)
    const bad = v => /\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])|\\u0000/i.test(JSON.stringify(v))
    assert.equal(bad(w.calls.reserve[0]), false); assert.equal(Array.from(w.calls.reserve[0].questionText).length, 500)
    assert.equal(bad(w.calls.report[0]), false); assert.equal(Array.from(w.calls.report[0].steps[0].text).length, 500)
    // Tin đầy đủ của bot (dài hơn 500) báo về muộn vẫn nhận ra là của bot, không coi là nhân viên trả lời.
    w.customer('100100', 'giá nữa'); await w.tick(12); w.own('100100', 'b'.repeat(499) + '😀'.repeat(20), {}); await w.tick(20)
    assert.equal(w.calls.reserve.length, 2, 'câu khách hỏi thêm vẫn được trả lời')
  })
  await test('tên khách có ký tự $ giữ nguyên', async () => {
    const now = new Date('2026-11-30T05:00:00Z')
    for (const name of ['A$AP', '$& $1', 'Ke$$y', '$`x']) assert.equal(renderKeywordReply('Chào #{FULL_NAME}!', { displayName: name, now }), `Chào ${name}!`)
  })
  await test('DB từ chối dữ liệu: nhật ký bỏ đúng dòng hỏng; báo kết quả còn phần chính; xin gửi bỏ câu hỏng, câu khác vẫn chạy', async () => {
    const data = Object.assign(new Error('invalid input syntax for type json'), { code: '22P02' })
    const w = new World(); await w.tick(2)
    const original = w.runtime.deps.log
    w.runtime.deps.log = async items => { if (items.some(i => i.questionText.includes('HONG'))) throw data; return original(items) }
    for (const [uid, text] of [['100100', 'chào'], ['100200', 'HONG'], ['100300', 'alo'], ['100400', 'ơi']]) w.customer(uid, text)
    await w.tick(45); assert.deepEqual(w.calls.log.map(i => i.questionText).sort(), ['alo', 'chào', 'ơi'])
    w.customer('100500', 'vẫn ghi tiếp'); await w.tick(45); assert.equal(w.calls.log.length, 4)
    const reports = []
    w.reportImpl = async r => { reports.push(r); if (r.steps.length) throw data; return { status: r.status, applied: true } }
    w.customer('100600', 'giá'); await w.tick(24)
    assert.equal(reports.length, 2); assert.deepEqual([reports[1].status, reports[1].steps, reports[1].customerName], ['sent', [], undefined])
    await w.tick(30); assert.equal(reports.length, 2, 'không báo lại nữa')
    let n = 0
    w.reportImpl = async () => ({ status: 'sent', applied: true })
    w.reserveImpl = async p => { n += 1; if (p.conversationKey === '100700') throw data; return { decision: 'send', runId: 9, claimToken: p.requestKey, replyText: 'Dạ', media: [], missingMedia: 0 } }
    w.customer('100700', 'giá'); w.customer('100800', 'giá'); await w.tick(60)
    assert.equal(n, 2, 'câu hỏng chỉ xin một lần'); assert.equal(w.s.sends.at(-1).uid, '100800')
  })
  await test('cùng một khách: câu trước còn chờ thử lại thì câu sau chờ theo, khách khác không phải chờ', async () => {
    const w = new World(); await w.tick(2)
    let fail = true
    w.reserveImpl = async p => { if (fail && p.conversationKey === '100100') throw new Error('fetch failed'); return { decision: 'send', runId: w.calls.reserve.length, claimToken: p.requestKey, replyText: 'Dạ ' + p.questionText, media: [], missingMedia: 0 } }
    w.customer('100100', 'giá một'); await w.tick(26); w.customer('100100', 'giá hai'); w.customer('100200', 'giá khác'); await w.tick(60)
    assert.deepEqual(w.s.sends.map(x => x.uid), ['100200'])
    fail = false; await w.tick(90)
    assert.deepEqual(w.s.sends.map(x => x.questionText), ['giá khác', 'giá một', 'giá hai'])
  })
  await test('tên khách đã biết từ lượt trả lời trước đi kèm dòng không gửi của khách đó, không lẫn khách khác', async () => {
    const w = new World(); await w.tick(2)
    w.customer('100501', 'giá'); await w.tick(25)
    assert.equal(w.calls.reserve[0].customerName, null)
    w.customer('100501', 'chào buổi sáng'); w.customer('100502', 'chào buổi sáng'); await w.tick(40)
    const named = Object.fromEntries(w.calls.log.map(l => [l.customerKey, l.customerName]))
    assert.deepEqual(named, { 100501: 'My Hu', 100502: null })
    w.reserveImpl = async () => ({ decision: 'skip', reasonCode: 'excluded' })
    w.customer('100501', 'giá nữa'); await w.tick(25)
    assert.equal(w.calls.reserve.at(-1).customerName, 'My Hu')
  })
  await test('kiểm quy tắc + trạng thái + tách từ khoá phía giao diện', async () => {
    const rule = { ...emptyKeywordRule(), isEnabled: true }
    assert.deepEqual(keywordRuleIssues(rule).map(i => i.field), ['keywords', 'replyText'])
    assert.deepEqual(keywordRuleIssues({ ...rule, conditions: [COND(['a'], { operator: 'not_contains' })], replyText: 'x' }).map(i => i.field), ['conditions'])
    assert.deepEqual(keywordRuleIssues({ ...rule, conditions: [COND(['a'])], replyText: 'x'.repeat(2001) }).map(i => i.field), ['replyText'])
    assert.deepEqual(keywordRuleIssues({ ...rule, conditions: [COND(['a'])], replyText: 'x' }), [])
    assert.deepEqual(splitKeywordInput('giá, Giá; bao nhiêu\n báo giá ,', ['bao nhiêu']), ['giá', 'báo giá'])
    const acc = { accountId: 1, channel: 'facebook_messenger', endpointKey: '', isEnabled: true, pausedUntil: null }
    const on = { isEnabled: true, enabledRuleCount: 1 }
    assert.equal(resolveKeywordBotAccountState(acc, { isEnabled: false, enabledRuleCount: 1 }, null, 0).state, 'bot_off')
    assert.equal(resolveKeywordBotAccountState({ ...acc, isEnabled: false }, on, null, 0).state, 'paused')
    assert.equal(resolveKeywordBotAccountState({ ...acc, pausedUntil: '2026-12-01T02:30:00Z' }, on, null, Date.parse('2026-11-30T00:00:00Z')).state, 'restricted')
    assert.equal(resolveKeywordBotAccountState(acc, on, { ready: true, enabled: true, items: [{ ...acc, state: 'running', until: null }] }, 0).state, 'running')
    assert.equal(resolveKeywordBotAccountState(acc, on, null, 0).state, 'starting')
    assert.equal(resolveKeywordBotAccountState(acc, { isEnabled: true, enabledRuleCount: 0 }, null, 0), null, 'chưa có quy tắc bật thì không có trạng thái')
    assert.equal(formatKeywordBotTime('2026-12-01T02:30:00Z'), '09:30 01/12')
  })
  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })

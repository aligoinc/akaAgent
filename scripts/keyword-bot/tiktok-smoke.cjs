#!/usr/bin/env node
// Bot từ khoá kênh TikTok: bộ giải gói (tiktokDmDecode.ts) với khung websocket thật đo 14/12/2026, gói hỏng ngẫu nhiên, và bộ chạy thật
// (keywordBotRuntime.ts) với cửa sổ TikTok giả. Không mở trình duyệt, không DB. Chạy: node scripts/keyword-bot/tiktok-smoke.cjs [--fuzz 20000]
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'] })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const D = load('src/main/services/keywordBot/tiktokDmDecode.ts')
const { KeywordBotRuntime } = load('src/main/services/keywordBot/keywordBotRuntime.ts')
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'tiktok/fixtures/ws-frames.json'), 'utf8'))
const OWN = FIX.ownUid
const CUSTOMER = '7040416799246484481'
const CONV = `0:1:${OWN}:${CUSTOMER}`
const fuzzAt = process.argv.indexOf('--fuzz')
const FUZZ = fuzzAt > 0 ? Number(process.argv[fuzzAt + 1]) : 3000

let pass = 0
const failures = []
const test = async (name, fn) => { try { await fn(); pass += 1; console.log('  ok  ' + name) } catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n      ')) } }

// --- Bộ dựng protobuf nhỏ để tạo gói giả đúng khuôn ---
const varint = n => { let v = BigInt(n); const out = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b) } while (v); return Buffer.from(out) }
const field = (f, w, payload) => Buffer.concat([varint((f << 3) | w), w === 2 ? Buffer.concat([varint(payload.length), payload]) : payload])
const vInt = (f, n) => field(f, 0, varint(n))
const vStr = (f, s) => field(f, 2, Buffer.isBuffer(s) ? s : Buffer.from(String(s), 'utf8'))
const ext = (k, v) => vStr(9, Buffer.concat([vStr(1, k), vStr(2, v)]))
const message = ({ conv = CONV, id, type = 7, sender = CUSTOMER, text, content, at, extra = [] }) => Buffer.concat([
  vStr(1, conv), vInt(2, 1), vInt(3, id), vInt(4, 1797230000000000), vInt(5, 7090388280239374608n), vInt(6, type), vInt(7, sender),
  vStr(8, content ?? JSON.stringify({ aweType: 0, text })), ...extra, vInt(10, at), vStr(14, 'MS4wLjABAAAA')
])
/** Khung websocket như trang nhận: trường 8 là thân nén gzip, bên trong trường 1 là lệnh. */
const frame = (cmd, messages) => Buffer.concat([vInt(1, 1), vInt(3, 5), vStr(6, 'gzip'),
  vStr(8, zlib.gzipSync(Buffer.concat([vInt(1, cmd), vInt(2, 1), vStr(6, Buffer.concat(messages.map(m => vStr(500, Buffer.concat([vStr(2, m)])))))])))])

async function main() {
  // ---------------------------------------------------------------- bộ giải
  await test('khung thật: lệnh 500, 4 gói = 2 tin chữ của @ke77299 (mỗi tin tới 2 lần), đủ chữ / giờ / người gửi', async () => {
    const all = FIX.frames.flatMap(f => { const r = D.decodeTiktokFrame(Buffer.from(f.payload, 'base64')); assert.equal(r.cmd, 500); return r.messages })
    assert.equal(all.length, 4)
    assert.ok(all.every(m => m.realtime && m.conv === CONV && m.sender === CUSTOMER && m.type === 7))
    const texts = [...new Map(all.map(m => [m.serverId, JSON.parse(m.content).text])).values()]
    assert.deepEqual(texts.sort(), ['akabot thử 2', 'còn hàng k'])
    for (const m of all) assert.ok(Math.abs(m.createMs - Date.parse('2026-12-14T06:51:00Z')) < 60_000, String(m.createMs))
    assert.equal(all.find(m => JSON.parse(m.content).text === 'còn hàng k').ext['s:is_stranger'], 'false')
  })
  await test('tin → sự kiện: khách / của mình / hệ thống / nhóm / đoạn chat không có mình / giờ lạ', async () => {
    const base = { conv: CONV, serverId: '7719048588978062900', type: 7, sender: CUSTOMER, content: '{"aweType":0,"text":"giá bao nhiêu"}', createMs: 1797231054253, ext: {}, realtime: true }
    assert.deepEqual(D.tiktokDmEvent(base, OWN), { uid: CUSTOMER, id: base.serverId, atMs: base.createMs, text: 'giá bao nhiêu', kind: 'customer_text' })
    assert.equal(D.tiktokDmEvent({ ...base, conv: `0:1:${CUSTOMER}:${OWN}` }, OWN).uid, CUSTOMER, 'thứ tự uid trong mã đoạn chat')
    assert.equal(D.tiktokDmEvent({ ...base, sender: OWN }, OWN).kind, 'own')
    assert.equal(D.tiktokDmEvent({ ...base, sender: OWN, type: 8, content: '{"aweType":800,"itemId":"1"}' }, OWN).kind, 'own', 'mình chia sẻ video')
    assert.equal(D.tiktokDmEvent({ ...base, sender: OWN, type: 1802, content: '{"hack":"1"}' }, OWN).kind, 'own', 'mình gửi ảnh')
    assert.equal(D.tiktokDmEvent({ ...base, sender: OWN, type: 50, content: '{}' }, OWN), null, 'gói của mình không hiện trong khung chat')
    assert.equal(D.tiktokDmEvent({ ...base, type: 8, content: '{"aweType":800}' }, OWN).kind, 'customer_other')
    assert.equal(D.tiktokDmEvent({ ...base, content: '{"aweType":0,"text":"   "}' }, OWN).kind, 'customer_other')
    assert.equal(D.tiktokDmEvent({ ...base, type: 1, sender: OWN, content: '{"tips":"Yêu cầu trò chuyện đã được chấp nhận."}' }, OWN), null, 'dòng hệ thống không phải nhân viên trả lời')
    assert.equal(D.tiktokDmEvent({ ...base, conv: `0:2:${OWN}:${CUSTOMER}` }, OWN), null, 'nhóm')
    assert.equal(D.tiktokDmEvent({ ...base, conv: `0:1:111:${CUSTOMER}` }, OWN), null)
    assert.equal(D.tiktokDmEvent({ ...base, sender: '999' }, OWN), null)
    assert.equal(D.tiktokDmEvent({ ...base, createMs: 5 }, OWN), null)
    assert.equal(D.tiktokDmEvent({ ...base, content: 'không phải json' }, OWN).kind, 'customer_other')
    assert.equal(D.tiktokDmEvent(base, ''), null)
    assert.equal(D.tiktokDmEvent({ ...base, content: JSON.stringify({ aweType: 0, text: 'x'.repeat(9000) }) }, OWN).text.length, 4000)
  })
  await test('gói tự dựng: lồng nhiều tầng, nén gzip ở tầng trong, phần mở rộng, lệnh khác 500 không là gói đẩy', async () => {
    const at = Date.parse('2026-12-14T07:00:00Z')
    const f = frame(500, [message({ id: 1, text: 'giá', at }), message({ id: 2, text: '😀👍', at: at + 1, extra: [ext('stranger', OWN), ext('a:msg_req_type', '1')] })])
    const r = D.decodeTiktokFrame(f)
    assert.equal(r.cmd, 500); assert.deepEqual(r.messages.map(m => JSON.parse(m.content).text), ['giá', '😀👍'])
    assert.equal(r.messages[1].ext.stranger, OWN); assert.ok(r.messages.every(m => m.realtime))
    const other = D.decodeTiktokFrame(frame(203, [message({ id: 3, text: 'cũ', at })]))
    assert.equal(other.cmd, 203); assert.equal(other.messages[0].realtime, false)
    assert.equal(D.decodeTiktokFrame(frame(500, [message({ id: 4, text: 'x', at })]), { pushCommands: [501] }).messages[0].realtime, false, 'số lệnh lấy theo block')
    // Phản hồi tải tin (REST) không có khung ngoài.
    const rest = Buffer.concat([vInt(1, 203), vStr(6, vStr(203, Buffer.concat([vStr(1, message({ id: 5, text: 'lúc app tắt', at }))])))])
    assert.deepEqual(D.findTiktokDmMessages(rest).map(m => [m.serverId, m.realtime]), [['5', false]])
    // Số trường khác (TikTok đổi lược đồ): block khai lại số trường.
    const moved = Buffer.concat([vStr(11, CONV), vInt(13, 9), vInt(16, 7), vInt(17, CUSTOMER), vStr(18, '{"aweType":0,"text":"đổi số"}'), vInt(20, at)])
    assert.equal(D.findTiktokDmMessages(moved).length, 0)
    assert.equal(D.findTiktokDmMessages(moved, { conv: 11, serverId: 13, type: 16, sender: 17, content: 18, ext: 19, createMs: 20 })[0].serverId, '9')
  })
  await test(`gói hỏng ngẫu nhiên (${FUZZ} ca): không ném lỗi, không treo, không bịa tin`, async () => {
    let seed = 7
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
    const real = FIX.frames.map(f => Buffer.from(f.payload, 'base64'))
    const started = Date.now()
    let slowest = 0
    for (let i = 0; i < FUZZ; i += 1) {
      let buf
      const kind = i % 4
      if (kind === 0) buf = Buffer.from(Array.from({ length: Math.floor(rand() * 400) }, () => Math.floor(rand() * 256)))
      else if (kind === 1) { const src = real[i % real.length]; buf = src.subarray(0, Math.floor(rand() * src.length)) }
      else if (kind === 2) { buf = Buffer.from(real[i % real.length]); for (let k = 0; k < 1 + rand() * 6; k += 1) buf[Math.floor(rand() * buf.length)] = Math.floor(rand() * 256) }
      else buf = Buffer.concat([varint(0xffffffffff), varint(10), Buffer.alloc(Math.floor(rand() * 30), 0xff)])
      const t0 = Date.now()
      const r = D.decodeTiktokFrame(buf)
      slowest = Math.max(slowest, Date.now() - t0)
      for (const m of r.messages) assert.ok(/^\d+:\d+:\d+(:\d+)?$/.test(m.conv) && m.content.startsWith('{'))
    }
    // Gói lồng rất sâu / rất nhiều nút.
    let deep = vStr(1, 'x')
    for (let i = 0; i < 300; i += 1) deep = vStr(2, deep)
    assert.deepEqual(D.findTiktokDmMessages(deep), [])
    const wide = Buffer.concat(Array.from({ length: 30000 }, () => vStr(2, Buffer.from([8, 1, 8, 1]))))
    const t0 = Date.now(); D.findTiktokDmMessages(wide); assert.ok(Date.now() - t0 < 3000)
    assert.ok(slowest < 500, `ca chậm nhất ${slowest} ms`)
    console.log(`      ${FUZZ} ca trong ${Date.now() - started} ms, chậm nhất ${slowest} ms`)
  })
  await test('vị trí trang nghe', async () => {
    const L = (href, challenge = false, cookie = true) => D.tiktokListenerLocation({ href, challenge }, cookie)
    assert.equal(L('https://www.tiktok.com/messages?lang=vi-VN'), 'ok')
    assert.equal(L('https://www.tiktok.com/messages?lang=vi-VN', true), 'checkpoint')
    assert.equal(L('https://www.tiktok.com/login?redirect_url=x'), 'not_logged_in')
    assert.equal(L('https://www.tiktok.com/messages', false, false), 'not_logged_in')
    assert.equal(L('https://www.tiktok.com/foryou'), 'elsewhere')
    assert.equal(L('https://evil.example/messages'), 'elsewhere')
    assert.equal(L('about:blank'), 'elsewhere')
  })

  // ---------------------------------------------------------------- bộ chạy thật + cửa sổ TikTok giả
  const SERVER0 = Date.parse('2026-12-14T06:50:50Z')
  const COND = keywords => ({ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords })
  const makeWorld = () => {
    const w = { now: 1000, reserve: [], report: [], log: [], sends: [], states: [], session: null, location: 'ok', queue: [], packets: 0 }
    const config = {
      now: new Date(SERVER0).toISOString(), channels: ['facebook_messenger', 'tiktok_dm'],
      bots: [{ id: 1, revision: 1, replyWhenStaffAnswered: false, rules: [{ id: 11, revision: 1, name: 'Hàng', conditions: [COND(['còn hàng', 'giá'])], matchWholeWord: true, matchIgnoreAccents: true }] }],
      targets: [{ accountId: 14842, channel: 'tiktok_dm', endpointKey: '', botId: 1, accountName: 'TikTok thử 1', proxyId: null, waitSeconds: 20, pausedUntil: null, pauseCode: null, settings: {} }]
    }
    w.runtime = new KeywordBotRuntime({
      active: () => true, canStartWork: () => true, mono: () => w.now, sleep: async () => {},
      loadConfig: async () => ({ ...config, now: new Date(SERVER0 + w.now - 1000).toISOString() }),
      reserve: async p => { w.reserve.push(p); return { decision: 'send', runId: w.reserve.length, claimToken: 'c' + w.reserve.length, replyText: 'Dạ còn ạ', media: [], missingMedia: 0 } },
      report: async p => { w.report.push(p); return { status: p.status, applied: true } },
      log: async items => { w.log.push(...items) },
      isRpcMissing: () => false,
      createSession: target => {
        assert.equal(target.channel, 'tiktok_dm')
        let open = false
        w.session = {
          identity: async () => 'ok', openListener: async () => { open = true }, isListenerOpen: () => open,
          drain: async () => {
            const events = w.queue.splice(0).map(m => ({ event: D.tiktokDmEvent(m, OWN), realtime: m.realtime })).filter(e => e.event)
            return { href: 'https://www.tiktok.com/messages?lang=vi-VN', ready: 'complete', installed: true, packets: w.packets, items: [], events, location: w.location }
          },
          probe: async () => ({ threads: 1, unread: [] }), closeListener: () => { open = false }, captureListener: async () => {},
          send: async (input) => { w.sends.push({ uid: input.uid, question: input.questionText, text: input.render('KE77299') }); return { outcome: 'sent', reason: null, customerName: 'KE77299', steps: [{ kind: 'text', status: 'sent', text: 'Dạ còn ạ' }] } },
          closeIdleSender: () => {}, destroy: () => { open = false }
        }
        return w.session
      },
      loadMedia: async () => ({ files: [], items: [], failed: [], cleanup: () => {} }),
      newRequestKey: (() => { let n = 0; return () => 'rk' + (++n) })(),
      onStates: s => w.states.push(s)
    })
    w.tick = async (ms = 1000) => { w.now += ms; await w.runtime.tick(); for (let i = 0; i < 30; i += 1) await Promise.resolve() }
    return w
  }
  const lastState = w => w.states.length ? w.states[w.states.length - 1].items[0]?.state : null

  await test('bộ chạy: 2 gói thật của khách gom thành một câu, khớp từ khoá, xin gửi đúng kênh / mã tin / uid, gửi một lần', async () => {
    const w = makeWorld()
    w.runtime.start()
    await w.tick(0); await w.tick(6000); await w.tick(1000)
    assert.equal(lastState(w), 'running')
    for (const f of FIX.frames) { w.queue.push(...D.decodeTiktokFrame(Buffer.from(f.payload, 'base64')).messages); w.packets += 1 }
    for (let i = 0; i < 26; i += 1) await w.tick(1000)
    assert.equal(w.reserve.length, 1, JSON.stringify(w.log))
    const r = w.reserve[0]
    assert.equal(r.channel, 'tiktok_dm'); assert.equal(r.accountId, 14842); assert.equal(r.conversationKey, CUSTOMER); assert.equal(r.customerKey, CUSTOMER)
    assert.equal(r.questionText, 'akabot thử 2\ncòn hàng k'); assert.match(r.questionKey, /^\d{19}$/)
    assert.deepEqual(w.sends.map(s => [s.uid, s.question, s.text]), [[CUSTOMER, 'còn hàng k', 'Dạ còn ạ']])
    assert.equal(w.report[0].status, 'sent')
    await w.runtime.stop()
  })
  await test('bộ chạy: nhân viên trả lời từ điện thoại trong lúc gom thì không gửi; tin hệ thống không tính', async () => {
    const w = makeWorld()
    w.runtime.start()
    await w.tick(0); await w.tick(6000); await w.tick(1000)
    const at = SERVER0 + 8000
    w.queue.push({ conv: CONV, serverId: '100', type: 7, sender: CUSTOMER, content: '{"text":"còn hàng không"}', createMs: at, ext: {}, realtime: true })
    w.queue.push({ conv: CONV, serverId: '101', type: 1, sender: OWN, content: '{"tips":"Yêu cầu trò chuyện đã được chấp nhận."}', createMs: at + 500, ext: {}, realtime: true })
    await w.tick(2000)
    assert.equal(w.reserve.length, 0)
    for (let i = 0; i < 25; i += 1) await w.tick(1000)
    assert.equal(w.reserve.length, 1, 'tin hệ thống không làm mất câu hỏi')
    w.queue.push({ conv: CONV, serverId: '102', type: 7, sender: CUSTOMER, content: '{"text":"giá sao"}', createMs: SERVER0 + 40000, ext: {}, realtime: true })
    await w.tick(2000)
    w.queue.push({ conv: CONV, serverId: '103', type: 7, sender: OWN, content: '{"text":"dạ 100k ạ"}', createMs: SERVER0 + 42000, ext: {}, realtime: true })
    for (let i = 0; i < 25; i += 1) await w.tick(1000)
    assert.equal(w.reserve.length, 1)
    await w.runtime.flushForTest?.()
    await w.runtime.stop()
    assert.ok(w.log.some(item => item.reasonCode === 'staff_answered' && item.channel === 'tiktok_dm' && item.questionKey === '102'), JSON.stringify(w.log))
  })
  await test('bộ chạy: captcha → "TikTok yêu cầu xác minh", đóng trang nghe; chưa đăng nhập → not_logged_in', async () => {
    const w = makeWorld()
    w.runtime.start()
    await w.tick(0); await w.tick(6000); await w.tick(1000)
    w.location = 'checkpoint'
    await w.tick(1000)
    assert.equal(lastState(w), 'checkpoint'); assert.equal(w.session.isListenerOpen(), false)
    w.location = 'not_logged_in'
    for (let i = 0; i < 400; i += 1) await w.tick(1000)
    assert.equal(lastState(w), 'not_logged_in')
    await w.runtime.stop()
  })
  await test('bộ chạy: tin cũ hơn 15 phút (tải lại lúc mở app) không trả lời', async () => {
    const w = makeWorld()
    w.runtime.start()
    await w.tick(0); await w.tick(6000); await w.tick(1000)
    w.queue.push({ conv: CONV, serverId: '200', type: 7, sender: CUSTOMER, content: '{"text":"còn hàng không"}', createMs: SERVER0 - 16 * 60_000, ext: {}, realtime: false })
    for (let i = 0; i < 30; i += 1) await w.tick(1000)
    assert.equal(w.reserve.length, 0)
    await w.runtime.stop()
  })

  console.log(`\n${pass} đạt, ${failures.length} hỏng`)
  process.exit(failures.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })

#!/usr/bin/env node
// Bộ chạy thật chạy liên tục nhiều giờ mô phỏng (đồng hồ giả): nhiều tài khoản, hàng nghìn khách; mỗi câu khớp trả lời đúng một lần, bộ nhớ không phình, số lượt gọi DB đúng mức.
//   node --expose-gc scripts/keyword-bot/runtime-soak.cjs [--hours 24] [--accounts 5]
'use strict'
const path = require('node:path'); const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '../..')
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback }
const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src/main/services/keywordBot/keywordBotRuntime.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2022', external: ['electron'] })
const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
const { KeywordBotRuntime } = m.exports
const HOURS = arg('hours', 24); const N = arg('accounts', 5); const SERVER0 = Date.parse('2026-11-30T00:00:00Z'); let now = 1000; let seq = 0
const rand = (() => { let a = 7; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } })()
const calls = { config: 0, reserve: 0, report: 0, log: 0, logRows: 0, opens: 0, sends: 0 }; const replied = new Map(); const sessions = new Map(); const waiters = []
const C = k => [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: k }]
const rt = new KeywordBotRuntime({
  active: () => true, canStartWork: () => true, mono: () => now, sleep: () => Promise.resolve(),
  loadConfig: async () => { calls.config += 1; return { now: new Date(SERVER0 + now).toISOString(), channels: ['facebook_messenger'], bots: [{ id: 1, revision: 1, replyWhenStaffAnswered: false, rules: [{ id: 1, revision: 1, name: 'g', conditions: C(['giá']), matchWholeWord: true, matchIgnoreAccents: true }] }], targets: Array.from({ length: N }, (_x, i) => ({ accountId: i + 1, channel: 'facebook_messenger', endpointKey: '', botId: 1, accountName: 'a', proxyId: null, waitSeconds: 10, pausedUntil: null, pauseCode: null, settings: {} })) } },
  reserve: async p => { calls.reserve += 1; const k = p.accountId + ':' + p.questionKey; replied.set(k, (replied.get(k) || 0) + 1); return { decision: 'send', runId: calls.reserve, claimToken: p.requestKey, replyText: 'Dạ', media: [], missingMedia: 0 } },
  report: async () => { calls.report += 1; return { status: 'sent', applied: true } }, log: async items => { calls.log += 1; calls.logRows += items.length }, isRpcMissing: () => false,
  createSession: t => { const s = { open: false, items: [], packets: 0, async identity() { return 'ok' }, async openListener() { calls.opens += 1; s.open = true }, isListenerOpen: () => s.open, async drain() { return { href: 'https://www.facebook.com/messages/', ready: 'complete', installed: true, packets: s.packets, items: s.items.splice(0) } }, async probe() { return { threads: 0, unread: [] } }, closeListener() { s.open = false }, async captureListener() {}, async send(input) { calls.sends += 1; const text = input.render('A'); await new Promise(r => waiters.push({ at: now + 4000, r })); s.items.push({ uid: input.uid, from: '9', type: 'currentUserSendText', text, id: id(input.uid), source: 'realtime-update' }); return { outcome: 'sent', reason: null, customerName: 'A', steps: [{ kind: 'text', status: 'sent', text }] } }, closeIdleSender() {}, destroy() { s.open = false } }; sessions.set(t.accountId, s); return s },
  loadMedia: async () => ({ files: [], items: [], failed: [], cleanup() {} }), newRequestKey: () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0'), onStates: () => {}, random: () => 0
})
function id(uid) { return `${uid}@msgr.${(BigInt(SERVER0 + now) << 22n) + BigInt(++seq % 4000000)}` }
async function main() {
  rt.start(); clearInterval(rt.timer); const expect = []; let heap0 = 0; const total = HOURS * 3600
  for (let t = 0; t < total; t += 1) {
    now += 1000
    for (let i = waiters.length - 1; i >= 0; i -= 1) if (waiters[i].at <= now) waiters.splice(i, 1)[0].r()
    for (const [acc, s] of sessions) if (s.open && rand() < 0.02) {
      const uid = String(100000 + Math.floor(rand() * 4000)); const hit = rand() < 0.3; const e = { uid, from: uid, type: 'participantSendText', text: hit ? 'giá sao' : 'chào shop', id: id(uid), source: 'realtime-update' }; s.items.push(e); s.packets += 1
      if (rand() < 0.2) s.items.push({ ...e }) // cùng gói báo hai lần
      if (hit && t < total - 600) expect.push({ acc, uid, id: e.id, at: now })
      else expect.push({ acc, uid, id: e.id, at: now, no: true })
    }
    await rt.tick(); for (let i = 0; i < 12; i += 1) await Promise.resolve()
    if (t === 7200) { global.gc?.(); heap0 = process.memoryUsage().heapUsed - JSON.stringify(expect).length }
  }
  global.gc?.()
  const sizes = []; for (const r of rt.runners.values()) sizes.push({ seen: r.gather.seen.size, open: r.gather.openCount, recent: r.recentBot.size, inFlight: r.inFlight.size, queue: r.queue.length })
  const bad = []
  for (const x of sizes) if (x.seen > 5000 || x.recent > 501 || x.inFlight > 501 || x.queue > 50) bad.push('phình ' + JSON.stringify(x))
  for (const [k, n] of replied) if (n > 1) bad.push(`trả lời ${n} lần ${k}`)
  // Mỗi câu khớp được trả lời, trừ khi gộp với tin sau của cùng khách trong lúc chờ.
  let missed = 0; const byChat = new Map(); for (const e of expect) { const k = e.acc + ':' + e.uid; if (!byChat.has(k)) byChat.set(k, []); byChat.get(k).push(e) }
  for (const e of expect) if (!e.no && !replied.has(e.acc + ':' + e.id)) { const list = byChat.get(e.acc + ':' + e.uid); const next = list.find(x => x.at > e.at && x.at - e.at <= 40_000); if (!next) missed += 1 }
  if (missed) bad.push(`${missed} câu khớp không được trả lời`)
  const cfg = HOURS * 6; if (calls.config < cfg - 2 || calls.config > cfg + 2) bad.push(`đọc cấu hình ${calls.config} lần, mong ~${cfg}`)
  if (calls.opens > N * (HOURS / 6 + 1)) bad.push(`mở trang ${calls.opens} lần`)
  if (calls.log > HOURS * 360) bad.push('ghi nhật ký quá dày ' + calls.log)
  console.log(`${HOURS} giờ × ${N} tài khoản: ${expect.length} tin khách, ${calls.sends} lần gửi; gọi DB: cấu hình ${calls.config}, xin gửi ${calls.reserve}, báo ${calls.report}, nhật ký ${calls.log} lượt / ${calls.logRows} dòng; mở trang ${calls.opens}`)
  console.log('kích thước ' + JSON.stringify(sizes[0]) + `; bộ nhớ tăng ${((process.memoryUsage().heapUsed - JSON.stringify(expect).length - heap0) / 1e6).toFixed(0)} MB (gồm dữ liệu của chính bài thử)`)
  console.log(bad.length ? bad.slice(0, 10).join('\n') : 'sạch'); process.exit(bad.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })

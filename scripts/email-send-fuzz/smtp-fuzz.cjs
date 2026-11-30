#!/usr/bin/env node
/**
 * Thử ngẫu nhiên phân loại lỗi gửi email: EmailRuntimeService.sendEmail thật + nodemailer thật, máy chủ SMTP giả
 * làm sai ở một bước ngẫu nhiên (trả mã lỗi lấy từ bộ mẫu thật, đóng kết nối, treo, trả rác, cert tự ký...).
 * Máy chủ ghi lại sự thật (đã nhận lệnh DATA chưa, đã nhận trọn lá thư chưa, đã nhận thư chưa) rồi so với phân loại.
 *
 *   node scripts/email-send-fuzz/smtp-fuzz.cjs --seed 1 --n 400 [--verbose]
 *
 * Bất biến:
 *   S1 không bao giờ trả người nhận về hàng đợi (lỗi phía người gửi) khi máy chủ đã nhận trọn lá thư mà không từ chối
 *   S2 "gửi được" chỉ khi máy chủ đã nhận thư (250 sau dấu chấm) và người nhận chính được chấp nhận
 *   S3 lỗi trước lệnh DATA không bao giờ là "không rõ đã gửi"
 *   S4 phân loại khớp mô hình độc lập (expectKinds)
 *   S5 dòng theo dõi: gửi được thì đánh dấu đã gửi, không thì xoá mềm, không cả hai
 *   S6 không lỗi nào ra ngoài mà không phải EmailSendError, không lần gửi nào treo quá 8 giây
 */
'use strict'
const path = require('path')
const net = require('net')
const tls = require('tls')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '..', '..')
const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '300'))
const VERBOSE = args.includes('--verbose')

// ---------- PRNG ----------
let state = SEED >>> 0 || 1
const rand = () => { state ^= state << 13; state >>>= 0; state ^= state >> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]
const chance = p => rand() < p

// ---------- Bộ mẫu trả lời SMTP (Gmail chiếm 98% tài khoản email production 30/11/2026; thêm Lark, Outlook, Yahoo, Zoho) ----------
const CORPUS = require('./smtp-corpus.cjs')

// ---------- Máy chủ SMTP giả ----------
let tlsKey, tlsCert
function ensureCert() {
  if (tlsKey) return
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-fuzz-tls-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=127.0.0.1', '-days', '1',
    '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' })
  tlsKey = fs.readFileSync(path.join(dir, 'k.pem')); tlsCert = fs.readFileSync(path.join(dir, 'c.pem'))
}

/**
 * plan[stage] = { type: 'reply', text } | { type: 'close' } | { type: 'hang' } | { type: 'garbage' }
 * stage: greeting, ehlo, helo, starttls, auth, mail, rcpt0.., data, dataMid, dataEnd
 */
function startServer(scenario) {
  const truth = { dataCmd: false, dot: false, dotReply: null, rcpt: [], connections: 0, gotQuit: false, starttls: false }
  const plan = scenario.plan
  const handle = (socket, opts = {}) => {
    truth.connections++
    let buffer = ''
    let inData = false
    let rcptIndex = 0
    let dataLines = 0
    let dead = false
    const act = (stage, okText) => {
      const p = plan[stage]
      if (!p) { socket.write(okText + '\r\n'); return 'ok' }
      if (p.type === 'reply') { socket.write(p.text + '\r\n'); return p.text.startsWith('2') || p.text.startsWith('3') ? 'ok' : 'fail' }
      if (p.type === 'close') { dead = true; socket.destroy(); return 'dead' }
      if (p.type === 'hang') { dead = true; return 'dead' }
      if (p.type === 'garbage') { socket.write('hello there\r\n'); return 'fail' }
      return 'ok'
    }
    if (!opts.skipGreeting) act('greeting', '220 fake.local ESMTP')
    socket.on('data', chunk => {
      if (dead) return
      buffer += chunk.toString('latin1')
      let index
      while (!dead && (index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (inData) {
          if (line === '.') {
            inData = false
            truth.dot = true
            const r = act('dataEnd', '250 2.0.0 OK queued')
            if (r !== 'dead') truth.dotReply = Number((plan.dataEnd && plan.dataEnd.type === 'reply' ? plan.dataEnd.text : '250').slice(0, 3)) || 0
          } else {
            dataLines++
            if (dataLines === 3 && plan.dataMid) { act('dataMid', ''); }
          }
          continue
        }
        const verb = line.split(/[ :]/)[0].toUpperCase()
        if (verb === 'EHLO') {
          const caps = scenario.mode === 'starttls' && !truth.starttls ? '250-fake.local\r\n250-STARTTLS\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME' : '250-fake.local\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME'
          act(truth.starttls ? 'ehlo2' : 'ehlo', caps)
        } else if (verb === 'HELO') act('helo', '250 fake.local')
        else if (verb === 'STARTTLS') {
          const r = act('starttls', '220 2.0.0 Ready to start TLS')
          if (r === 'ok') {
            dead = true
            socket.removeAllListeners('data')
            const secure = new tls.TLSSocket(socket, { isServer: true, key: tlsKey, cert: tlsCert })
            secure.on('error', () => {})
            truth.starttls = true
            handle(secure, { skipGreeting: true })
            truth.connections--
          }
        } else if (verb === 'AUTH') {
          if (/^AUTH LOGIN$/i.test(line)) { socket.write('334 VXNlcm5hbWU6\r\n'); continue }
          act('auth', '235 2.7.0 Accepted')
        } else if (/^[A-Za-z0-9+/=]+$/.test(line) && line.length > 0 && !/^(MAIL|RCPT|DATA|QUIT|RSET|NOOP)/i.test(line)) {
          // Phần trả lời của AUTH LOGIN (tên / mật khẩu base64).
          if (!socket.__loginStep) { socket.__loginStep = 1; socket.write('334 UGFzc3dvcmQ6\r\n') } else act('auth', '235 2.7.0 Accepted')
        } else if (verb === 'MAIL') act('mail', '250 2.1.0 OK')
        else if (verb === 'RCPT') {
          const stage = `rcpt${rcptIndex++}`
          const r = act(stage, '250 2.1.5 OK')
          truth.rcpt.push(r === 'ok')
        } else if (verb === 'DATA') {
          truth.dataCmd = true
          const r = act('data', '354 Go ahead')
          if (r === 'ok') inData = true
        } else if (verb === 'QUIT') { truth.gotQuit = true; socket.write('221 bye\r\n'); socket.end() }
        else if (verb === 'RSET' || verb === 'NOOP') socket.write('250 OK\r\n')
        else socket.write('502 5.5.1 Unrecognized command\r\n')
      }
    })
    socket.on('error', () => {})
  }
  const server = scenario.mode === 'implicit'
    ? tls.createServer({ key: tlsKey, cert: tlsCert }, s => handle(s))
    : net.createServer(s => handle(s))
  server.on('tlsClientError', () => {})
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, truth })))
}

// ---------- Sinh kịch bản ----------
const STAGE_ORDER = ['greeting', 'ehlo', 'helo', 'starttls', 'ehlo2', 'auth', 'mail', 'rcpt0', 'rcpt1', 'rcpt2', 'data', 'dataMid', 'dataEnd']
const STAGES_BEFORE_DATA = ['greeting', 'ehlo', 'starttls', 'ehlo2', 'auth', 'mail', 'rcpt0']

function makeScenario(id) {
  const mode = pick(['plain', 'starttls', 'starttls', 'starttls', 'implicit'])
  const trustCert = !chance(0.06)
  const cc = chance(0.15) ? (chance(0.5) ? 'cc1@example.com' : 'cc1@example.com, cc2@example.com') : ''
  const tracking = chance(0.7)
  const noAuth = chance(0.05)
  const plan = {}
  const stagesWithTls = mode === 'starttls' ? STAGES_BEFORE_DATA : STAGES_BEFORE_DATA.filter(s => s !== 'starttls' && s !== 'ehlo2')
  const stages = [...stagesWithTls.filter(s => !(noAuth && s === 'auth')), 'data', 'dataMid', 'dataEnd']
  const ccCount = cc ? cc.split(',').length : 0
  for (let i = 1; i <= ccCount; i++) stages.splice(stages.indexOf('rcpt0') + i, 0, `rcpt${i}`)
  const faults = chance(0.12) ? 0 : chance(0.85) ? 1 : 2
  for (let f = 0; f < faults; f++) {
    const stage = pick(stages)
    const type = stage === 'dataMid' ? pick(['close', 'hang']) : pick(['reply', 'reply', 'reply', 'close', 'hang', 'garbage'])
    if (type === 'reply') {
      const pool = CORPUS.forStage(stage)
      plan[stage] = { type, text: pick(pool) }
    } else plan[stage] = { type }
  }
  const toPool = ['khach@example.com', 'khach@example.com', 'Khách <khach@example.com>', ' khach@example.com ',
    'khach@example.com\r\nRCPT TO:<evil@example.com>', 'khách@example.com', 'a@b', '']
  // Người nhận rỗng chỉ khi không có cc (bộ lập lịch đã chặn địa chỉ sai định dạng trước khi gửi).
  const to = pick(cc ? toPool.filter(Boolean) : toPool)
  const refused = chance(0.03)
  return { id, mode, trustCert, cc, tracking, noAuth, plan, stages, to, refused,
    subject: pick(['Chào', '', 'x'.repeat(2000), 'Tiêu đề có dấu 🎉']),
    body: pick(['Nội dung', '', 'a\r\n.\r\nb', '<p>html <a href="https://example.com/x">link</a></p>']),
    isHtml: chance(0.3) }
}

// ---------- Mô hình độc lập: phân loại mong đợi ----------
const code = text => Number(String(text).slice(0, 3))
const DAILY = /\b5\.4\.5\b|daily (user )?sending (limit|quota)|sending limit exceeded|daily (sending )?quota exceeded|SubmissionQuotaExceeded|unusual sending activity|exceeded (the )?(daily|maximum).{0,40}(limit|quota)|maximum credits exceeded/i

// Câu của máy chủ gửi thư (SendGrid) nói rõ lỗi thuộc tài khoản gửi, bất kể bước nào.
function providerKind(t) {
  if (/verified sender identity|not authorized to send from (that|this) (email )?address|unauthenticated senders? not allowed/i.test(t)) return 'sender_config'
  if (/too many recipients received this hour|\(throttled\)|hourly (sending )?(limit|quota)/i.test(t)) return 'rate_limit'
  if (/temporarily blocked from sending/i.test(t)) return 'transient'
  return null
}

/** Tập phân loại chấp nhận được, đi theo đúng thứ tự client gặp các bước. */
function expectKinds(sc) {
  if (sc.refused) return ['transient']
  const toAddr = sc.to.trim()
  if (sc.mode === 'implicit' && !sc.trustCert) return ['sender_config']
  let primaryRejected = false
  let helo = false // EHLO hỏng thì client dùng HELO, không lên TLS
  const isOk = p => !p || (p.type === 'reply' && code(p.text) >= 200 && code(p.text) < 400)
  for (const stage of sc.stages) {
    if (helo && (stage === 'starttls' || stage === 'ehlo2')) continue
    if (stage === 'mail' && !toAddr) return ['rejected'] // nodemailer từ chối thư không có người nhận trước MAIL FROM
    const p = sc.plan[stage]
    if (stage === 'starttls' && isOk(p) && !sc.trustCert) return ['sender_config']
    if (!p) continue
    if (stage === 'dataMid' || stage === 'dataEnd') {
      if (p.type === 'reply') {
        const c = code(p.text)
        if (c < 400) continue
        if (DAILY.test(p.text)) return ['daily_limit']
        if (providerKind(p.text)) return [providerKind(p.text)]
        return c < 500 ? ['transient'] : ['rejected']
      }
      return ['unknown_delivery'] // đã gửi trọn / một phần lá thư rồi mất trả lời
    }
    if (stage === 'data') {
      if (p.type === 'reply') {
        const c = code(p.text)
        if (c >= 200 && c < 400) continue
        if (DAILY.test(p.text)) return ['daily_limit']
        if (providerKind(p.text)) return [providerKind(p.text)]
        return c < 500 ? ['transient'] : ['rejected']
      }
      return ['unknown_delivery'] // máy chủ đã đọc lệnh DATA rồi mới đóng / treo / trả rác: chọn cách an toàn
    }
    if (p.type === 'close' || p.type === 'hang') return stage === 'starttls' || stage === 'ehlo2' ? ['transient', 'sender_config'] : ['transient']
    if (p.type === 'garbage') {
      if (stage === 'ehlo' || stage === 'ehlo2') { if (stage === 'ehlo') helo = true; continue } // client thử HELO
      if (stage.startsWith('rcpt') && stage !== 'rcpt0') continue
      if (stage === 'rcpt0' && sc.cc) { primaryRejected = true; continue } // thư vẫn tới cc
      return stage === 'starttls' || stage === 'auth' ? ['transient', 'sender_config'] : ['transient']
    }
    const c = code(p.text)
    if (c >= 200 && c < 400) continue
    if ((stage === 'ehlo' || stage === 'ehlo2') && c >= 500) { if (stage === 'ehlo') helo = true; continue } // client thử HELO
    if (stage.startsWith('rcpt') && stage !== 'rcpt0') continue // cc bị từ chối không làm hỏng lá thư
    if (stage === 'rcpt0' && sc.cc) { primaryRejected = true; continue } // người nhận chính bị từ chối, thư vẫn tới cc: không gửi lại
    if (DAILY.test(p.text) && c >= 400) return ['daily_limit']
    if (providerKind(p.text)) return [providerKind(p.text)]
    if (c < 500) return ['transient']
    if (stage === 'rcpt0') return ['recipient']
    // Máy chủ từ chối kết nối, đăng nhập hay địa chỉ người gửi: lỗi phía người gửi, không phải của người nhận.
    return ['sender_config']
  }
  return [primaryRejected ? 'recipient' : 'sent']
}

// ---------- Chạy ----------
async function main() {
  ensureCert()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-fuzz-mod-'))
  const outfile = path.join(dir, 'bundle.cjs')
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main/services/emailRuntimeService.ts')],
    bundle: true, platform: 'node', format: 'cjs', outfile, logLevel: 'silent',
    external: ['nodemailer'], nodePaths: [path.join(ROOT, 'node_modules')],
    plugins: [{
      name: 'stub',
      setup(build) {
        build.onResolve({ filter: /data\/supabaseClient$/ }, () => ({ path: 'client', namespace: 'stub' }))
        build.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'service', namespace: 'stub' }))
        build.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({
          contents: args.path === 'client' ? 'export const getSupabaseUrl = () => "https://example.invalid"' : 'export class SupabaseService {}',
          loader: 'js'
        }))
      }
    }]
  })
  process.env.NODE_PATH = path.join(ROOT, 'node_modules')
  require('module').Module._initPaths()
  const nodemailer = require('nodemailer')
  const original = nodemailer.createTransport
  let current = null
  nodemailer.createTransport = opts => original({
    ...opts, connectionTimeout: 1200, greetingTimeout: 1200, socketTimeout: 1500,
    tls: { rejectUnauthorized: current ? !current.trustCert : true }
  })
  const { EmailRuntimeService } = require(outfile)
  const origWarn = console.warn
  console.warn = () => {}

  const failures = []
  const stats = {}
  for (let i = 0; i < N; i++) {
    const sc = makeScenario(i)
    current = sc
    const { server, truth } = await startServer(sc)
    let port = server.address().port
    if (sc.refused) { await new Promise(r => server.close(r)); }
    const calls = { created: 0, marked: 0, deleted: 0, links: 0 }
    const supabase = {
      getAccountEmailSession: async () => ({ session: {
        host: '127.0.0.1', port, secure: sc.mode === 'implicit', user: sc.noAuth ? '' : 'u@example.com', pass: 'p',
        fromEmail: 'u@example.com', ...(sc.cc ? { cc: sc.cc } : {}) } }),
      createEmailMessageTracking: async () => { calls.created++; return { id: 1000 + i, openToken: '11111111-1111-1111-1111-111111111111', openCount: 0, clickCount: 0 } },
      createEmailLinkTrackings: async rows => { calls.links += rows.length; return rows.map((r, k) => ({ id: k + 1, clickToken: '22222222-2222-2222-2222-22222222222' + (k % 10), originalUrl: r.originalUrl, linkIndex: r.linkIndex })) },
      markEmailMessageTrackingSent: async () => { calls.marked++ },
      softDeleteEmailMessageTracking: async () => { calls.deleted++ }
    }
    const service = new EmailRuntimeService(supabase)
    const started = Date.now()
    let got
    let thrown = null
    try {
      const res = await service.sendEmail(1, { to: sc.to, subject: sc.subject, body: sc.body, isHtml: sc.isHtml,
        ...(sc.tracking ? { tracking: { campaignId: 1, inputDataId: i, enableClickTracking: chance(0.5) } } : {}) })
      got = res && res.ok ? 'sent' : 'not-ok'
    } catch (err) {
      thrown = err
      got = err && err.name === 'EmailSendError' ? err.failure.kind : `raw:${err && err.name}`
    }
    const elapsed = Date.now() - started
    await new Promise(r => { try { server.close(() => r()) } catch { r() } ; setTimeout(r, 50) })
    stats[got] = (stats[got] || 0) + 1

    const problems = []
    const expected = expectKinds(sc)
    const senderSide = ['daily_limit', 'rate_limit', 'transient', 'sender_config'].includes(got)
    const accepted = truth.dot && truth.dotReply !== null && truth.dotReply >= 200 && truth.dotReply < 300
    if (senderSide && accepted) problems.push('S1 trả về hàng đợi dù máy chủ đã nhận thư')
    if (senderSide && truth.dot && truth.dotReply === null) problems.push('S1 trả về hàng đợi dù đã gửi trọn lá thư, không rõ đã nhận')
    if (got === 'sent' && !(accepted && truth.rcpt[0])) problems.push('S2 báo gửi được nhưng người nhận chính chưa nhận thư')
    if (got === 'unknown_delivery' && !truth.dataCmd) problems.push('S3 "không rõ đã gửi" dù máy chủ chưa nhận lệnh DATA')
    if (!expected.includes(got)) problems.push(`S4 muốn ${expected.join('|')}, nhận ${got}`)
    if (sc.tracking && calls.created) {
      if (got === 'sent' && (calls.marked !== 1 || calls.deleted !== 0)) problems.push('S5 gửi được mà chưa đánh dấu đã gửi')
      if (got !== 'sent' && (calls.marked !== 0 || calls.deleted !== 1)) problems.push('S5 lỗi mà không xoá mềm dòng theo dõi')
    }
    if (got.startsWith('raw:') || got === 'not-ok') problems.push(`S6 lỗi lạ ${got}: ${thrown && thrown.message}`)
    if (elapsed > 8000) problems.push(`S6 treo ${elapsed} ms`)
    if (problems.length) failures.push({ id: i, problems, got, expected, mode: sc.mode, trustCert: sc.trustCert, cc: sc.cc, to: sc.to, plan: sc.plan, truth, message: thrown && String(thrown.message).slice(0, 160) })
    if (VERBOSE) console.log(i, got, JSON.stringify(sc.plan))
  }
  console.warn = origWarn
  console.log(`seed ${SEED}: ${N} kịch bản, phân loại ${JSON.stringify(stats)}`)
  const byProblem = {}
  for (const f of failures) for (const p of f.problems) { const k = p.replace(/muốn .*/, 'S4'); (byProblem[k] ||= []).push(f) }
  const groups = {}
  for (const f of failures) {
    const stage = Object.keys(f.plan).sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b))[0] || 'none'
    const p = f.plan[stage]
    const key = `${stage}:${p ? (p.type === 'reply' ? String(p.text).slice(0, 12) : p.type) : '-'} ${f.got}≠${f.expected.join('|')} mode=${f.mode}${f.trustCert ? '' : ' untrusted'}${f.cc ? ' cc' : ''}`
    groups[key] = (groups[key] || 0) + 1
  }
  console.log(Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${n} × ${k}`).join('\n'))
  if (!VERBOSE) { console.log(failures.length ? `\nFAILED ${failures.length}/${N}` : `\nOK 0 vi phạm`); if (failures.length) process.exitCode = 1; return }
  for (const [k, list] of Object.entries(byProblem)) {
    console.log(`\n${k}: ${list.length}`)
    for (const f of list.slice(0, 4)) console.log('  ', JSON.stringify({ id: f.id, got: f.got, expected: f.expected, mode: f.mode, trustCert: f.trustCert, cc: f.cc, to: f.to, plan: f.plan, truth: f.truth, message: f.message, problems: f.problems }))
  }
  console.log(failures.length ? `\nFAILED ${failures.length}/${N}` : `\nOK 0 vi phạm`)
  if (failures.length) process.exitCode = 1
}

main().catch(err => { console.error(err); process.exit(1) })

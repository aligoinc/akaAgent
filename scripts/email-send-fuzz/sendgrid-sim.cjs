'use strict'
// node scripts/email-send-fuzz/sendgrid-sim.cjs
// Tài khoản email dùng máy chủ gửi thư kiểu SendGrid (không phải Gmail): chạy EmailRuntimeService thật tới máy chủ SMTP
// giả làm đúng như SendGrid (STARTTLS cổng 587 / 2525, TLS cổng 465, đăng nhập Username "apikey" + API key, câu lỗi công
// khai của SendGrid), rồi kiểm phân loại lỗi và cách bộ chạy xử lý từng ca. Cần openssl (tự tạo chứng chỉ thử trong thư
// mục tạm, tiến trình con tin chứng chỉ đó qua NODE_EXTRA_CA_CERTS, không đổi cấu hình TLS của app).
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), net = require('node:net'), tls = require('node:tls')
const { execFileSync, spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const REPO = path.resolve(__dirname, '../..')

if (!process.argv.includes('--child')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-sg-'))
  const run = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' })
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=Fake SG CA')
  run('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'srv.key', '-out', 'srv.csr', '-subj', '/CN=smtp.sendgrid.test')
  fs.writeFileSync(path.join(dir, 'ext.cnf'), 'subjectAltName=IP:127.0.0.1,DNS:localhost\n')
  run('x509', '-req', '-in', 'srv.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'srv.pem', '-days', '2', '-extfile', 'ext.cnf')
  const r = spawnSync(process.execPath, [__filename, '--child', dir], { stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: path.join(dir, 'ca.pem') } })
  fs.rmSync(dir, { recursive: true, force: true })
  process.exit(r.status ?? 1)
}

const certDir = process.argv[process.argv.indexOf('--child') + 1]
const KEY = fs.readFileSync(path.join(certDir, 'srv.key')), CERT = fs.readFileSync(path.join(certDir, 'srv.pem'))
const GOOD_KEY = 'SG.good-key', NO_CREDITS_KEY = 'SG.no-credits'
const VERIFIED = new Set(['ban@shop-ao.vn'])
const SG_IDENTITY = '550 The from address does not match a verified Sender Identity. Mail cannot be sent until this error is resolved. Visit https://sendgrid.com/docs/for-developers/sending-email/sender-identity/ to see the Sender Identity requirements'

// --- máy chủ giả SendGrid. identityAt: 'mail' (từ chối ở MAIL FROM) hoặc 'data' (sau khi nhận thư).
const seen = []
function session(stream, { implicitTls, identityAt, onUpgrade }) {
  const st = { tls: implicitTls, authed: false, user: null, from: null, rcpts: [], inData: false, buf: '', lineBuf: '', headerFrom: null, pendingLogin: null }
  let sock = stream
  const w = s => sock.write(s + '\r\n')
  const reset = () => { st.from = null; st.rcpts = []; st.headerFrom = null }
  const onLine = line => {
    if (st.pendingLogin === 'user') { st.user = Buffer.from(line, 'base64').toString(); st.pendingLogin = 'pass'; return w('334 UGFzc3dvcmQ6') }
    if (st.pendingLogin === 'pass') { st.pendingLogin = null; return checkKey(Buffer.from(line, 'base64').toString()) }
    const u = line.toUpperCase()
    if (u.startsWith('EHLO')) {
      const caps = ['250-smtp.sendgrid.test', '250-8BITMIME', '250-SIZE 31457280']
      if (!st.tls) caps.push('250-STARTTLS')
      caps.push('250 AUTH PLAIN LOGIN')
      return sock.write(caps.join('\r\n') + '\r\n')
    }
    if (u === 'STARTTLS') {
      w('220 Begin TLS negotiation now')
      sock.removeAllListeners('data')
      const secured = new tls.TLSSocket(sock, { isServer: true, key: KEY, cert: CERT })
      secured.on('error', () => {})
      sock = secured; st.tls = true; st.authed = false
      sock.on('data', onData)
      onUpgrade?.()
      return
    }
    if (u.startsWith('AUTH')) {
      if (!st.tls) return w('530 Must issue a STARTTLS command first')
      const [, mech, initial] = line.split(' ')
      if (mech.toUpperCase() === 'PLAIN') {
        if (!initial) { st.pendingLogin = 'plain'; return w('334 ') }
        const [, user, pass] = Buffer.from(initial, 'base64').toString().split('\0'); st.user = user; return checkKey(pass)
      }
      if (mech.toUpperCase() === 'LOGIN') {
        if (initial) { st.user = Buffer.from(initial, 'base64').toString(); st.pendingLogin = 'pass'; return w('334 UGFzc3dvcmQ6') }
        st.pendingLogin = 'user'; return w('334 VXNlcm5hbWU6')
      }
      return w('504 Unrecognized authentication type')
    }
    if (u.startsWith('MAIL FROM')) {
      if (!st.authed) return w('550 Unauthenticated senders not allowed')
      reset(); st.from = (line.match(/<([^>]*)>/) || [])[1] || ''
      if (st.from.startsWith('khongduoc@')) return w('403 You are not authorized to send from that email address')
      if (identityAt === 'mail' && !VERIFIED.has(st.from)) return w(SG_IDENTITY)
      return w('250 Sender address accepted')
    }
    if (u.startsWith('RCPT TO')) {
      const to = (line.match(/<([^>]*)>/) || [])[1] || ''
      if (to.startsWith('throttle@')) return w('452 Too many recipients received this hour (throttled)')
      if (to.startsWith('blocked@')) return w('550 You are temporarily blocked from sending emails due to repeated bad requests.')
      st.rcpts.push(to); return w('250 Recipient address accepted') // SendGrid nhận mọi người nhận, trả lại sau.
    }
    if (u === 'DATA') { st.inData = true; st.buf = ''; return w('354 Continue') }
    if (u === 'RSET') { reset(); return w('250 Ok') }
    if (u === 'QUIT') { w('221 See you later'); return sock.end() }
    if (u === 'NOOP') return w('250 Ok')
    return w('502 Command not implemented')
  }
  const checkKey = pass => {
    if (st.user !== 'apikey') return w('535 Authentication failed: Bad username / password')
    if (pass === NO_CREDITS_KEY) return w('451 Authentication failed: Maximum credits exceeded')
    if (pass !== GOOD_KEY) return w('535 Authentication failed: Bad username / password')
    st.authed = true; return w('235 Authentication successful')
  }
  const onData = chunk => {
    let text = chunk.toString('latin1')
    if (st.inData) {
      st.buf += text
      const end = st.buf.indexOf('\r\n.\r\n')
      if (end < 0) return
      const msg = st.buf.slice(0, end); text = st.buf.slice(end + 5); st.inData = false
      st.headerFrom = (msg.match(/^From: (.*)$/mi) || [])[1] || null
      seen.push({ tls: st.tls, user: st.user, mailFrom: st.from, headerFrom: st.headerFrom, rcpts: [...st.rcpts], bytes: msg.length })
      if (identityAt === 'data' && !VERIFIED.has(st.from)) w(SG_IDENTITY)
      else w('250 Ok: queued as ' + Math.random().toString(36).slice(2))
      if (!text) return
    }
    st.lineBuf += text
    let i
    while (!st.inData && (i = st.lineBuf.indexOf('\r\n')) >= 0) {
      const line = st.lineBuf.slice(0, i); st.lineBuf = st.lineBuf.slice(i + 2)
      onLine(line)
      if (st.inData && st.lineBuf) { const rest = st.lineBuf; st.lineBuf = ''; onData(Buffer.from(rest, 'latin1')) }
    }
  }
  sock.on('data', onData)
  sock.on('error', () => {})
  sock.write(`220 smtp.sendgrid.test ESMTP service ready\r\n`)
}

function listen(server) { return new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port))) }

const { createLoader } = require(path.join(REPO, 'scripts/find-data-push/load-scheduler.cjs'))
// SG_FAILURE_MODULE=<đường dẫn emailSendFailure.ts khác>: chạy cùng bài với bộ phân loại khác để so.
const failMod = createLoader()(process.env.SG_FAILURE_MODULE || path.join(REPO, 'src/main/services/emailSendFailure.ts'))
const loader = createLoader({
  [path.join(REPO, 'src/main/services/emailSendFailure.ts')]: failMod,
  [path.join(REPO, 'src/main/data/supabaseClient.ts')]: { getSupabaseUrl: () => 'https://x.supabase.co' }
})
const { EmailRuntimeService } = loader(path.join(REPO, 'src/main/services/emailRuntimeService.ts'))
const { planEmailSenderFailure, isEmailSenderSideFailure } = failMod

let passed = 0, failed = 0
async function ok(label, fn) {
  try { await fn(); passed++; console.log('PASS', label) } catch (err) { failed++; console.log('FAIL', label, '\n   ', err.message) }
}

;(async () => {
  const starttlsMail = net.createServer(s => session(s, { implicitTls: false, identityAt: 'mail' }))
  const starttlsData = net.createServer(s => session(s, { implicitTls: false, identityAt: 'data' }))
  const implicit = tls.createServer({ key: KEY, cert: CERT }, s => session(s, { implicitTls: true, identityAt: 'mail' }))
  const P587 = await listen(starttlsMail), P2525 = await listen(starttlsData), P465 = await listen(implicit)

  let cfg
  let seq = 0
  const supabase = {
    getAccountEmailSession: async () => ({ session: cfg }),
    createEmailMessageTracking: async () => ({ id: ++seq, openToken: 't' + seq }),
    createEmailLinkTrackings: async rows => rows.map(r => ({ linkIndex: r.linkIndex, clickToken: 'k' + r.linkIndex })),
    softDeleteEmailMessageTracking: async () => {}, markEmailMessageTrackingSent: async () => {}
  }
  const rt = new EmailRuntimeService(supabase)
  const base = { host: '127.0.0.1', port: P587, secure: false, user: 'apikey', pass: GOOD_KEY, fromEmail: 'ban@shop-ao.vn', brandName: 'Shop Áo' }
  const send = async (patch, to = 'khach@gmail.com') => {
    cfg = { ...base, ...patch }
    const before = seen.length
    const t0 = Date.now()
    try {
      const r = await rt.sendEmail(1, { to, subject: 'Ưu đãi tháng 12', body: 'Chào anh chị, xem tại https://shop-ao.vn/sale', isHtml: false,
        tracking: { campaignId: 1, inputDataId: 1, recipientName: 'A', enableClickTracking: true } })
      return { sent: true, r, rec: seen.slice(before), ms: Date.now() - t0 }
    } catch (err) {
      return { sent: false, err, failure: err.failure, rec: seen.slice(before), ms: Date.now() - t0 }
    }
  }
  const planOf = f => planEmailSenderFailure(f, 1)

  await ok('Cổng 587 (STARTTLS), Username apikey: gửi được, đăng nhập sau khi mã hoá, From đúng email gửi', async () => {
    const r = await send({})
    assert.equal(r.sent, true, r.err && r.err.message)
    assert.equal(r.rec.length, 1)
    assert.equal(r.rec[0].tls, true)
    assert.equal(r.rec[0].user, 'apikey')
    assert.equal(r.rec[0].mailFrom, 'ban@shop-ao.vn')
    assert.match(r.rec[0].headerFrom, /ban@shop-ao\.vn/)
  })
  await ok('Cổng 2525 (STARTTLS) gửi được', async () => {
    const r = await send({ port: P2525 }); assert.equal(r.sent, true, r.err && r.err.message); assert.equal(r.rec[0].tls, true)
  })
  await ok('Cổng 465 có tích SSL gửi được', async () => {
    const r = await send({ port: P465, secure: true }); assert.equal(r.sent, true, r.err && r.err.message); assert.equal(r.rec[0].tls, true)
  })
  await ok('Nút "Kiểm tra kết nối" với apikey + API key đúng: thành công', async () => {
    const v = await rt.verifyConfig({ ...base }); assert.equal(v.ok, true, v.error)
  })
  await ok('Kiểm tra kết nối với API key sai: báo lỗi có câu của SendGrid', async () => {
    const v = await rt.verifyConfig({ ...base, pass: 'SG.sai' }); assert.equal(v.ok, false); assert.match(v.error, /Bad username \/ password/)
  })
  await ok('Username là email thay vì apikey: sai đăng nhập → tạm dừng chiến dịch, người nhận không bị đốt, câu chỉ cách sửa', async () => {
    const r = await send({ user: 'ban@shop-ao.vn' })
    assert.equal(r.sent, false); assert.equal(r.failure.kind, 'sender_config'); assert.equal(r.failure.configReason, 'auth')
    assert.ok(isEmailSenderSideFailure(r.failure))
    const p = planOf(r.failure); assert.equal(p.pauseCampaign, true); assert.match(p.note(), /apikey/)
  })
  await ok('Hết credit (451 Maximum credits exceeded): khoá 180 phút, không tạm dừng, không đốt người nhận', async () => {
    const r = await send({ pass: NO_CREDITS_KEY })
    assert.equal(r.failure.kind, 'daily_limit'); const p = planOf(r.failure); assert.equal(p.lockMinutes, 180); assert.equal(p.pauseCampaign, false)
  })
  await ok('Email gửi chưa xác minh trên SendGrid (từ chối ở MAIL FROM): tạm dừng, câu nhắc Sender Authentication', async () => {
    const r = await send({ fromEmail: 'chua@xacminh.vn' })
    assert.equal(r.failure.kind, 'sender_config'); assert.equal(r.failure.configReason, 'sender_refused')
    assert.match(planOf(r.failure).note(), /Sender Authentication/)
  })
  await ok('Email gửi chưa xác minh (SendGrid từ chối sau khi nhận thư): vẫn là lỗi người gửi, không ghi "thất bại" cho khách', async () => {
    const r = await send({ port: P2525, fromEmail: 'chua@xacminh.vn' })
    assert.equal(r.failure.kind, 'sender_config'); assert.equal(r.failure.configReason, 'sender_refused')
    assert.ok(isEmailSenderSideFailure(r.failure))
  })
  await ok('403 không được gửi bằng địa chỉ này: lỗi người gửi, không thử lại 4 lần rồi báo sai "mất mạng"', async () => {
    const r = await send({ fromEmail: 'khongduoc@shop-ao.vn' })
    assert.equal(r.failure.kind, 'sender_config'); assert.equal(r.failure.configReason, 'sender_refused')
  })
  await ok('452 gửi quá số thư trong giờ (throttled): khoá 60 phút, người nhận về hàng đợi', async () => {
    const r = await send({}, 'throttle@gmail.com')
    assert.equal(r.failure.kind, 'rate_limit'); const p = planOf(r.failure); assert.equal(p.lockMinutes, 60); assert.equal(p.pauseCampaign, false)
  })
  await ok('550 bị khoá tạm vì nhiều lệnh lỗi: thử lại sau 5 phút, không đốt người nhận', async () => {
    const r = await send({}, 'blocked@gmail.com')
    assert.equal(r.failure.kind, 'transient'); assert.equal(planOf(r.failure).lockMinutes, 5)
  })
  await ok('Người nhận không có thật: SendGrid vẫn nhận (250), app ghi "thành công" — SendGrid tự trả lại sau', async () => {
    const r = await send({}, 'khong-ton-tai-xyz@gmail.com'); assert.equal(r.sent, true)
  })
  await ok('Tích SSL nhưng để cổng 587: báo lỗi kết nối nhanh, người nhận về hàng đợi', async () => {
    const r = await send({ secure: true })
    assert.equal(r.sent, false); assert.ok(isEmailSenderSideFailure(r.failure), r.failure && r.failure.kind)
    assert.ok(r.ms < 35_000, `${r.ms} ms`)
    console.log('     ', r.failure.kind, r.failure.configReason || '', `${r.ms} ms`, String(r.err.message).slice(0, 80))
  })
  await ok('Cổng 465 mà không tích SSL: hết hạn chờ chào 30 giây, người nhận về hàng đợi', async () => {
    const r = await send({ port: P465, secure: false })
    assert.equal(r.sent, false); assert.ok(isEmailSenderSideFailure(r.failure), r.failure && r.failure.kind)
    assert.ok(r.ms < 35_000, `${r.ms} ms`)
    console.log('     ', r.failure.kind, `${r.ms} ms`, String(r.err.message).slice(0, 80))
  })

  console.log(failed ? `FAILED ${failed}/${passed + failed}` : `OK ${passed} ca`)
  process.exit(failed ? 1 : 0)
})()

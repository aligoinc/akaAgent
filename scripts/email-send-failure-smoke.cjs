#!/usr/bin/env node
/**
 * Kiểm phân loại lỗi gửi email (src/main/services/emailSendFailure.ts) qua đúng EmailRuntimeService.sendEmail +
 * nodemailer thật, với một máy chủ SMTP giả cục bộ trả từng kiểu lỗi đã gặp trên production (đo 30/11/2026).
 *
 *   node scripts/email-send-failure-smoke.cjs
 */
'use strict'
const path = require('path')
const net = require('net')
const tls = require('tls')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const assert = require('assert/strict')
const esbuild = require('esbuild')

const ROOT = path.join(__dirname, '..')

async function bundleFailure(dir) {
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/main/services/emailSendFailure.ts')],
    bundle: true, platform: 'node', format: 'cjs', outfile: path.join(dir, 'failure.cjs'), logLevel: 'silent'
  })
}

/**
 * Máy chủ SMTP giả. `script` quyết định trả lời từng lệnh; trả 'close' để đóng kết nối ngay.
 */
function startSmtp(script, options = {}) {
  const handle = socket => {
    let buffer = ''
    let inData = false
    const reply = text => { if (text === 'close') socket.destroy(); else socket.write(text + '\r\n') }
    reply(script.greeting || '220 fake.local ESMTP')
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8')
      let index
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (inData) {
          if (line === '.') { inData = false; reply(script.dataEnd || '250 2.0.0 OK queued') }
          else if (script.onDataLine) { const r = script.onDataLine(line); if (r) { reply(r); return } }
          continue
        }
        const verb = line.split(/[ :]/)[0].toUpperCase()
        if (verb === 'EHLO') reply(script.ehlo || '250-fake.local\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME')
        else if (verb === 'AUTH') reply(script.auth || '235 2.7.0 Accepted')
        else if (verb === 'MAIL') reply(script.mail || '250 2.1.0 OK')
        else if (verb === 'RCPT') reply(script.rcpt || '250 2.1.5 OK')
        else if (verb === 'DATA') { const r = script.data || '354 Go ahead'; reply(r); if (r.startsWith('354')) inData = true }
        else if (verb === 'QUIT') { reply('221 bye'); socket.end() }
        else if (verb === 'RSET') reply('250 OK')
        else reply('250 OK')
      }
    })
    socket.on('error', () => {})
  }
  const server = options.tls ? tls.createServer(options.tls, handle) : net.createServer(handle)
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function makeService(EmailRuntimeService, port, extra = {}) {
  const supabase = {
    getAccountEmailSession: async () => ({
      session: { host: '127.0.0.1', port, secure: false, user: 'u@example.com', pass: 'p', fromEmail: 'u@example.com', ...extra }
    })
  }
  return new EmailRuntimeService(supabase)
}

async function sendAndClassify(mod, server, extra) {
  const port = server ? server.address().port : extra.port
  const service = makeService(mod.EmailRuntimeService, port, extra)
  try {
    await service.sendEmail(1, { to: 'r@example.com', subject: 's', body: 'hello' })
    return { kind: 'sent' }
  } catch (err) {
    assert.ok(err instanceof Error)
    assert.equal(err.name, 'EmailSendError', `lỗi phải là EmailSendError, nhận ${err.name}: ${err.message}`)
    return { ...err.failure, message: err.message }
  } finally {
    if (server) server.close()
  }
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-fail-mod-'))
  await bundleFailure(dir)
  const failureMod = require(path.join(dir, 'failure.cjs'))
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
  const mod = require(outfile)
  const results = []
  const expect = async (label, kind, server, extra = {}, more = {}) => {
    const got = await sendAndClassify(mod, server, extra)
    try {
      assert.equal(got.kind, kind)
      for (const [key, value] of Object.entries(more)) assert.equal(got[key], value)
      results.push(`PASS ${label} → ${got.kind}${got.configReason ? `/${got.configReason}` : ''}`)
    } catch (e) {
      results.push(`FAIL ${label}: muốn ${kind} ${JSON.stringify(more)}, nhận ${JSON.stringify(got)}`)
      process.exitCode = 1
    }
  }

  await expect('Gửi bình thường', 'sent', await startSmtp({}))
  await expect('Gmail hết hạn mức ngày ở DATA (550-5.4.5)', 'daily_limit', await startSmtp({
    dataEnd: '550-5.4.5 Daily user sending limit exceeded. For more information on Gmail\r\n550 5.4.5 sending limits'
  }))
  await expect('Gmail từ chối đăng nhập (534-5.7.9)', 'sender_config', await startSmtp({
    auth: '534-5.7.9 Please log in with your web browser and then try again.\r\n534 5.7.9 Learn more'
  }), {}, { configReason: 'auth' })
  await expect('Sai mật khẩu (535)', 'sender_config', await startSmtp({ auth: '535 5.7.8 Username and Password not accepted' }), {}, { configReason: 'auth' })
  await expect('Người nhận không tồn tại ở RCPT (550 5.1.1)', 'recipient', await startSmtp({ rcpt: '550 5.1.1 The email account that you tried to reach does not exist.' }))
  await expect('Máy chủ bận tạm thời ở MAIL FROM (421)', 'transient', await startSmtp({ mail: '421 4.7.0 Try again later' }))
  await expect('Thư bị từ chối ở DATA (552 dung lượng)', 'rejected', await startSmtp({ dataEnd: '552 5.3.4 Message size exceeds fixed limit' }))
  await expect('Đứt kết nối sau lời chào, trước khi đăng nhập', 'transient', await startSmtp({ auth: 'close' }))
  await expect('Đứt kết nối ở MAIL FROM (chưa gửi lá thư)', 'transient', await startSmtp({ mail: 'close' }))
  await expect('Đứt kết nối ở RCPT TO (chưa gửi lá thư)', 'transient', await startSmtp({ rcpt: 'close' }))
  await expect('Đứt kết nối khi đang gửi nội dung thư', 'unknown_delivery', await startSmtp({ onDataLine: () => 'close' }))
  await expect('Đứt kết nối sau khi gửi xong nội dung, trước khi có trả lời', 'unknown_delivery', await startSmtp({ dataEnd: 'close' }))

  // Cổng không ai nghe: lỗi kết nối, chắc chắn chưa gửi.
  const closed = await startSmtp({})
  const closedPort = closed.address().port
  await new Promise(resolve => closed.close(resolve))
  await expect('Không kết nối được (ECONNREFUSED)', 'transient', null, { port: closedPort })

  // Chứng chỉ tự ký (secure = true).
  const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-fail-tls-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=fake.local', '-days', '1',
    '-keyout', path.join(keyDir, 'k.pem'), '-out', path.join(keyDir, 'c.pem')], { stdio: 'ignore' })
  const tlsServer = await startSmtp({}, { tls: { key: fs.readFileSync(path.join(keyDir, 'k.pem')), cert: fs.readFileSync(path.join(keyDir, 'c.pem')) } })
  await expect('Chứng chỉ tự ký', 'sender_config', tlsServer, { secure: true }, { configReason: 'certificate' })

  // Đọc cấu hình tài khoản lỗi (mạng tới DB): chưa gửi.
  const dbFail = new mod.EmailRuntimeService({ getAccountEmailSession: async () => { throw new Error('Failed to get account email session: TypeError: fetch failed') } })
  try { await dbFail.sendEmail(1, { to: 'r@example.com', subject: 's', body: 'b' }); results.push('FAIL lỗi DB phải ném'); process.exitCode = 1 }
  catch (err) {
    if (err.failure && err.failure.kind === 'transient') results.push('PASS Đọc cấu hình tài khoản lỗi (fetch failed) → transient')
    else { results.push(`FAIL Đọc cấu hình tài khoản lỗi: ${JSON.stringify(err.failure)}`); process.exitCode = 1 }
  }
  const noConfig = new mod.EmailRuntimeService({ getAccountEmailSession: async () => ({ session: null }) })
  try { await noConfig.sendEmail(1, { to: 'r@example.com', subject: 's', body: 'b' }) }
  catch (err) {
    if (err.failure && err.failure.kind === 'sender_config' && err.failure.configReason === 'not_configured') results.push('PASS Tài khoản chưa cài SMTP → sender_config/not_configured')
    else { results.push(`FAIL Tài khoản chưa cài SMTP: ${JSON.stringify(err.failure)}`); process.exitCode = 1 }
  }

  // Kế hoạch xử lý.
  const { planEmailSenderFailure, isEmailSenderSideFailure, EMAIL_TRANSIENT_PAUSE_THRESHOLD } = failureMod
  const checks = [
    ['Hết hạn mức ngày: khoá 180 phút, không dừng', () => { const p = planEmailSenderFailure({ kind: 'daily_limit' }, 0); return p.lockMinutes === 180 && !p.pauseCampaign && p.note('10:00 01/12').includes('10:00 01/12') }],
    ['Sai đăng nhập: tạm dừng, nhắc mật khẩu ứng dụng', () => { const p = planEmailSenderFailure({ kind: 'sender_config', configReason: 'auth' }, 0); return p.pauseCampaign && !p.lockMinutes && p.note().includes('mật khẩu ứng dụng') }],
    ['Lỗi kết nối lần 1: khoá 5 phút', () => { const p = planEmailSenderFailure({ kind: 'transient' }, 1); return p.lockMinutes === 5 && !p.pauseCampaign }],
    [`Lỗi kết nối lần ${EMAIL_TRANSIENT_PAUSE_THRESHOLD}: tạm dừng`, () => planEmailSenderFailure({ kind: 'transient' }, EMAIL_TRANSIENT_PAUSE_THRESHOLD).pauseCampaign],
    ['Không rõ đã gửi / người nhận / bị từ chối không phải lỗi phía người gửi', () =>
      !isEmailSenderSideFailure({ kind: 'unknown_delivery' }) && !isEmailSenderSideFailure({ kind: 'recipient' }) && !isEmailSenderSideFailure({ kind: 'rejected' })]
  ]
  for (const [label, fn] of checks) {
    if (fn()) results.push(`PASS ${label}`)
    else { results.push(`FAIL ${label}`); process.exitCode = 1 }
  }

  console.log(results.join('\n'))
  console.log(process.exitCode ? 'FAILED' : `OK ${results.length} ca`)
}

main().catch(err => { console.error(err); process.exit(1) })

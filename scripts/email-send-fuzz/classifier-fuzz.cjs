#!/usr/bin/env node
/**
 * Thử ngẫu nhiên classifyEmailSendFailure / planEmailSenderFailure với lỗi lấy từ production (câu lỗi chiến dịch
 * email_send đọc 30/11/2026, đã bỏ email / mã theo dõi) dựng lại theo đúng hình dạng nodemailer, cộng biến thể sai lệch
 * cố ý: mã trả lời dạng chuỗi / NaN / âm / 99999, lỗi là chuỗi / số / null / object rỗng, câu hoa thường, xuống dòng lạ.
 *
 *   node scripts/email-send-fuzz/classifier-fuzz.cjs --seed 1 --n 20000
 *
 * Bất biến:
 *   C1 không ném lỗi; kind thuộc danh sách; configReason chỉ có khi sender_config và thuộc danh sách
 *   C2 chưa gửi lệnh DATA thì không bao giờ là "không rõ đã gửi"
 *   C3 đã gửi lệnh DATA mà không có mã trả lời SMTP hợp lệ (100–599) thì không bao giờ trả người nhận về hàng đợi
 *   C4 mã 2xx / 3xx không bao giờ ra lỗi phía người gửi
 *   C5 kế hoạch xử lý luôn có câu không rỗng, không lộ "undefined" / "NaN", khoá 5, 60 hoặc 180 phút hoặc tạm dừng
 *   C6 câu lỗi production phân loại đúng như kỳ vọng ghi kèm
 */
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const { createLoader, root } = require('../find-data-push/load-scheduler.cjs')

const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '20000'))
let state = SEED >>> 0 || 1
const rand = () => { state ^= state << 13; state >>>= 0; state ^= state >> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]
const chance = p => rand() < p

const mod = createLoader()(path.join(root, 'src/main/services/emailSendFailure.ts'))
const { classifyEmailSendFailure, planEmailSenderFailure, isEmailSenderSideFailure, EmailSendError } = mod
const KINDS = new Set(['daily_limit', 'rate_limit', 'transient', 'sender_config', 'recipient', 'rejected', 'unknown_delivery'])
const REASONS = new Set(['auth', 'certificate', 'not_configured', 'server_refused', 'sender_refused'])
const corpus = require('./smtp-corpus.cjs')

const nmError = (message, code, response, command) => {
  const err = new Error(response ? `${message}: ${response}` : message)
  if (code) err.code = code
  if (response) { err.response = response; const c = Number((response.match(/^\d+/) || [])[0]); if (c) err.responseCode = c }
  if (command) err.command = command
  return err
}

// Lỗi production (đếm 17/06–30/11/2026) kèm phân loại mong đợi. envelope: lỗi xảy ra sau lệnh DATA hay chưa.
const PRODUCTION = [
  { n: 142, err: () => nmError('Data command failed', 'EENVELOPE', corpus.GMAIL_DAILY, 'DATA'), envelope: true, want: 'daily_limit' },
  { n: 20, err: () => nmError('Invalid login', 'EAUTH', '534-5.7.9 Please log in with your web browser and then try again. For more\r\n534 5.7.9  https://support.google.com/mail/?p=WebLoginRequired - gsmtp', 'AUTH PLAIN'), envelope: false, want: 'sender_config' },
  { n: 16, err: () => nmError('Invalid login', 'EAUTH', '534-5.7.14 <https://accounts.google.com/signin/continue?sarp=1>\r\n534 5.7.14 Please log in via your web browser - gsmtp', 'AUTH PLAIN'), envelope: false, want: 'sender_config' },
  { n: 19, err: () => { const e = new Error('read ECONNRESET'); e.code = 'ESOCKET'; e.command = 'CONN'; return e }, envelope: false, want: 'transient' },
  { n: 19, err: () => { const e = new Error('read ECONNRESET'); e.code = 'ESOCKET'; e.command = 'CONN'; return e }, envelope: true, want: 'unknown_delivery' },
  { n: 6, err: () => nmError('Timeout', 'ETIMEDOUT', false, 'CONN'), envelope: true, want: 'unknown_delivery' },
  { n: 6, err: () => nmError('Timeout', 'ETIMEDOUT', false, 'CONN'), envelope: false, want: 'transient' },
  { n: 4, err: () => { const e = new Error('self signed certificate in certificate chain'); e.code = 'ESOCKET'; e.command = 'CONN'; return e }, envelope: false, want: 'sender_config' },
  { n: 4, err: () => nmError('Connection closed unexpectedly', 'ECONNECTION', false, 'CONN'), envelope: true, want: 'unknown_delivery' },
  { n: 2, err: () => new Error('Failed to get account email session: TypeError: fetch failed'), envelope: false, want: 'transient' },
  { n: 3, err: () => { const e = new Error('connect ETIMEDOUT 74.125.130.108:465'); e.code = 'ESOCKET'; e.command = 'CONN'; return e }, envelope: false, want: 'transient' },
  { n: 1, err: () => new Error('Tài khoản email chưa được cấu hình SMTP'), envelope: false, want: 'sender_config' },
  { n: 1, err: () => nmError('Can\'t send mail - all recipients were rejected', 'EENVELOPE', '550 5.1.1 User unknown', 'RCPT TO'), envelope: false, want: 'recipient' },
  { n: 1, err: () => nmError('No recipients defined', 'EENVELOPE', false, 'API'), envelope: false, want: 'rejected' },
  { n: 1, err: () => nmError('Message failed', 'EMESSAGE', '552 5.3.4 Message size exceeds fixed limit', 'DATA'), envelope: true, want: 'rejected' },
  { n: 1, err: () => nmError('Message failed', 'EMESSAGE', 'garbage reply', 'DATA'), envelope: true, want: 'unknown_delivery' },
  { n: 1, err: () => nmError('Invalid greeting. response=554 5.7.1 blocked', 'EPROTOCOL', '554 5.7.1 blocked', 'CONN'), envelope: false, want: 'sender_config' },
  { n: 1, err: () => nmError('Mail command failed', 'EENVELOPE', '553 5.7.1 Sender address rejected', 'MAIL FROM'), envelope: false, want: 'sender_config' },
  { n: 1, err: () => nmError('Invalid login', 'EAUTH', '454 4.7.0 Too many login attempts, please try again later.', 'AUTH LOGIN'), envelope: false, want: 'transient' },
  { n: 1, err: () => nmError('Message failed', 'EMESSAGE', corpus.OUTLOOK_QUOTA, 'DATA'), envelope: true, want: 'daily_limit' },
  // SendGrid: câu công khai của SendGrid, không có trên production (khách chưa dùng). Bước gửi là bước SendGrid hay trả.
  { n: 0, err: () => nmError('Mail command failed', 'EENVELOPE', corpus.SG_IDENTITY, 'MAIL FROM'), envelope: false, want: 'sender_config' },
  { n: 0, err: () => nmError('Message failed', 'EMESSAGE', corpus.SG_IDENTITY, 'DATA'), envelope: true, want: 'sender_config' },
  { n: 0, err: () => nmError('Mail command failed', 'EENVELOPE', corpus.SG_NOT_AUTHORIZED, 'MAIL FROM'), envelope: false, want: 'sender_config' },
  { n: 0, err: () => nmError('Invalid login', 'EAUTH', corpus.SG_CREDITS, 'AUTH PLAIN'), envelope: false, want: 'daily_limit' },
  { n: 0, err: () => nmError('Invalid login', 'EAUTH', corpus.SG_BAD_LOGIN, 'AUTH PLAIN'), envelope: false, want: 'sender_config' },
  { n: 0, err: () => nmError('Can\'t send mail - all recipients were rejected', 'EENVELOPE', corpus.SG_THROTTLED, 'RCPT TO'), envelope: false, want: 'rate_limit' },
  { n: 0, err: () => nmError('Can\'t send mail - all recipients were rejected', 'EENVELOPE', corpus.SG_BLOCKED, 'RCPT TO'), envelope: false, want: 'transient' },
  { n: 0, err: () => nmError('Mail command failed', 'EENVELOPE', corpus.SG_UNAUTH, 'MAIL FROM'), envelope: false, want: 'sender_config' }
]

function mutate(err) {
  const r = rand()
  if (r < 0.05) return pick([null, undefined, 'socket hang up', 42, {}, [], { message: 123 }, { message: null, responseCode: 550 }, Symbol('x')])
  const e = err instanceof Error ? err : new Error(String(err))
  if (chance(0.15)) e.responseCode = pick(['550', NaN, Infinity, -1, 99999, 0, 2.5e3, null, true, 250, 354, 421.7])
  if (chance(0.1)) e.message = chance(0.5) ? e.message.toUpperCase() : e.message.replace(/\r\n/g, '\n  ')
  if (chance(0.08)) e.code = pick(['EAUTH', 'ETLS', 'EDNS', 'ESTREAM', '', null, 123])
  if (chance(0.05)) e.command = pick(['', null, 'XYZ', 'RCPT TO', 'MAIL FROM', 'AUTH XOAUTH2', 'DATA'])
  if (chance(0.03)) e.response = pick([null, 12, '', '421 4.7.0 Try again later'])
  return e
}

const validCode = c => typeof c === 'number' && Number.isInteger(c) && c >= 100 && c <= 599
let passed = 0
const violations = []
function check(label, fn) { try { fn() } catch (err) { violations.push(`${label}: ${err.message}`) } }

// C6 trên câu production nguyên văn.
for (const p of PRODUCTION) {
  const got = classifyEmailSendFailure(p.err(), p.envelope)
  check(`C6 ${p.err().message.slice(0, 60)} (envelope ${p.envelope})`, () => assert.equal(got.kind, p.want))
}

for (let i = 0; i < N; i++) {
  const base = pick(PRODUCTION)
  const envelope = chance(0.5)
  const raw = chance(0.7) ? mutate(base.err()) : mutate(nmError('Reply', pick(['EENVELOPE', 'EMESSAGE', 'EPROTOCOL', 'EAUTH', 'ECONNECTION']),
    pick([...corpus.forStage('greeting'), ...corpus.forStage('auth'), ...corpus.forStage('mail'), ...corpus.forStage('rcpt0'), ...corpus.forStage('dataEnd')]),
    pick(['CONN', 'EHLO', 'HELO', 'STARTTLS', 'AUTH PLAIN', 'MAIL FROM', 'RCPT TO', 'DATA', 'API'])))
  let f
  try { f = classifyEmailSendFailure(raw, envelope) } catch (err) { violations.push(`C1 ném lỗi: ${err.message}`); continue }
  const label = `#${i} ${typeof raw === 'object' && raw ? String(raw.message).slice(0, 50) : String(raw)} envelope=${envelope} code=${raw && raw.code} rc=${raw && String(raw.responseCode)} cmd=${raw && raw.command}`
  check(`C1 ${label}`, () => {
    assert.ok(KINDS.has(f.kind), `kind ${f.kind}`)
    if (f.kind === 'sender_config') assert.ok(REASONS.has(f.configReason), `configReason ${f.configReason}`)
    else assert.equal(f.configReason, undefined)
    if (f.responseCode !== undefined) assert.ok(validCode(f.responseCode), `responseCode ${f.responseCode}`)
  })
  const rc = raw && typeof raw === 'object' ? raw.responseCode : undefined
  if (!envelope) check(`C2 ${label}`, () => assert.notEqual(f.kind, 'unknown_delivery'))
  if (envelope && !(validCode(rc) && rc >= 400)) check(`C3 ${label}`, () => assert.ok(!isEmailSenderSideFailure(f), `→ ${f.kind}`))
  if (validCode(rc) && rc < 400) check(`C4 ${label}`, () => assert.ok(!isEmailSenderSideFailure(f) || !envelope, `→ ${f.kind}`))
  if (isEmailSenderSideFailure(f)) {
    const plan = planEmailSenderFailure(f, Math.floor(rand() * 6))
    check(`C5 ${label}`, () => {
      const note = plan.note(chance(0.5) ? '10:00 01/12' : undefined)
      assert.ok(note && !/undefined|NaN|\[object/.test(note), `note ${note}`)
      assert.ok(plan.shortReason && !/undefined/.test(plan.shortReason))
      assert.ok(plan.pauseCampaign ? plan.lockMinutes === undefined : [5, 60, 180].includes(plan.lockMinutes), `lock ${plan.lockMinutes}`)
    })
  }
  // EmailSendError đã phân loại thì giữ nguyên.
  if (chance(0.01)) check(`C1 giữ phân loại EmailSendError`, () => assert.deepEqual(classifyEmailSendFailure(new EmailSendError('x', f), !envelope), f))
  passed++
}

console.log(`seed ${SEED}: ${N} lỗi ngẫu nhiên + ${PRODUCTION.length} câu production`)
const groups = {}
for (const v of violations) { const k = v.replace(/#\d+ /, '').replace(/^(C\d) .*?: /, '$1 ').slice(0, 160); groups[k] = (groups[k] || 0) + 1 }
for (const [k, n] of Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${n} × ${k}`)
if (violations.length) { console.log(violations.slice(0, 6).join('\n')); console.log(`FAILED ${violations.length}`); process.exitCode = 1 }
else console.log('OK 0 vi phạm')

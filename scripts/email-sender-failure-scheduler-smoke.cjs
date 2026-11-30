#!/usr/bin/env node
/**
 * Bộ lập lịch thật (CampaignScheduler.emailSendMessage + applyHelperMilestoneControls) với lỗi gửi email đã phân loại:
 *  - lỗi phía người gửi (hết hạn mức ngày, mạng, sai đăng nhập) → không ghi "thất bại", không tính lượt,
 *    người nhận về hàng đợi; khoá thao tác "Gửi email" của tài khoản hoặc tạm dừng chiến dịch;
 *  - lỗi khác giữ cách cũ (ghi "thất bại"); thư bị máy chủ từ chối thì không tính lượt.
 *
 *   node scripts/email-sender-failure-scheduler-smoke.cjs
 */
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const { createLoader, loadScheduler, root } = require('./find-data-push/load-scheduler.cjs')

const load = createLoader()
const { EmailSendError } = load(path.join(root, 'src/main/services/emailSendFailure.ts'))
const failureFile = path.join(root, 'src/main/services/emailSendFailure.ts')
const { CampaignScheduler } = loadScheduler({ './emailSendFailure': load(failureFile) })

let passed = 0
const ok = (label, fn) => {
  try { fn(); passed++; console.log(`PASS ${label}`) } catch (err) { console.log(`FAIL ${label}: ${err.message}`); process.exitCode = 1 }
}

function makeScheduler(sendImpl) {
  const scheduler = Object.create(CampaignScheduler.prototype)
  const calls = { disable: [], campaignUpdates: [], logs: [] }
  scheduler.emailTransientFailureStreaks = new Map()
  scheduler.failedRunErrorPolicies = new Map()
  scheduler.attemptedRunErrorPolicies = new Set()
  scheduler.failedCampaignRuns = new Map()
  scheduler.campaignContentPreparationRuns = new Set()
  scheduler.mainWindow = { webContents: { send: () => {} } }
  scheduler.emailRuntime = {
    checkRecipientExists: async () => ({ status: 'unknown' }),
    sendEmail: sendImpl
  }
  scheduler.supabase = {
    getRuntimeClock: async () => ({ dbNow: '2026-11-30T03:00:00.000Z', vietnamDateKey: '2026-11-30', nextVietnamMidnight: '2026-11-30T17:00:00.000Z' }),
    disableAccountActions: async (...args) => { calls.disable.push(args) },
    checkEmailSuppressions: async () => new Map()
  }
  scheduler.updateCampaignAndBroadcast = async (id, updates) => { calls.campaignUpdates.push({ id, ...updates }) }
  scheduler.getTemplateBusinessNow = async () => new Date('2026-11-30T03:00:00Z')
  scheduler.renderZaloTemplate = text => text
  scheduler.rewriteEmailPlainTextBodyForRun = async (_a, _c, _o, body) => body
  return { scheduler, calls }
}

const account = { id: 7, staffId: 1, organizationId: 1 }
const campaign = { id: 11, name: 'Thử email', extraSettings: {} }
const options = { to: 'khach@example.com', subject: 'Chào', body: 'Nội dung', inputData: { id: 99 } }
const throwing = (message, failure) => async () => { throw new EmailSendError(message, failure) }

function summaryAfter(scheduler, detail) {
  const summary = { hasSuccess: false, hasFailure: false, hasHardFailure: false, hasError: false,
    failureReasons: [], errorReasons: [], failureRootReasons: [], errorRootReasons: [] }
  scheduler.applyHelperMilestoneControls(summary, detail)
  return summary
}

async function main() {
  // 1. Hết hạn mức ngày.
  {
    const { scheduler, calls } = makeScheduler(throwing('Data command failed: 550-5.4.5 Daily user sending limit exceeded', { kind: 'daily_limit', responseCode: 550 }))
    const res = await scheduler.emailSendMessage(account, campaign, options)
    const summary = summaryAfter(scheduler, res.detail)
    ok('Hết hạn mức ngày: không ghi dòng lịch sử, không tính lượt', () => {
      assert.equal(res.ok, false)
      assert.equal(res.detail.createDetail, false)
      assert.equal(res.detail.status, undefined)
      assert.equal(res.detail.countsTowardLimit, false)
      assert.equal(res.detail.countsTowardBadTarget, false)
    })
    ok('Hết hạn mức ngày: người nhận về hàng đợi, dừng lượt', () => {
      assert.equal(summary.resetInputToPending, true)
      assert.equal(summary.stopAfterTarget, true)
      assert.match(summary.pendingNote, /hết hạn mức gửi trong ngày/)
    })
    ok('Hết hạn mức ngày: khoá "Gửi email" của tài khoản 180 phút, giờ mở theo giờ DB', () => {
      assert.equal(calls.disable.length, 1)
      const [accountId, codes, minutes, context] = calls.disable[0]
      assert.equal(accountId, 7)
      assert.deepEqual(codes, ['email_send'])
      assert.equal(minutes, 180)
      assert.equal(context.dateEnable, '2026-11-30T06:00:00.000Z')
      assert.match(context.reason, /lúc 13:00 30\/11/)
      assert.equal(calls.campaignUpdates.length, 0)
    })
    ok('Hết hạn mức ngày: câu tiến trình không lộ mã kỹ thuật', () => {
      assert.equal(res.detail.log, 'Chưa gửi được email đến khach@example.com: máy chủ thư báo tài khoản đã hết hạn mức gửi trong ngày')
    })
  }

  // 1b. Máy chủ gửi thư (SendGrid) giới hạn số thư theo giờ: khoá 60 phút, không tạm dừng.
  {
    const { scheduler, calls } = makeScheduler(throwing("Can't send mail - all recipients were rejected: 452 Too many recipients received this hour (throttled)", { kind: 'rate_limit', responseCode: 452 }))
    const res = await scheduler.emailSendMessage(account, campaign, options)
    const summary = summaryAfter(scheduler, res.detail)
    ok('Giới hạn theo giờ: không ghi dòng lịch sử, người nhận về hàng đợi, khoá 60 phút', () => {
      assert.equal(res.detail.createDetail, false)
      assert.equal(summary.resetInputToPending, true)
      assert.equal(calls.disable.length, 1)
      assert.equal(calls.disable[0][2], 60)
      assert.equal(calls.disable[0][3].dateEnable, '2026-11-30T04:00:00.000Z')
      assert.equal(calls.campaignUpdates.length, 0)
      assert.match(summary.pendingNote, /quá số thư cho phép trong giờ\. App sẽ tự gửi tiếp lúc 11:00 30\/11/)
    })
  }

  // 2. Sai đăng nhập: tạm dừng chiến dịch, không khoá.
  {
    const { scheduler, calls } = makeScheduler(throwing('Invalid login: 534-5.7.9 Please log in with your web browser', { kind: 'sender_config', configReason: 'auth', responseCode: 534 }))
    const res = await scheduler.emailSendMessage(account, campaign, options)
    ok('Sai đăng nhập: tạm dừng chiến dịch kèm hướng dẫn mật khẩu ứng dụng', () => {
      assert.equal(calls.disable.length, 0)
      assert.equal(calls.campaignUpdates.length, 1)
      assert.equal(calls.campaignUpdates[0].status, 'tạm dừng')
      assert.match(calls.campaignUpdates[0].note, /mật khẩu ứng dụng/)
      assert.equal(res.detail.resetInputToPending, true)
      assert.equal(res.detail.countsTowardLimit, false)
    })
  }

  // 3. Lỗi kết nối: 3 lần khoá 5 phút, lần 4 tạm dừng; gửi được thì đếm lại từ đầu.
  {
    let mode = 'fail'
    const { scheduler, calls } = makeScheduler(async () => {
      if (mode === 'fail') throw new EmailSendError('read ECONNRESET', { kind: 'transient' })
      return { ok: true, messageId: '<m>' }
    })
    for (let i = 0; i < 3; i++) await scheduler.emailSendMessage(account, campaign, options)
    ok('Lỗi kết nối 3 lần liền: khoá 5 phút mỗi lần, chưa tạm dừng', () => {
      assert.deepEqual(calls.disable.map(c => c[2]), [5, 5, 5])
      assert.equal(calls.campaignUpdates.length, 0)
    })
    mode = 'ok'
    const sent = await scheduler.emailSendMessage(account, campaign, options)
    ok('Gửi được: ghi thành công như cũ, đếm lỗi kết nối về 0', () => {
      assert.equal(sent.detail.status, 'thành công')
      assert.equal(scheduler.emailTransientFailureStreaks.has(campaign.id), false)
    })
    mode = 'fail'
    for (let i = 0; i < 4; i++) await scheduler.emailSendMessage(account, campaign, options)
    ok('Lỗi kết nối 4 lần liền sau đó: lần 4 tạm dừng chiến dịch', () => {
      assert.equal(calls.disable.length, 6)
      assert.equal(calls.campaignUpdates.length, 1)
      assert.equal(calls.campaignUpdates[0].status, 'tạm dừng')
      assert.match(calls.campaignUpdates[0].note, /4 lần thử liên tiếp/)
    })
  }

  // 4. Không rõ đã gửi: giữ cách cũ, không gửi lại.
  {
    const { scheduler, calls } = makeScheduler(throwing('Connection closed unexpectedly', { kind: 'unknown_delivery' }))
    const res = await scheduler.emailSendMessage(account, campaign, options)
    const summary = summaryAfter(scheduler, res.detail)
    ok('Không rõ đã gửi: ghi "thất bại", tính lượt, không trả về hàng đợi', () => {
      assert.equal(res.detail.createDetail, true)
      assert.equal(res.detail.status, 'thất bại')
      assert.equal(res.detail.countsTowardLimit, true)
      assert.equal(summary.resetInputToPending, undefined)
      assert.equal(calls.disable.length + calls.campaignUpdates.length, 0)
    })
  }

  // 5. Máy chủ từ chối lá thư: "thất bại", không tính lượt.
  {
    const { scheduler } = makeScheduler(throwing('Message failed: 552 5.3.4 Message size exceeds fixed limit', { kind: 'rejected', responseCode: 552 }))
    const res = await scheduler.emailSendMessage(account, campaign, options)
    ok('Thư bị từ chối: ghi "thất bại", không tính lượt, vẫn tính chuỗi lỗi', () => {
      assert.equal(res.detail.status, 'thất bại')
      assert.equal(res.detail.countsTowardLimit, false)
      assert.equal(res.detail.countsTowardBadTarget, true)
    })
  }

  // 6. Lỗi lạ không phải EmailSendError: coi như không rõ đã gửi (an toàn).
  {
    const { scheduler } = makeScheduler(async () => { throw new Error('boom') })
    const res = await scheduler.emailSendMessage(account, campaign, options)
    ok('Lỗi lạ: giữ cách cũ ("thất bại", không gửi lại)', () => {
      assert.equal(res.detail.status, 'thất bại')
      assert.equal(res.detail.resetInputToPending, undefined)
    })
  }

  console.log(process.exitCode ? 'FAILED' : `OK ${passed} khẳng định`)
}

main().catch(err => { console.error(err); process.exit(1) })

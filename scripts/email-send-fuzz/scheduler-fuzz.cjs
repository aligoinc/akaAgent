#!/usr/bin/env node
/**
 * Thử ngẫu nhiên bộ lập lịch thật (CampaignScheduler.emailSendMessage + applyHelperMilestoneControls) với chuỗi kết quả
 * gửi email xen kẽ giữa nhiều chiến dịch, có lỗi DB cố ý (đọc giờ DB, ghi khoá, ghi tạm dừng, lấy nội dung lỗi) và dữ
 * liệu sai lệch (lỗi không phải EmailSendError, phân loại lạ, người nhận rỗng / có khoảng trắng). So với mô hình độc lập.
 *
 *   node scripts/email-send-fuzz/scheduler-fuzz.cjs --seed 1 --n 3000
 */
'use strict'
const path = require('node:path')
const { createLoader, loadScheduler, root } = require('../find-data-push/load-scheduler.cjs')

const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '2000'))
let state = SEED >>> 0 || 1
const rand = () => { state ^= state << 13; state >>>= 0; state ^= state >> 17; state ^= state << 5; state >>>= 0; return state / 4294967296 }
const pick = list => list[Math.floor(rand() * list.length)]
const chance = p => rand() < p

const load = createLoader()
const failureFile = path.join(root, 'src/main/services/emailSendFailure.ts')
const failureMod = load(failureFile)
const { EmailSendError } = failureMod
const { CampaignScheduler } = loadScheduler({ './emailSendFailure': failureMod })

const OUTCOMES = [
  ['sent', 30],
  ['daily_limit', 8], ['transient', 18], ['sender_config:auth', 4], ['sender_config:certificate', 1],
  ['sender_config:not_configured', 1], ['sender_config:server_refused', 2], ['sender_config:sender_refused', 2],
  ['recipient', 6], ['rejected', 4], ['unknown_delivery', 6], ['raw_error', 3], ['weird_kind', 1],
  ['recipient_not_found', 4], ['prepare_throws', 2], ['empty_to', 1],
  ['suppressed', 5], ['suppression_read_fails', 2]
]
const totalWeight = OUTCOMES.reduce((sum, [, w]) => sum + w, 0)
function pickOutcome() {
  let r = rand() * totalWeight
  for (const [name, w] of OUTCOMES) { r -= w; if (r < 0) return name }
  return 'sent'
}

const SENDER_SIDE = new Set(['daily_limit', 'transient', 'sender_config'])

async function main() {
  const campaignCount = 1 + (SEED % 4)
  const campaigns = Array.from({ length: campaignCount }, (_, k) => ({ id: 100 + k, name: `C${k}`, extraSettings: {}, organizationId: 1 }))
  const account = { id: 7, staffId: 1, organizationId: 1 }
  const calls = { disable: [], updates: [] }
  let now = Date.parse('2026-11-30T03:00:00Z')
  let current = null
  const chaos = { clock: false, disable: false, update: false }

  const scheduler = Object.create(CampaignScheduler.prototype)
  scheduler.emailTransientFailureStreaks = new Map()
  scheduler.failedRunErrorPolicies = new Map()
  scheduler.attemptedRunErrorPolicies = new Set()
  scheduler.failedCampaignRuns = new Map()
  scheduler.campaignContentPreparationRuns = new Set()
  scheduler.mainWindow = { webContents: { send: () => {} } }
  scheduler.emailRuntime = {
    checkRecipientExists: async () => {
      current.recipientChecked = true
      return current.outcome === 'recipient_not_found' ? { status: 'not_found', reason: 'x' } : { status: chance(0.5) ? 'valid' : 'unknown' }
    },
    sendEmail: async () => {
      current.sent = true
      const o = current.outcome
      if (o === 'sent' || o === 'suppression_read_fails') return { ok: true, messageId: '<m>' }
      if (o === 'raw_error') throw new Error('socket hang up')
      if (o === 'weird_kind') throw new EmailSendError('?', { kind: 'nonsense' })
      const [kind, configReason] = o.split(':')
      throw new EmailSendError(`fail ${o}`, { kind, ...(configReason ? { configReason } : {}) })
    }
  }
  scheduler.supabase = {
    getRuntimeClock: async () => {
      if (chaos.clock) throw new Error('Failed to load DB runtime clock: TypeError: fetch failed')
      return { dbNow: new Date(now).toISOString(), vietnamDateKey: '2026-11-30', nextVietnamMidnight: '2026-11-30T17:00:00.000Z' }
    },
    disableAccountActions: async (...a) => { if (chaos.disable) throw new Error('fetch failed'); calls.disable.push(a) },
    checkEmailSuppressions: async emails => {
      current.suppressionEmails = emails
      if (current.outcome === 'suppression_read_fails') throw new Error('email_suppressions_failed: fetch failed')
      if (current.outcome === 'suppressed') return new Map(emails.map(e => [e, { email: e, reason: 'not_found', firstSeenAt: '2026-11-01T00:00:00Z', sourceCampaignName: 'C' }]))
      return new Map()
    }
  }
  scheduler.updateCampaignAndBroadcast = async (id, updates) => { if (chaos.update) throw new Error('fetch failed'); calls.updates.push({ id, ...updates }) }
  scheduler.getTemplateBusinessNow = async () => { if (current.outcome === 'prepare_throws') throw new Error('fetch failed'); return new Date(now) }
  scheduler.renderZaloTemplate = text => text
  scheduler.rewriteEmailPlainTextBodyForRun = async (_a, _c, _o, body) => body
  const origWarn = console.warn
  console.warn = () => {}

  const model = new Map(campaigns.map(c => [c.id, 0]))
  const violations = []
  const tally = {}
  for (let i = 0; i < N; i++) {
    now += Math.floor(rand() * 120_000)
    const campaign = pick(campaigns)
    const outcome = pickOutcome()
    chaos.clock = chance(0.05); chaos.disable = chance(0.05); chaos.update = chance(0.05)
    current = { outcome }
    const to = outcome === 'empty_to' ? pick(['', '   ', null]) : pick(['khach@example.com', ' khach@example.com ', 'Khách <khach@example.com>'])
    const disableBefore = calls.disable.length
    const updatesBefore = calls.updates.length
    let res
    try {
      res = await scheduler.emailSendMessage(account, campaign, { to, subject: 'S', body: 'B', inputData: { id: i } })
    } catch (err) {
      violations.push(`#${i} ${outcome}: ném lỗi ${err.message}`)
      continue
    }
    const d = res.detail || {}
    const summary = { hasSuccess: false, hasFailure: false, hasHardFailure: false, hasError: false, failureReasons: [], errorReasons: [], failureRootReasons: [], errorRootReasons: [] }
    scheduler.applyHelperMilestoneControls(summary, d)
    const kind = outcome.split(':')[0]
    const senderSide = SENDER_SIDE.has(kind) || outcome === 'prepare_throws'
    const streakBefore = model.get(campaign.id)
    const bad = msg => violations.push(`#${i} c${campaign.id} ${outcome} chaos=${JSON.stringify(chaos)}: ${msg}`)
    tally[outcome] = (tally[outcome] || 0) + 1

    if (senderSide) {
      if (d.createDetail !== false || d.status) bad('lỗi phía người gửi mà vẫn ghi dòng lịch sử')
      if (d.countsTowardLimit !== false || d.countsTowardBadTarget !== false) bad('lỗi phía người gửi mà vẫn tính lượt / chuỗi lỗi')
      if (!summary.resetInputToPending || !summary.stopAfterTarget) bad('người nhận không về hàng đợi / lượt không dừng')
      if (!summary.pendingNote || /undefined|NaN|\[object/.test(summary.pendingNote)) bad(`ghi chú hỏng: ${summary.pendingNote}`)
      if (/EmailSendError|fetch failed|fail /.test(d.log || '')) bad(`câu tiến trình lộ lỗi kỹ thuật: ${d.log}`)
      const isTransient = kind === 'transient' || outcome === 'prepare_throws'
      const streak = isTransient ? streakBefore + 1 : 0
      const wantPause = kind === 'sender_config' || (isTransient && streak >= 4)
      if (wantPause) {
        if (calls.disable.length !== disableBefore) bad('tạm dừng mà vẫn khoá')
        if (!chaos.update) {
          if (calls.updates.length !== updatesBefore + 1 || calls.updates.at(-1).status !== 'tạm dừng') bad('không tạm dừng chiến dịch')
          model.set(campaign.id, 0)
        } else model.set(campaign.id, isTransient ? streak : 0)
      } else {
        model.set(campaign.id, isTransient ? streak : 0)
        if (calls.updates.length !== updatesBefore) bad('khoá mà lại đổi trạng thái chiến dịch')
        if (!chaos.disable) {
          const call = calls.disable.at(-1)
          if (calls.disable.length !== disableBefore + 1) bad('không khoá thao tác')
          else {
            const minutes = kind === 'daily_limit' ? 180 : 5
            if (call[2] !== minutes) bad(`khoá ${call[2]} phút, muốn ${minutes}`)
            const expected = (chaos.clock ? Date.now() : now) + minutes * 60_000
            if (Math.abs(Date.parse(call[3].dateEnable) - expected) > (chaos.clock ? 5000 : 0)) bad(`giờ mở sai ${call[3].dateEnable}`)
            if (!/lúc \d{2}:\d{2} \d{2}\/\d{2}/.test(call[3].reason)) bad(`ghi chú khoá thiếu giờ: ${call[3].reason}`)
          }
        }
      }
      if (scheduler.emailTransientFailureStreaks.get(campaign.id) !== (model.get(campaign.id) || undefined)) {
        bad(`chuỗi lỗi kết nối ${scheduler.emailTransientFailureStreaks.get(campaign.id)} ≠ mô hình ${model.get(campaign.id)}`)
        model.set(campaign.id, scheduler.emailTransientFailureStreaks.get(campaign.id) || 0)
      }
      continue
    }

    if (calls.disable.length !== disableBefore || calls.updates.length !== updatesBefore) bad('lỗi không phải phía người gửi mà vẫn khoá / tạm dừng')
    if (summary.resetInputToPending) bad('người nhận về hàng đợi dù có thể đã gửi / lỗi người nhận')
    if (outcome !== 'empty_to' && JSON.stringify(current.suppressionEmails) !== '["khach@example.com"]') bad(`hỏi danh sách sai email ${JSON.stringify(current.suppressionEmails)}`)
    if (outcome === 'suppressed') {
      if (current.sent || current.recipientChecked) bad('email trong danh sách mà vẫn kiểm / gửi')
      if (d.status !== 'không tồn tại' || d.countsTowardLimit !== false || d.countsTowardBadTarget !== false) bad('bỏ qua email trong danh sách sai trạng thái / tính lượt')
      if (!d.data || !d.data.emailSuppression) bad('thiếu đánh dấu emailSuppression (trigger sẽ ghi lại)')
      if (!/danh sách từ chối nhận tin/.test(d.log || '')) bad(`câu tiến trình: ${d.log}`)
      continue
    }
    if (outcome === 'sent' || outcome === 'suppression_read_fails') {
      if (!current.sent) bad('đọc danh sách lỗi mà không gửi như cũ')
      if (d.status !== 'thành công' || d.countsTowardLimit !== true) bad('gửi được mà không ghi thành công / không tính lượt')
      model.set(campaign.id, 0)
    } else if (outcome === 'recipient_not_found') {
      if (d.status !== 'không tồn tại' || d.countsTowardLimit !== false) bad('không tồn tại sai')
      // Kiểm người nhận không chạm tới chuỗi lỗi kết nối.
    } else if (outcome === 'empty_to') {
      if (d.status !== 'thất bại' || d.countsTowardLimit !== false) bad('thiếu người nhận sai')
    } else {
      if (d.status !== 'thất bại') bad(`muốn thất bại, nhận ${d.status}`)
      const wantCount = kind !== 'rejected'
      if (d.countsTowardLimit !== wantCount) bad(`tính lượt ${d.countsTowardLimit}, muốn ${wantCount}`)
      if (d.countsTowardBadTarget !== true) bad('không tính chuỗi lỗi')
      model.set(campaign.id, 0)
    }
    if (scheduler.emailTransientFailureStreaks.get(campaign.id) !== (model.get(campaign.id) || undefined)) {
      bad(`chuỗi lỗi kết nối ${scheduler.emailTransientFailureStreaks.get(campaign.id)} ≠ mô hình ${model.get(campaign.id)}`)
      model.set(campaign.id, scheduler.emailTransientFailureStreaks.get(campaign.id) || 0)
    }
  }
  console.warn = origWarn
  console.log(`seed ${SEED}: ${N} lượt, ${campaignCount} chiến dịch, ${JSON.stringify(tally)}`)
  const groups = {}
  for (const v of violations) { const k = v.replace(/^#\d+ c\d+ /, '').replace(/chaos=\{[^}]*\}/, '').slice(0, 140); groups[k] = (groups[k] || 0) + 1 }
  for (const [k, n] of Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${n} × ${k}`)
  if (violations.length) { console.log(violations.slice(0, 5).join('\n')); console.log(`FAILED ${violations.length}`); process.exitCode = 1 }
  else console.log('OK 0 vi phạm')
}

main().catch(err => { console.error(err); process.exit(1) })

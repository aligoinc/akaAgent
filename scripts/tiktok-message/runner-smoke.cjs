// node scripts/tiktok-message/runner-smoke.cjs
// Chạy bộ xử lý từng người và một lượt engine + bộ lập lịch thật, không mở Electron, không gọi mạng.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { buildSync } = require('esbuild')
const { createLoader, loadScheduler, root } = require('../find-data-push/load-scheduler.cjs')
const { BLOCKS } = require('./blocks/index.cjs')
const bundle = buildSync({ stdin: { resolveDir: root, contents: [
  'src/main/engineAdapters/tiktok/tiktokMessageTarget', 'src/main/engineAdapters/tiktok/desktopTiktokRunner',
  'src/main/engineAdapters/tiktok/tiktokSeedingTarget', 'src/main/services/campaignMediaSource',
  'src/main/services/tiktokMessageFormGuard', 'src/main/engineAdapters/facebook/pageTrace',
  'packages/campaign-engine/src/runUnit', 'packages/campaign-engine/src/journal'
].map(mod => 'export * from "./' + mod + '"').join('\n') }, bundle: true, write: false, platform: 'node', format: 'cjs' })
const T = {}
new Function('module', 'require', bundle.outputFiles[0].text)(T, require)
const { TIKTOK_MESSAGE_BLOCKS: B, runTiktokMessageTarget, tiktokUnitConfig, tiktokEngineSupport } = T.exports
const action = 'tiktok_message'
const recipient = { uid: '7040416799246484481', username: 'shopabc', nickname: 'Shop ABC' }
const self = { uid: '7040416799246484482', username: 'sender' }
const video = 'https://www.tiktok.com/@shopabc/video/7350000000000000000'
const gate = { decision: 'allow', required: true, remainingWindow: 9, remainingDaily: 30 }
const duplicate = 'Đã nhắn người này trong chiến dịch.'
const myself = 'Không gửi cho chính tài khoản đang gửi.'
let pass = 0
async function scenario(opts = {}) {
  const controller = new AbortController()
  const calls = [], reports = [], progress = [], inputs = {}
  const book = opts.book || new Set()
  const api = {
    signal: controller.signal, target: { id: 15, uid: opts.target ?? '@ShopAbc' },
    actions: { [action]: { ...gate, ...opts.gate } }, shouldStop: () => false,
    async beginMilestone(step) {
      calls.push('begin')
      if (opts.abortAt === 'begin') controller.abort()
      return opts.begin || 'ok'
    },
    async reportMilestone(step, raw) {
      calls.push('report')
      reports.push({ step, raw })
      if (opts.reportError) throw opts.reportError
      return opts.report || { ok: true }
    },
    progress(line) { progress.push(line) }
  }
  const end = await runTiktokMessageTarget({
    api,
    allowRepeat: opts.allowRepeat,
    async runBlock(name, input) {
      const key = name === B.images && input.phase === 'prepare' ? 'prepareImages' : Object.keys(B).find(k => B[k] === name)
      calls.push(key)
      inputs[key] = input
      if (opts.abortAt === key) controller.abort()
      if (opts.crash === key) throw Error('net::ERR_CONNECTION_RESET')
      if (opts.failedBlock === key) return { ok: false, error: opts.error || 'Bước bị ngắt', hang: opts.hang }
      if (opts.dom) {
        const file = key === 'prepareImages' ? 'images' : key
        try {
          return { ok: true, output: await opts.dom.run(file, input) }
        } catch (error) {
          return { ok: false, error: error.message }
        }
      }
      return { ok: true, output: {
        resolve: { state: 'ok', recipient, self, ...opts.resolve },
        open: { state: opts.open || 'ready' },
        type: { ok: true, typed: opts.typed ?? input.text },
        prepareImages: opts.prepareImages || { status: 'ready', sent: 0 },
        submit: { status: opts.submit || 'sent' },
        images: opts.images || { status: 'sent', sent: input.files?.length }
      }[key] }
    },
    async wasMessaged(uid) {
      calls.push('lookup')
      if (opts.leaseLost) throw { reason: 'lease_invalid' }
      return book.has(uid)
    },
    async markMessaged(uid, username) {
      calls.push('mark')
      inputs.mark = { uid, username }
      if (opts.abortAt === 'mark') controller.abort()
      if (opts.markError) throw opts.markError
      const existed = book.has(uid)
      book.add(uid)
      return opts.receipt || { existed }
    },
    async prepareMessage(name) {
      calls.push('prepare')
      return { content: opts.text ?? 'Chào ' + name, media: opts.media || [] }
    }
  })
  assert.ok(reports.length <= 1)
  if (reports.length) {
    assert.equal(reports[0].step.actionCode, action)
    assert.equal(reports[0].step.actionName, 'Nhắn tin TikTok')
    assert.equal(reports[0].step.quietOk, true)
  }
  pass++
  return { end, calls, progress, inputs, raw: reports[0]?.raw, book, target: api.target }
}

// Kiểm cả đường nối của Desktop: scheduler nạp đúng block, giữ vars theo từng người, lấy biến thể theo lease,
// giải ảnh thật về tệp tạm từ phản hồi giả, dọn tệp, engine ghi nhật ký và chỉ in một lần khi bỏ qua.
async function engineRound({ abortReportAt, abortMedia, limitedAfterText } = {}) {
  const account = { id: 8, flatformType: 'tiktok' }
  const campaign = { id: 9, accountId: 8, actionId: action, extraSettings: { actionLimits: { sleepBetweenActions: 5 },
    tiktokMessage: { version: 1 }, enablePostLike: true }, content: 'Không chọn|{Chào|Xin chào} #{FULL_NAME}',
    images: [{ name: 'anh.png', cloudUrl: 'https://media.invalid/anh.png' }] }
  const lines = [], calls = [], outcomes = [], sleeps = [], paths = [], claims = [], allocations = [], reports = []
  if (abortMedia) campaign.images.push({ name: 'hai.png', cloudUrl: 'https://media.invalid/hai.png' },
    { name: 'ba.png', cloudUrl: 'https://media.invalid/ba.png' })
  const journal = new T.exports.MemoryJournal()
  class BlockExecutor {
    async execute({ blockName }, { vars, input }) {
      calls.push(blockName === B.images ? 'images:' + input.phase : blockName)
      if (blockName === B.resolve) {
        assert.equal(vars.dmUser, undefined)
        vars.dmUser = recipient.uid
        return { success: true, output: { state: 'ok', recipient, self } }
      }
      assert.equal(vars.dmUser, recipient.uid)
      if (blockName === B.open) return { success: true, output: { state: 'ready' } }
      if (blockName === B.type) {
        vars.typed = input.text
        return { success: true, output: { ok: true, typed: input.text } }
      }
      if (blockName === B.submit) return { success: true, output: { status: 'sent' } }
      assert.equal(blockName, B.images)
      if (input.phase === 'prepare') {
        assert.equal('files' in input, false)
        assert.equal(input.text, vars.typed)
        paths.push(...input.prepareFiles)
        assert.ok(fs.existsSync(paths[0]))
        return { success: true, output: { status: 'ready', sent: 0 } }
      }
      assert.equal(input.phase, 'send')
      assert.deepEqual(input.files, paths)
      assert.ok(fs.existsSync(input.files[0]))
      if (limitedAfterText) return { success: false, error: 'tiktok_dm_rate_limited' }
      return { success: true, output: { status: 'sent', sent: input.files.length } }
    }
  }
  const db = {
    rpc(name, args) {
      return { async abortSignal(signal) {
        assert.ok(signal instanceof AbortSignal)
        assert.equal(args.p_lease_token, 'lease')
        if (name === 'aka_agent_tiktok_messaged_v1') {
          assert.deepEqual(args.p_recipient_uids, [recipient.uid])
          return { data: { ok: true, messaged: args.p_target_run_id === 2 ? [recipient.uid] : [] } }
        }
        assert.equal(name, 'aka_agent_tiktok_message_mark_v1')
        assert.deepEqual(args, { p_target_run_id: 1, p_lease_token: 'lease', p_recipient_uid: recipient.uid, p_username: 'shopabc' })
        calls.push('mark')
        return { data: { ok: true, existed: false } }
      } }
    }
  }
  const repo = createLoader({ '../currentUser': { requireCurrentUser: () => ({ staffId: 7 }) },
    '../supabaseClient': { getSupabaseClient: () => db } })(root + '/src/main/data/repositories/tiktokRepository.ts')
  const { CampaignScheduler } = loadScheduler({
    '../engineAdapters/tiktok/tiktokMessageTarget': T.exports, '../engineAdapters/tiktok/desktopTiktokRunner': T.exports,
    '../engineAdapters/tiktok/tiktokSeedingTarget': T.exports, '../engineAdapters/facebook/pageTrace': T.exports,
    './campaignMediaSource': T.exports, './tiktokMessageFormGuard': T.exports, '../v2/runtime/blockExecutor': { BlockExecutor },
    '../data/currentUser': { getCurrentUser: () => ({ tiktokEnabled: true }) },
    '../data/repositories/webScanRepository': { loadWebScanBlocks: async names => {
      assert.deepEqual(names, BLOCKS.map(b => b.name))
      return new Map(BLOCKS.map(b => [b.name, b.code]))
    } },
    '../engineAdapters/desktopEngineData': { takeEngineContentIndex: async (...args) => { allocations.push(args.slice(0, 4)); return 1 } },
    '../data/repositories/tiktokRepository': repo
  })
  const scheduler = Object.assign(Object.create(CampaignScheduler.prototype), {
    engineContentIndexTakers: new Map(), activeV2Aborts: new Map(), getAutomationPage: async () => ({ page: {} }),
    startBackgroundPreview() {}, stopBackgroundPreview() {}
  })
  const host = scheduler.createTiktokEngineHost()
  assert.equal(tiktokEngineSupport(host, new Set(), account, campaign).ok, true)
  assert.equal(tiktokEngineSupport(host, new Set(), { ...account, flatformType: 'facebook' }, campaign).ok, false)
  assert.equal(tiktokEngineSupport(host, new Set([9]), account, campaign).ok, false)
  assert.equal(tiktokEngineSupport({ enabled: () => false }, new Set(), account, campaign).ok, false)
  assert.equal(tiktokEngineSupport(host, new Set(), account, { ...campaign, actionId: 'tiktok_comment_seeding' }).ok, true)
  assert.deepEqual(T.exports.tiktokClaimActions({ ...campaign, actionId: 'tiktok_comment_seeding' }),
    [{ code: 'tiktok_comment' }, { code: 'tiktok_like', required: false }])
  const controller = new AbortController()
  const signal = controller.signal
  const session = await host.openUnit(account, campaign, signal)
  assert.deepEqual(session.issues, [])
  const config = tiktokUnitConfig(session, host.sleepSeconds(account, campaign), campaign)
  assert.equal(config.actionName(action), 'Nhắn tin TikTok')
  assert.equal(config.workflow.finalMilestone, true)
  assert.equal(tiktokUnitConfig(session, 30, { actionId: 'tiktok_comment_seeding' }).workflow.finalMilestone, undefined)
  const data = {
    async claimTarget(ctx) {
      claims.push(ctx.actions)
      const id = claims.length
      return id > 2 ? { status: 'no_target' } : { status: 'claimed', leaseToken: 'lease', targetRunId: id, actions: { [action]: gate },
        target: { id, uid: id === 1 ? video : '@shopabc' } }
    },
    async markSending() { calls.push('begin'); return { ok: true } },
    async report(id, token, rows, final) {
      reports.push({ id, final })
      assert.equal(journal.size, 1)
      assert.equal(rows.length, 1)
      outcomes.push(...rows)
      if (id === abortReportAt) {
        // Đóng app khi chưa biết DB đã nhận báo cáo chưa.
        controller.abort()
        throw new Error('fetch failed')
      }
      if (limitedAfterText) {
        return { ok: true, next: 'end_unit', outcomes: [{ ...rows[0], errorCode: rows[0].signal?.errorCode, publicCode: 'TT21',
          log: 'Đã gửi chữ, chưa gửi được ảnh', deliveryState: 'partial', detailId: 1 }],
          target: { done: true, status: 'hoàn thành', morePending: true }, campaign: {}, pace: { mode: 'none' } }
      }
      return { ok: true, next: 'next_target', outcomes: rows.map(row => ({ ...row, errorCode: row.signal?.errorCode, detailId: null })),
        target: { done: true, status: 'hoàn thành', morePending: id === 1 }, campaign: {}, pace: { mode: 'full' } }
    },
    async release() { return { ok: true } }
  }
  const clock = { now: Date.now, sleep(ms, signal) {
    if (ms === 60000) return new Promise(resolve => signal.addEventListener('abort', () => resolve(false), { once: true }))
    sleeps.push(ms)
    return Promise.resolve(true)
  } }
  const oldFetch = global.fetch
  let fetchCount = 0, downloadSignal
  if (abortMedia) scheduler.cleanupCampaignMediaTempFiles = files => {
    paths.push(...files)
    T.exports.cleanupCampaignMediaTempFiles(files)
  }
  global.fetch = async (url, request) => {
    assert.equal(url, campaign.images[fetchCount++].cloudUrl)
    if (abortMedia && fetchCount === 2) {
      downloadSignal = request.signal
      controller.abort()
      downloadSignal.throwIfAborted()
    }
    return new Response('png')
  }
  try {
    const result = await T.exports.runUnit({ data, journal, clock, events: { progress: line => lines.push(line.text), trace() {} } },
      { ...config, accountId: 8, campaignId: 9, campaignName: 'Thử', accountName: 'TikTok', actionId: action, runtimeTarget: 'desktop',
        staffId: 7, heartbeatMs: 60000 }, signal)
    const reason = abortReportAt || abortMedia ? 'cancelled' : limitedAfterText ? 'end_unit' : 'no_target'
    assert.equal(result.reason, reason, JSON.stringify({ result, lines, outcomes, calls }))
    assert.ok(result.released)
  } finally {
    global.fetch = oldFetch
    await session.close()
  }
  assert.deepEqual(claims[0], [{ code: action }])
  assert.deepEqual(allocations, [[1, 'lease', action, 2]])
  assert.equal(paths.length, 1)
  assert.equal(fs.existsSync(paths[0]), false)
  assert.equal(scheduler.engineContentIndexTakers.size, 0)
  if (abortMedia) {
    assert.ok(downloadSignal.aborted)
    assert.equal(fetchCount, 2)
    assert.deepEqual(calls, [B.resolve, B.open])
    const reported = outcomes.length ? outcomes : (await journal.pending()).flatMap(entry => entry.outcomes)
    assert.deepEqual(reported.map(row => [row.phase, row.signal?.errorCode]), [['before_send', 'err_engine_cancelled']])
    pass++
    return
  }
  const first = [B.resolve, B.open, B.type, 'begin', 'mark', B.submit, 'images:prepare', 'images:send']
  const stopAfterFirst = abortReportAt === 1 || limitedAfterText
  assert.deepEqual(calls, stopAfterFirst ? first : [...first, B.resolve])
  assert.deepEqual(reports, (stopAfterFirst ? [1] : [1, 2]).map(id => ({ id, final: true })))
  assert.equal(journal.size, abortReportAt ? 1 : 0)
  assert.deepEqual(sleeps, stopAfterFirst ? [] : [30000])
  assert.match(outcomes[0].data.tiktok.sentText, /^(Chào|Xin chào) Shop ABC$/)
  assert.equal(outcomes[0].data.tiktok.delivery, limitedAfterText ? 'partial' : 'sent')
  if (!stopAfterFirst) assert.equal(outcomes[1].signal.errorCode, 'err_tiktok_message_duplicate')
  if (abortReportAt) {
    const [entry] = await journal.pending()
    assert.equal(entry.final, true)
    assert.equal(entry.targetRunId, abortReportAt)
    assert.deepEqual(entry.outcomes, [outcomes[abortReportAt - 1]])
  } else if (limitedAfterText) {
    assert.equal(claims.length, 1)
    assert.equal(outcomes[0].signal?.errorCode, 'err_tiktok_message_partial_rate_limited')
    assert.equal(lines.filter(l => l.includes('(TT21)')).length, 1, lines.join('\n'))
  } else {
    assert.equal(lines.filter(l => l.includes('Bỏ qua') && l.includes(duplicate)).length, 1, lines.join('\n'))
  }
  assert.ok(!lines.some(line => /err_|\d{8,}/.test(line) || (line.includes('⚠️') && !line.includes('(TT21)'))), lines.join('\n'))
  pass++
}

// Ghép runner với đúng mã của cả năm block, chỉ giả trang và đồng hồ.
async function checkDeliveryBlocks() {
  const { mock } = require('./blocks-smoke.cjs')
  const run = async (state, opts = {}) => {
    const dom = Object.assign(mock(), state)
    dom.rows.push({ id: '100', text: 'Tin trước đó' })
    const result = await scenario({ target: '@shop', dom, ...opts })
    return { ...result, steps: dom.calls.filter(op => ['Enter', 'chooseFiles', 'click'].includes(op)) }
  }
  const notice = { lateNotice: 'TiktokDmRateLimitedNotice' }
  const delivered = await run(notice)
  assert.equal(delivered.raw.data.tiktok.delivery, 'sent')
  assert.deepEqual(delivered.steps, ['Enter'])
  const ambiguous = await run({ ...notice, outcome: 'timeout' })
  assert.equal(ambiguous.raw.signal.errorCode, 'err_tiktok_message_unknown')
  assert.equal(ambiguous.raw.data.tiktok.delivery, 'unknown')
  assert.deepEqual(ambiguous.steps, ['Enter'])
  const duplicateRun = await run({}, { book: ambiguous.book })
  assert.equal(duplicateRun.end.skippedNote, duplicate)
  assert.deepEqual(duplicateRun.steps, [])

  const media = ['a.png']
  const failed = await run({ disabled: true }, { media, text: '' })
  assert.equal(failed.raw.phase, 'before_send')
  assert.equal(failed.book.size, 0)
  assert.deepEqual(failed.steps, ['chooseFiles'])
  const only = await run({}, { media, text: '' })
  assert.equal(only.raw.data.tiktok.delivery, 'sent')
  assert.deepEqual(only.steps, ['chooseFiles', 'click'])
  const mixed = await run({}, { media: ['a.png', 'b.png'] })
  assert.equal(mixed.raw.data.tiktok.delivery, 'sent')
  assert.equal(mixed.raw.data.tiktok.images, 2)
  assert.deepEqual(mixed.steps, ['Enter', 'chooseFiles', 'click'])
  for (const [outcome, code] of [['blocked', 'blocked'], ['rate_limited', 'rate_limited'], ['timeout', 'unknown']]) {
    const refused = await run({ outcome }, { media })
    assert.equal(refused.raw.signal.errorCode, 'err_tiktok_message_' + code)
    assert.deepEqual(refused.steps, ['Enter'])
    assert.ok(!refused.calls.includes('prepareImages'))
  }
  for (const state of [{ failChooser: true }, { disabled: true }, { fileCount: 2 }]) {
    const unprepared = await run(state, { media })
    assert.equal(unprepared.raw.signal.errorCode, 'err_tiktok_message_partial')
    assert.equal(unprepared.raw.data.tiktok.delivery, 'partial')
    assert.deepEqual(unprepared.steps, ['Enter', 'chooseFiles'])
    assert.deepEqual((await run({}, { book: unprepared.book, media })).steps, [])
  }
  const lost = await run({ imageOutcome: 'timeout', ...notice }, { media })
  assert.equal(lost.raw.signal.errorCode, 'err_tiktok_message_unknown')
  assert.equal(lost.raw.data.tiktok.delivery, 'unknown')
  assert.deepEqual(lost.steps, ['Enter', 'chooseFiles', 'click'])
  assert.deepEqual((await run({}, { book: lost.book, media })).steps, [])
  const partial = await run({ imageOutcome: 'rate_limited' }, { media })
  assert.equal(partial.raw.signal.errorCode, 'err_tiktok_message_partial_rate_limited')
  assert.equal(partial.raw.data.tiktok.delivery, 'partial')
  assert.deepEqual(partial.steps, ['Enter', 'chooseFiles', 'click'])
  const skipped = await run({}, { book: partial.book, media })
  assert.equal(skipped.end.skippedNote, duplicate)
  assert.deepEqual(skipped.steps, [])
}

async function main() {
  const account = await scenario()
  assert.deepEqual(account.calls, ['resolve', 'lookup', 'open', 'prepare', 'type', 'begin', 'mark', 'submit', 'report'])
  assert.deepEqual(account.inputs.resolve, { kind: 'account', username: 'shopabc' })
  assert.deepEqual(account.inputs.open, { uid: recipient.uid })
  assert.deepEqual(account.inputs.mark, { uid: recipient.uid, username: 'shopabc' })
  assert.deepEqual(account.inputs.type, { text: 'Chào Shop ABC' })
  assert.deepEqual(account.inputs.submit, account.inputs.type)
  assert.deepEqual(account.raw.data.tiktok, { recipientUid: recipient.uid, username: 'shopabc', nickname: 'Shop ABC',
    source: 'account', sentText: 'Chào Shop ABC', images: 0, delivery: 'sent' })
  assert.equal(account.raw.customerLog, 'Đã nhắn tin cho @shopabc (Shop ABC)')
  assert.deepEqual(account.progress, ['💬 Đã nhắn tin cho @shopabc: "Chào Shop ABC"'])
  const first = await scenario({ target: video.replace('/video/', '/photo/'), media: ['one.png'] })
  assert.deepEqual(first.inputs.resolve, { kind: 'video', videoUrl: video })
  assert.deepEqual(first.raw.data.tiktok, { ...account.raw.data.tiktok, source: 'video', videoUrl: video, images: 1 })
  assert.deepEqual(first.calls.slice(-7), ['type', 'begin', 'mark', 'submit', 'prepareImages', 'images', 'report'])
  assert.deepEqual(first.inputs.prepareImages, { phase: 'prepare', prepareFiles: ['one.png'], text: 'Chào Shop ABC' })
  assert.deepEqual(first.inputs.images, { phase: 'send', files: ['one.png'] })
  const second = await scenario({ target: video.slice(0, -1) + '1', book: first.book })
  assert.deepEqual(second.calls, ['resolve', 'lookup', 'report'])
  assert.equal(second.end.skippedNote, duplicate)
  const old = video.replace('@shopabc', '@old')
  const renamed = await scenario({ target: old, open: 'not_allowed' })
  assert.equal(T.exports.tiktokMessageLabel(renamed.target), '@shopabc')
  assert.equal(renamed.target.uid, old)
  assert.equal(renamed.raw.data.tiktok.videoUrl, old)
  assert.equal(T.exports.tiktokMessageLabel({ uid: old }), '@old')
  for (const own of [{ uid: recipient.uid }, { username: '@ShopAbc' }]) {
    const result = await scenario({ resolve: { self: own } })
    assert.equal(result.end.skippedNote, myself)
    assert.deepEqual(result.calls, ['resolve', 'report'])
    assert.equal(result.raw.signal.errorCode, 'err_tiktok_message_self')
  }
  const already = await scenario({ book: new Set([recipient.uid]) })
  assert.equal(already.end.skippedNote, duplicate)
  const race = await scenario({ receipt: { existed: true } })
  assert.equal(race.end.skippedNote, duplicate)
  assert.ok(!race.calls.includes('submit'))
  const preparationErrors = [{ prepareImages: { status: 'failed', sent: 0 } }, { prepareImages: { status: 'ready' } },
    { prepareImages: { status: 'ready', sent: 1 } }, { failedBlock: 'prepareImages' }]
  // Tin chỉ ảnh chưa có tác động gửi nào nếu không thể chuẩn bị.
  for (const opts of preparationErrors) {
    const failed = await scenario({ text: '', media: ['one.png'], ...opts })
    assert.deepEqual(failed.calls.slice(-2), ['prepareImages', 'report'])
    assert.equal(failed.raw.phase, 'before_send')
    assert.equal(failed.raw.signal.errorCode, 'err_tiktok_message_box_not_found')
    assert.equal(failed.raw.data.tiktok.sentText, '')
    assert.equal(failed.book.size, 0)
    assert.ok(!failed.calls.some(key => ['begin', 'mark', 'submit', 'images'].includes(key)))
  }
  const cancelled = await scenario({ text: '', media: ['one.png'], abortAt: 'prepareImages' })
  assert.equal(cancelled.end.reason, 'cancelled')
  assert.equal(cancelled.calls.at(-1), 'prepareImages')
  assert.equal(cancelled.book.size, 0)
  // Đã có biên nhận chữ, mọi lỗi trước cú bấm gửi ảnh đều là TT21. Không gửi lại người này.
  for (const opts of [...preparationErrors, { failedBlock: 'prepareImages', error: 'tiktok_dm_logged_out' },
    { failedBlock: 'prepareImages', hang: true }, { crash: 'prepareImages' }, { abortAt: 'prepareImages' }]) {
    const failed = await scenario({ media: ['one.png'], ...opts })
    assert.deepEqual(failed.calls.slice(-6), ['type', 'begin', 'mark', 'submit', 'prepareImages', 'report'])
    assert.equal(failed.raw.phase, 'after_send')
    assert.equal(failed.raw.signal.errorCode, 'err_tiktok_message_partial')
    assert.deepEqual(failed.raw.evidence, { partialDelivery: true, mediaKind: 'image', partialStage: 'media_after_content' })
    assert.deepEqual(failed.raw.data.tiktok, { ...account.raw.data.tiktok, delivery: 'partial' })
    assert.ok(failed.book.has(recipient.uid))
    assert.equal((await scenario({ book: failed.book, media: ['one.png'] })).end.skippedNote, duplicate)
  }
  const racedImages = await scenario({ media: ['one.png'], receipt: { existed: true } })
  assert.equal(racedImages.end.skippedNote, duplicate)
  assert.deepEqual(racedImages.calls.slice(-4), ['type', 'begin', 'mark', 'report'])
  for (const [opts, code] of [
    [{ resolve: { state: 'challenge' } }, 'challenge'], [{ open: 'challenge' }, 'challenge'],
    [{ failedBlock: 'type', error: 'tiktok_dm_challenge' }, 'challenge'], [{ open: 'logged_out' }, 'logged_out'],
    [{ text: '', media: ['one.png'], failedBlock: 'prepareImages', error: 'tiktok_dm_challenge' }, 'challenge'],
    [{ text: '', media: ['one.png'], failedBlock: 'prepareImages', error: 'tiktok_dm_logged_out' }, 'logged_out'],
    [{ resolve: { state: 'private' } }, 'target_not_found'], [{ resolve: { state: 'not_found' } }, 'target_not_found'],
    [{ open: 'error_page' }, 'page_error'], [{ open: 'not_allowed' }, 'message_not_allowed'],
    [{ open: 'suspended' }, 'message_recipient_suspended'], [{ submit: 'blocked' }, 'message_blocked'],
    [{ submit: 'unknown' }, 'message_unknown'], [{ open: 'no_textbox' }, 'message_box_not_found'],
    [{ typed: 'Nội dung cũ' }, 'message_box_not_found'], [{ submit: 'rate_limited' }, 'message_rate_limited'],
    [{ text: '', media: ['a.jpg'], failedBlock: 'images', error: 'tiktok_dm_rate_limited' }, 'message_rate_limited']
  ]) {
    const result = await scenario(opts)
    assert.equal(result.raw.signal.errorCode, 'err_tiktok_' + code)
    if (code === 'message_rate_limited' || code === 'message_blocked') assert.equal(result.raw.phase, 'after_send')
    if (result.raw.phase === 'before_send') assert.ok(!result.calls.includes('begin'))
  }
  for (const opts of [{ abortAt: 'begin' }, { abortAt: 'mark' }, { crash: 'submit' }, { failedBlock: 'submit' },
    { submit: 'unknown' }, { text: '', media: ['a.png'], images: { status: 'unknown', sent: 0 } },
    { text: '', media: ['a.png'], images: { status: 'failed', sent: 0 } },
    { text: '', media: ['a.png'], failedBlock: 'images', error: 'tiktok_dm_rate_limited', hang: true },
    { media: ['a.png'], crash: 'images' },
    { media: ['a.png', 'b.png'], images: { status: 'unknown', sent: 1 } },
    { media: ['a.png'], failedBlock: 'images', error: 'tiktok_dm_rate_limited', hang: true },
    { media: ['a.png'], submit: 'unknown' }]) {
    const run = await scenario(opts)
    assert.equal(run.raw.signal.errorCode, 'err_tiktok_message_unknown')
    assert.equal(run.raw.phase, 'in_flight')
    assert.equal(run.raw.evidence.deliveryState, 'unknown')
    assert.equal(run.raw.data.tiktok.delivery, 'unknown')
    assert.equal(run.raw.data.tiktok.images, opts.images?.sent || 0)
    if (opts.abortAt) assert.ok(!run.calls.includes('submit'))
    if (opts.submit === 'unknown') assert.ok(!run.calls.some(key => key === 'prepareImages' || key === 'images'))
    assert.equal((await scenario({ book: run.book })).end.skippedNote, duplicate)
  }
  for (const opts of [{ abortAt: 'submit' }, { images: { status: 'failed', sent: 0 } },
    { failedBlock: 'images', error: 'tiktok_dm_blocked' }]) {
    const partial = await scenario({ ...opts, media: ['a.png', 'b.png'] })
    assert.equal(partial.raw.signal.errorCode, 'err_tiktok_message_partial')
    assert.deepEqual(partial.raw.evidence, { partialDelivery: true, mediaKind: 'image', partialStage: 'media_after_content' })
    assert.equal(partial.raw.data.tiktok.delivery, 'partial')
    assert.equal(partial.raw.data.tiktok.images, opts.images?.sent || 0)
  }
  const limited = await scenario({ media: ['one.png'], failedBlock: 'images', error: 'tiktok_dm_rate_limited' })
  assert.equal(limited.raw.signal.errorCode, 'err_tiktok_message_partial_rate_limited')
  assert.equal(limited.raw.phase, 'after_send')
  assert.deepEqual(limited.raw.evidence, { partialDelivery: true, mediaKind: 'image', partialStage: 'media_after_content' })
  assert.deepEqual(limited.raw.data.tiktok, { ...account.raw.data.tiktok, delivery: 'partial' })
  const repeat = await scenario({ media: ['one.png'], book: limited.book })
  assert.deepEqual(repeat.calls, ['resolve', 'lookup', 'report'])
  assert.equal(repeat.end.skippedNote, duplicate)
  const only = await scenario({ text: '', media: ['a.png'] })
  assert.deepEqual(only.calls.slice(-5), ['prepareImages', 'begin', 'mark', 'images', 'report'])
  assert.deepEqual(only.inputs.prepareImages, { phase: 'prepare', prepareFiles: ['a.png'], text: '' })
  assert.deepEqual(only.inputs.images, { phase: 'send', files: ['a.png'] })
  assert.equal(only.raw.data.tiktok.delivery, 'sent')
  for (const opts of [{ gate: { decision: 'wait' } }, { gate: { remainingWindow: 0 } }, { leaseLost: true }, { abortAt: 'type' },
    { begin: { stop: true, reason: 'ownership_lost' } }, { begin: { refused: 'cancelled' } }, { markError: Error('timeout') },
    { receipt: {} }, { media: Array(10).fill('a.png') }, { text: '' }]) {
    const run = await scenario(opts)
    assert.ok(!run.calls.some(key => key === 'submit' || key === 'images'))
  }
  assert.equal((await scenario({ crash: 'open' })).raw.signal.errorCode, 'err_network_offline')
  const long = await scenario({ text: 'a'.repeat(79) + '😀'.repeat(1000) })
  assert.equal(long.raw.data.tiktok.sentText, long.inputs.type.text)
  assert.ok(long.progress[0].endsWith('😀…"'))
  await assert.rejects(scenario({ reportError: Error('report failed') }), /report failed/)
  // Ô "Không nhắn lại người đã nhắn trong chiến dịch" tắt: người đã có trong sổ vẫn được nhắn lại; bật (mặc định) thì bỏ qua.
  {
    const book = new Set([recipient.uid])
    const blocked = await scenario({ book })
    assert.equal(blocked.end.skippedNote, duplicate)
    assert.ok(!blocked.calls.includes('submit'))
    const again = await scenario({ book, allowRepeat: true })
    assert.equal(again.raw.ok, true, JSON.stringify(again.raw))
    assert.ok(again.calls.includes('submit') && !again.calls.includes('lookup'))
    // Sổ báo đã có ngay lúc ghi (lượt khác vừa ghi): tắt ô thì vẫn gửi, bật ô thì bỏ qua.
    const raced = await scenario({ receipt: { existed: true }, allowRepeat: true })
    assert.equal(raced.raw.ok, true)
    assert.equal((await scenario({ receipt: { existed: true } })).end.skippedNote, duplicate)
    // Sổ trả kết quả lạ: luôn coi là không rõ, không gửi.
    const odd = await scenario({ receipt: {}, allowRepeat: true })
    assert.ok(!odd.calls.includes('submit'))
    pass += 5
  }
  await engineRound()
  await engineRound({ abortReportAt: 1 })
  await engineRound({ abortReportAt: 2 })
  await engineRound({ abortMedia: true })
  await engineRound({ limitedAfterText: true })
  await checkDeliveryBlocks()
  console.log('PASS TikTok - Nhắn tin, ' + pass + ' ca')
}
main().catch(error => { console.error(error); process.exitCode = 1 })

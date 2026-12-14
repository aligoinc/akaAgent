#!/usr/bin/env node
/*
 * Bot sự kiện TikTok: bài kiểm vòng chạy Desktop (src/main/services/tiktokEventBot/tiktokEventBotRuntime.ts) với RPC giả + TikTok giả,
 * và hàm đọc phản hồi Studio (tiktokCommentSession.ts parseStudioComments / findUniqueId). Không chạm DB, mạng, Electron.
 * Cách chạy: node scripts/tiktok-event-bot/runtime-smoke.cjs
 */
'use strict'
const path = require('path')
const assert = require('assert/strict')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '../..')
const build = (entry, external = []) => {
  const o = esbuild.buildSync({ entryPoints: [path.join(root, entry)], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, id => id === 'electron' ? {} : require(id))
  return m.exports
}
const { TiktokEventBotRuntime } = build('src/main/services/tiktokEventBot/tiktokEventBotRuntime.ts')
const { parseStudioComments, findUniqueId } = build('src/main/services/tiktokEventBot/tiktokCommentSession.ts', ['electron'])
const { renderEventBotMessage } = build('packages/campaign-engine/src/eventBot/index.ts')
const shared = build('src/shared/tiktokEventBot.ts')
const { DesktopRuntimeSnapshot } = build('src/main/services/desktopRuntimeSnapshot.ts')

let passed = 0
const cases = []
const test = (name, fn) => cases.push([name, fn])

const keywordRule = (id, keywords, extra = {}) => ({ id, revision: 1, position: id, matchWholeWord: true, matchIgnoreAccents: true,
  conditions: [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords }], ...extra })

function harness(opts = {}) {
  const calls = { sync: 0, comments: [], claim: [], report: [], scan: [], reply: [], destroy: [] }
  const env = {
    now: 1_000_000,
    enabled: opts.enabled ?? true,
    active: true,
    canWork: true,
    held: new Set(opts.held ?? [11]),
    accounts: opts.accounts ?? [{ accountId: 11, revision: 1, since: new Date(Date.now() - 3600e3).toISOString(), pausedUntil: null,
      pauseCode: null, selfUsername: 'kjuenn', defaultReply: { enabled: true, revision: 1 }, rules: [keywordRule(1, ['giá', 'bao nhiêu']), keywordRule(2, ['ship'])] }],
    studio: opts.studio ?? (() => ({ state: 'ok', self: { uid: '999', username: 'kjuenn' }, comments: [] })),
    replyImpl: opts.replyImpl ?? (async () => ({ status: 'sent', replyId: 'r1', commentStatus: 1 })),
    queue: [],
    missing: false,
    reportFails: 0
  }
  const runtime = new TiktokEventBotRuntime({
    active: () => env.active,
    canStartWork: () => env.canWork,
    mono: () => env.now,
    random: () => 0,
    sync: async () => {
      calls.sync += 1
      if (env.missing) throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' })
      const until = env.paused ? new Date(Date.now() + 3600e3).toISOString() : null
      return { ok: true, enabled: env.enabled, pollSeconds: 30, scanSeconds: 180,
        accounts: env.enabled ? env.accounts.map(a => ({ ...a, pausedUntil: until ?? a.pausedUntil })) : [] }
    },
    comments: async (accountId, self, list) => {
      calls.comments.push({ accountId, self, list })
      for (const c of list) env.queue.push({ jobId: env.queue.length + 100, claimToken: 't' + c.commentId, accountId, videoId: c.videoId,
        commentId: c.commentId, commentText: c.text, recipientUid: c.uid, recipientUsername: c.username, recipientName: c.name,
        selfUsername: 'kjuenn', message: c.ruleId === 1 ? 'Giá ở bio nha #{FULL_NAME}' : 'Cảm ơn {bạn|cậu} nhé' })
      return { ok: true, created: list.length, skipped: 0 }
    },
    claim: async (runnerId, ids, limit) => {
      calls.claim.push({ ids, limit })
      const jobs = env.queue.filter(j => ids.includes(j.accountId)).slice(0, limit)
      env.queue = env.queue.filter(j => !jobs.includes(j))
      return { ok: true, enabled: true, pollSeconds: 30, jobs, paused: env.paused ? [{ accountId: 11, until: new Date(Date.now() + 3600e3).toISOString(), code: 'hidden' }] : [] }
    },
    report: async (jobId, token, result) => {
      if (env.reportFails > 0) { env.reportFails -= 1; throw new TypeError('fetch failed') }
      calls.report.push({ jobId, token, result })
      return { ok: true, status: result.status }
    },
    isHeld: async id => env.held.has(id),
    createSession: accountId => ({
      scan: async (since) => { calls.scan.push({ accountId, since }); return env.studio(since) },
      reply: async (input, signal) => { calls.reply.push(input); return env.replyImpl(input, signal) },
      destroy: () => { calls.destroy.push(accountId) }
    }),
    render: (template, job) => renderEventBotMessage(template, { name: job.recipientName }, undefined, () => 0),
    isRpcMissing: e => e && e.code === 'PGRST202',
    runnerId: 'desktop:test',
    warn: () => {}
  })
  runtime.start = function () { this.running = true }.bind(runtime)
  runtime.start()
  const step = async (n = 1, advanceMs = 0) => { for (let i = 0; i < n; i++) { env.now += advanceMs; await runtime.tick() } }
  return { env, calls, runtime, step }
}

const t = Math.floor(Date.now() / 1000)
const studio = list => () => ({ state: 'ok', self: { uid: '999', username: 'kjuenn' }, comments: list })
const cm = (id, text, extra = {}) => ({ commentId: String(7700000000000000000n + BigInt(id)), videoId: '7591559685476568327', uid: String(1000 + id),
  username: 'u' + id, name: 'Khách ' + id, text, createTime: t - 30, ...extra })

test('công tắc tắt: chỉ sync, không mở cửa sổ', async () => {
  const h = harness({ enabled: false })
  await h.step(5, 10_000)
  assert.equal(h.calls.sync, 1)
  assert.equal(h.calls.scan.length + h.calls.claim.length, 0)
})

test('DB chưa có hàm: im lặng, đọc lại sau 30 phút', async () => {
  const h = harness()
  h.env.missing = true
  await h.step(1)
  await h.step(10, 60_000)
  assert.equal(h.calls.sync, 1)
  await h.step(1, 30 * 60_000)
  assert.equal(h.calls.sync, 2)
})

test('đọc Studio, so từ khoá trên máy, gửi comment mới lên DB', async () => {
  const h = harness({ studio: studio([cm(1, 'Cho hỏi GIA bao nhieu vay'), cm(2, 'có ship ko'), cm(3, 'video hay quá'), cm(4, 'cũ', { createTime: t - 7200 })]) })
  await h.step(1) // sync
  await h.step(1, 20_000) // scan
  assert.equal(h.calls.scan.length, 1)
  const list = h.calls.comments[0].list
  assert.deepEqual(list.map(c => [c.commentId.slice(-1), c.ruleId]), [['1', 1], ['2', 2], ['3', null]], 'bỏ dấu + thứ tự quy tắc; comment trước mốc bị bỏ')
  assert.deepEqual(h.calls.comments[0].self, { uid: '999', username: 'kjuenn' })
})

test('trả lời từng câu, nghỉ 30 giây giữa hai câu cùng tài khoản, link video đúng', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?'), cm(2, 'ship?')]) })
  await h.step(1)
  await h.step(1, 20_000)
  await h.step(1, 15_000) // claim sớm sau khi có việc
  assert.equal(h.calls.reply.length, 1)
  assert.equal(h.calls.reply[0].videoUrl, 'https://www.tiktok.com/@kjuenn/video/7591559685476568327')
  assert.equal(h.calls.reply[0].text, 'Giá ở bio nha Khách 1')
  assert.equal(h.calls.report[0].result.status, 'sent')
  await h.step(1, 5_000)
  assert.equal(h.calls.reply.length, 1, 'chưa đủ 30 giây')
  await h.step(3, 10_000)
  assert.equal(h.calls.reply.length, 2)
  assert.equal(h.calls.reply[1].text, 'Cảm ơn bạn nhé', 'spin chọn nhánh đầu')
})

test('báo kết quả lỗi mạng: báo lại, không trả lời lại', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?')]) })
  h.env.reportFails = 2
  await h.step(1); await h.step(1, 20_000); await h.step(1, 15_000)
  assert.equal(h.calls.reply.length, 1)
  assert.equal(h.calls.report.length, 0)
  await h.step(3, 5_000)
  assert.equal(h.calls.report.length, 1)
  assert.equal(h.calls.reply.length, 1)
})

test('tài khoản đăng xuất: đóng cửa sổ, không hỏi việc', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?')]) })
  await h.step(1); await h.step(1, 20_000)
  h.env.held.delete(11)
  await h.step(3, 40_000)
  assert.equal(h.calls.reply.length, 0)
  assert.ok(h.calls.destroy.includes(11))
})

test('Studio báo captcha: đóng cửa sổ, đọc lại lần sau', async () => {
  const h = harness({ studio: () => ({ state: 'challenge', message: 'captcha' }) })
  await h.step(1); await h.step(1, 20_000)
  assert.equal(h.calls.comments.length, 0)
  assert.ok(h.calls.destroy.includes(11))
})

test('DB trả tạm dừng: không hỏi việc cho tài khoản đó tới hạn', async () => {
  const h = harness({ studio: studio([]) })
  h.env.paused = true
  await h.step(1); await h.step(1, 20_000); await h.step(1, 30_000)
  const claims = h.calls.claim.length
  await h.step(5, 30_000)
  assert.equal(h.calls.claim.length, claims, 'tạm dừng 1 giờ')
})

test('trang Bot tắt / phiên đăng xuất: đóng hết cửa sổ', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?')]) })
  await h.step(1); await h.step(1, 20_000)
  h.env.active = false
  await h.step(1, 1000)
  assert.ok(h.calls.destroy.includes(11))
  assert.equal(h.runtime.snapshot().accounts.length, 0)
})

test('bộ giữ sau khi máy ngủ: không đọc, không trả lời', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?')]) })
  h.env.canWork = false
  await h.step(1); await h.step(5, 60_000)
  assert.equal(h.calls.scan.length + h.calls.claim.length, 0)
})

test('chưa biết tên người dùng: link /@_/video/<mã> (TikTok tự chuyển về đúng tài khoản)', async () => {
  const h = harness({ studio: () => ({ state: 'ok', self: { uid: '999', username: null }, comments: [cm(1, 'giá?')] }) })
  h.env.accounts[0].selfUsername = null
  const comments = h.runtime
  await h.step(1); await h.step(1, 20_000)
  h.env.queue.forEach(job => { job.selfUsername = null })
  await h.step(1, 15_000)
  assert.equal(h.calls.reply[0].videoUrl, 'https://www.tiktok.com/@_/video/7591559685476568327')
  void comments
})

test('nội dung rỗng sau khi dựng: báo failed, không mở trang', async () => {
  const h = harness({ studio: studio([cm(1, 'giá?')]) })
  h.env.accounts[0].rules = []
  const original = h.env.queue
  await h.step(1); await h.step(1, 20_000)
  h.env.queue.forEach(job => { job.message = '{|}' })
  await h.step(1, 15_000)
  assert.equal(h.calls.reply.length, 0)
  assert.equal(h.calls.report[0].result.code, 'empty_text')
  void original
})

test('đọc phản hồi commentsV2 (khuôn đo thật 14/12/2026) và tên người dùng', async () => {
  const sample = { hasMore: false, cursor: '', comments: [{ commentId: '7719067655487800072', user: { uid: '6913855099128759297', uniqueId: 'KJuenn', nickname: 'Kju En' },
    text: 'Cảm ơn mọi người đã xem nhé', item: { itemId: '7591559685476568327' }, createTime: 1797235508, replyCount: 0 }, { commentId: 'x' }] }
  const parsed = parseStudioComments(sample)
  assert.deepEqual(parsed.comments, [{ commentId: '7719067655487800072', videoId: '7591559685476568327', createTime: 1797235508,
    uid: '6913855099128759297', username: 'kjuenn', name: 'Kju En', text: 'Cảm ơn mọi người đã xem nhé' }])
  assert.equal(findUniqueId({ a: { b: { UniqueId: 'KjuEnn' } } }), 'kjuenn')
  assert.equal(findUniqueId({ a: 1 }), null)
})

test('hợp đồng: kiểm quy tắc và loại trừ', async () => {
  const ok = shared.validateTiktokEventBotSave({ config: { defaultReply: { enabled: true, message: 'x' }, delay: { minSeconds: 20, maxSeconds: 60 }, minGapMinutes: 720 },
    rules: [{ name: 'a', enabled: true, position: 0, matchWholeWord: true, matchIgnoreAccents: true, message: 'y', conditions: [{ join: 'and', field: 'message', operator: 'contains', quantifier: 'any', keywords: ['giá'] }] }] })
  assert.deepEqual(ok, [])
  const bad = shared.validateTiktokEventBotSave({ config: { defaultReply: { enabled: true, message: ' ' }, delay: { minSeconds: 70, maxSeconds: 60 }, minGapMinutes: 720 },
    rules: [{ name: 'a', enabled: true, position: 0, matchWholeWord: true, matchIgnoreAccents: true, message: '', conditions: [{ join: 'and', field: 'message', operator: 'not_contains', quantifier: 'any', keywords: ['x'] }] }] })
  assert.deepEqual(bad.map(i => i.field), ['defaultReply', 'delay', 'conditions', 'message'])
  assert.deepEqual(shared.parseTiktokEventBotExclusionInput('@AbC.d\nhttps://www.tiktok.com/@xyz_1/video/1\n123456789\n@abc.d\nkhông hợp lệ !'),
    [{ kind: 'username', value: 'abc.d' }, { kind: 'username', value: 'xyz_1' }, { kind: 'uid', value: '123456789' }])
})

test('ảnh chụp bộ chạy có khoá tiktokEventBot đứng sau eventBot', async () => {
  const snap = new DesktopRuntimeSnapshot(() => new Date('2026-12-14T00:00:00Z'))
  snap.attach(() => ({ running: true, accounts: [], activeAccountIds: [], runningCampaigns: new Map(), isBrowserTabOpen: () => false }))
  snap.attachEventBot(() => ({ state: 'off', accounts: [], lastClaimAt: null }))
  snap.attachTiktokEventBot(() => ({ state: 'running', accounts: [11], lastScanAt: null }))
  const payload = snap.build()
  assert.ok(payload, 'có payload')
  const keys = Object.keys(payload)
  assert.ok(keys.indexOf('tiktokEventBot') > keys.indexOf('eventBot'))
})

;(async () => {
  for (const [name, fn] of cases) {
    try { await fn(); passed += 1 } catch (error) { console.error('HỎNG:', name); console.error(error); process.exit(1) }
  }
  console.log(`runtime-smoke: đạt, ${passed}/${cases.length} ca`)
})()

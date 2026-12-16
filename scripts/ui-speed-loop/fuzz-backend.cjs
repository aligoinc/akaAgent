#!/usr/bin/env node
/* Vòng kiểm thử phần tiến trình chính của phương án tốc độ: kho "danh sách lần trước" (UiSnapshotStore) và cổng kiểm cập nhật lúc mở app
 * (StartupUpdateGate). Thao tác ngẫu nhiên có hạt giống, đồng hồ giả, tệp thật trong một thư mục tạm, kèm tệp hỏng cố ý.
 *
 *   node scripts/ui-speed-loop/fuzz-backend.cjs --seed 1 [--n 300] [--out báo-cáo.json]
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { load, rng, issueBook } = require('./lib.cjs')

const args = Object.fromEntries(process.argv.slice(2).reduce((out, item, index, all) => item.startsWith('--') ? [...out, [item.slice(2), all[index + 1]]] : out, []))
const seed = Number(args.seed || 1)
const N = Number(args.n || 300)
const R = rng(seed * 104729 + 7)
const book = issueBook()

function fakeClock() {
  let now = 0
  let wall = Date.UTC(2026, 11, 16, 2)
  const timers = new Map()
  const RealDate = Date
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(wall + now) } static now() { return wall + now } }
  return {
    globals: {
      performance: { now: () => now }, Date: FakeDate,
      setTimeout(fn, ms) { const timer = { at: now + Math.max(0, ms || 0), unref() {} }; timers.set(timer, fn); return timer },
      clearTimeout(timer) { timers.delete(timer) }
    },
    shiftWall(ms) { wall += ms },
    get pending() { return timers.size },
    tick(ms) {
      const end = now + ms
      while (timers.size) {
        const next = [...timers.keys()].sort((a, b) => a.at - b.at)[0]
        if (next.at > end) break
        now = next.at
        const fn = timers.get(next)
        timers.delete(next)
        fn()
      }
      now = end
    }
  }
}

// ---------------------------------------------------------------- 1. kho danh sách lần trước
const OWNERS = [{ organizationId: 1, staffId: 11, username: 'a.1' }, { organizationId: 1, staffId: 12, username: 'a.2' }, { organizationId: 2, staffId: 21, username: 'b.1' }]
const ownerKey = owner => `${owner.organizationId}-${owner.staffId}`

async function runSnapshotCase(caseIndex) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'akaagent-snapshot-'))
  const clock = fakeClock()
  const { UiSnapshotStore } = load('src/main/services/uiSnapshotStore.ts', clock.globals)
  const session = { user: null, autoLogin: true, rememberedUsername: null }
  const store = new UiSnapshotStore(dir, {
    currentUser: () => session.user ? { organizationId: session.user.organizationId, staffId: session.user.staffId } : null,
    currentUsername: () => session.user?.username ?? null,
    loginState: () => ({ autoLogin: session.autoLogin, rememberedUsername: session.rememberedUsername })
  })
  const drain = async () => { await store.serialize(async () => {}); for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)) }
  // Mô hình: dấu đã gửi lưu gần nhất của từng chủ, và chủ nào đã được lưu xuống tệp rồi.
  const lastSaved = new Map()
  // Đổi người dùng / đăng xuất bỏ lần lưu đang bị dời (theo thiết kế), đồng hồ máy nhảy quá 7 ngày làm danh sách hết hạn:
  // sau các việc đó chỉ đòi "không ra danh sách lạ", không đòi đúng lần lưu cuối.
  let strict = true
  const savedBy = new Map()
  let seq = 0
  const log = []
  const ex = extra => ({ case: caseIndex, steps: log.slice(-8), ...extra })
  try {
    for (let step = 0; step < 40; step++) {
      const op = R.pick(['login', 'login', 'save', 'save', 'save', 'get', 'get', 'peek', 'clear', 'logout', 'tick', 'tick', 'switch', 'remember', 'corrupt', 'wall', 'big'])
      log.push(op)
      if (['login', 'switch', 'wall', 'logout', 'corrupt'].includes(op)) strict = false
      if (op === 'login') { session.user = R.pick(OWNERS); store.switchUser(); if (R.chance(0.7)) session.rememberedUsername = session.user.username; log[log.length - 1] += `:${session.user.username}` }
      if (op === 'switch') { session.user = R.chance(0.3) ? null : R.pick(OWNERS); store.switchUser() }
      if (op === 'remember') { session.autoLogin = R.chance(0.7); session.rememberedUsername = R.chance(0.2) ? null : R.pick(OWNERS).username }
      if (op === 'tick') { clock.tick(R.pick([100, 5_000, 19_999, 20_000, 25_000, 60_000])); await drain() }
      if (op === 'wall') clock.shiftWall(R.pick([-3_600_000, 3_600_000, 8 * 86_400_000]))
      if (op === 'save' || op === 'big') {
        const marker = `m${++seq}`
        const data = op === 'big'
          ? { campaignPage: { marker, pad: 'x'.repeat(3 * 1024 * 1024) }, accounts: [] }
          : { campaignPage: { marker, owner: session.user ? ownerKey(session.user) : null }, accounts: R.chance(0.2) ? [{ id: 1, name: 'A', zaloSession: 'bí mật', loginStatus: 'đã đăng nhập' }] : [] }
        const response = await store.call({ action: 'save', data })
        if (!session.user) book.check('snapshot.saveLoggedOut: lưu khi chưa đăng nhập không bị từ chối', !response.ok && response.code === 'not_logged_in', ex({ response }))
        else if (op === 'big') book.check('snapshot.tooLarge: danh sách quá lớn không bị từ chối', !response.ok && response.code === 'too_large', ex({ code: response.code }))
        else {
          book.check('snapshot.save: lưu không thành công', response.ok, ex({ response }))
          if (response.ok) { lastSaved.set(ownerKey(session.user), marker); strict = true; if (!savedBy.has(ownerKey(session.user))) savedBy.set(ownerKey(session.user), new Set()); savedBy.get(ownerKey(session.user)).add(marker) }
        }
      }
      if (op === 'get') {
        const response = await store.call({ action: 'get' })
        if (!session.user) { book.check('snapshot.getLoggedOut', !response.ok, ex({ response })); continue }
        if (!book.check('snapshot.get.error: đọc lỗi', response.ok, ex({ response }))) continue
        const snap = response.snapshot
        if (snap) {
          book.check('snapshot.get.owner: đọc ra danh sách của người khác', snap.organizationId === session.user.organizationId && snap.staffId === session.user.staffId && (snap.data.campaignPage?.owner ?? ownerKey(session.user)) === ownerKey(session.user), ex({ snap: { o: snap.organizationId, s: snap.staffId, page: snap.data.campaignPage }, user: session.user.username }))
          book.check('snapshot.get.secret: trường không được phép lọt vào tệp', !(snap.data.accounts || []).some(account => 'zaloSession' in account), ex({}))
        }
      }
      if (op === 'peek') {
        const response = await store.call({ action: 'peek' })
        book.check('snapshot.peek.error', response.ok, ex({ response }))
        const snap = response.ok ? response.snapshot : null
        if (snap) {
          const owner = OWNERS.find(o => o.organizationId === snap.organizationId && o.staffId === snap.staffId)
          book.check('snapshot.peek.owner: xem trước ra danh sách không phải của tài khoản đang được nhớ', session.autoLogin && owner?.username === session.rememberedUsername, ex({ snapOwner: owner?.username, remembered: session.rememberedUsername, autoLogin: session.autoLogin }))
        }
      }
      if (op === 'clear' && session.user) {
        const response = await store.call({ action: 'clear' })
        book.check('snapshot.clear', response.ok && response.snapshot === null, ex({ response }))
        lastSaved.delete(ownerKey(session.user))
        const after = await store.call({ action: 'get' })
        book.check('snapshot.clear.get: xoá rồi vẫn đọc ra danh sách cũ', after.ok && after.snapshot === null, ex({ after }))
      }
      if (op === 'logout' && session.user) {
        const owner = session.user
        await store.logout(owner)
        lastSaved.delete(ownerKey(owner))
        session.user = null
        clock.tick(60_000); await drain()
        session.user = owner
        const after = await store.call({ action: 'get' })
        book.check('snapshot.logout.get: đăng xuất rồi vẫn còn danh sách cũ', after.ok && after.snapshot === null, ex({ snap: after.snapshot && after.snapshot.data.campaignPage }))
        session.user = null
      }
      if (op === 'corrupt') {
        const target = R.pick(['remembered.json', ...OWNERS.map(o => `${ownerKey(o)}.json`)])
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, target), R.pick(['{', '', 'null', '[]', '{"savedAt":"abc","organizationId":1,"staffId":11,"data":{}}', JSON.stringify({ username: '', organizationId: -1, staffId: 0 }), '\u0000\u0001']))
        for (const o of OWNERS) if (target === `${ownerKey(o)}.json`) lastSaved.delete(ownerKey(o))
        if (session.user) {
          const response = await store.call({ action: 'get' })
          book.check('snapshot.corrupt: tệp hỏng làm lỗi đọc', response.ok, ex({ target, response }))
        }
        const peek = await store.call({ action: 'peek' })
        book.check('snapshot.corrupt.peek: tệp hỏng làm lỗi xem trước', peek.ok, ex({ target, peek }))
      }
    }
    // Đợi mọi lần lưu bị dời rồi kiểm độ mới: chủ đang đăng nhập phải đọc ra đúng lần lưu cuối.
    clock.tick(60_000); await drain()
    if (session.user) {
      const response = await store.call({ action: 'get' })
      const marker = response.ok && response.snapshot ? response.snapshot.data.campaignPage?.marker : null
      const key = ownerKey(session.user)
      if (strict && lastSaved.has(key)) book.check('snapshot.fresh: sau 60 giây vẫn chưa ra lần lưu cuối', marker === lastSaved.get(key), ex({ marker, want: lastSaved.get(key) }))
      else book.check('snapshot.foreign: ra danh sách không do chủ này lưu', marker === null || !!savedBy.get(key)?.has(marker), ex({ marker }))
    }
    const leftovers = fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.tmp')) : []
    book.check('snapshot.tmp: còn tệp tạm', leftovers.length === 0, ex({ leftovers }))
    book.check('snapshot.timers: còn hẹn giờ treo', clock.pending === 0, ex({ pending: clock.pending }))
  } catch (error) {
    book.check('snapshot.throw', false, ex({ error: String(error && error.stack || error).slice(0, 500) }))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------- 2. cổng kiểm cập nhật lúc mở app
async function runGateCase() {
  const clock = fakeClock()
  const { StartupUpdateGate } = load('src/main/services/startupUpdateGate.ts', clock.globals)
  const { UPDATE_STARTUP_CHECK_MAX_WAIT_MS: MAX } = load('src/shared/uiSpeed.ts')
  const gate = new StartupUpdateGate(clock.globals)
  const events = []
  let released = 0
  const waits = []
  let promptShown = false
  let answered = false
  const begin = gate.beginCheck()
  book.check('gate.begin', begin === true, {})
  for (let step = 0; step < 12; step++) {
    const op = R.pick(['wait', 'wait', 'finishNo', 'finishPrompt', 'tick', 'tick', 'open', 'abort', 'beginAgain'])
    events.push(op)
    if (op === 'wait') { const controller = new AbortController(); const at = clock.globals.performance.now(); waits.push({ controller, at, done: false, p: gate.wait(controller.signal).then(() => { released++; waits.find(w => w.controller === controller).done = true }) }) }
    if (op === 'finishNo') gate.finishCheck(false)
    if (op === 'finishPrompt') { gate.finishCheck(true); if (gate.state === 'prompt') promptShown = true }
    if (op === 'tick') clock.tick(R.pick([1000, MAX - 1, MAX, MAX + 1]))
    if (op === 'open') { gate.open(); answered = true }
    if (op === 'abort') { const w = R.pick(waits.length ? waits : [{ controller: new AbortController() }]); w.controller.abort() }
    if (op === 'beginAgain') book.check('gate.beginTwice: lần kiểm thứ hai giành được cổng', gate.beginCheck() === false, { events })
    await new Promise(resolve => setImmediate(resolve))
  }
  // Không ai trả lời bảng nhắc: phải mở sau tối đa MAX (khi không có bảng nhắc), hoặc giữ nguyên khi đang có bảng nhắc.
  clock.tick(MAX + 1)
  for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve))
  const state = gate.state
  if (!promptShown || answered) book.check('gate.stuck: không có bảng nhắc mà đăng nhập vẫn bị giữ quá thời hạn', state === 'open' || waits.length === 0 || waits.every(w => w.done || w.controller.signal.aborted), { events, state, waiting: waits.filter(w => !w.done).length })
  if (state === 'open') book.check('gate.release: cổng mở mà còn người chờ', waits.every(w => w.done || w.controller.signal.aborted), { events })
  book.check('gate.timers: còn hẹn giờ treo khi cổng đã mở', state !== 'open' || clock.pending === 0, { events, pending: clock.pending })
}

;(async () => {
  for (let i = 0; i < N; i++) await runSnapshotCase(i)
  for (let i = 0; i < N; i++) await runGateCase()
  const issues = book.list()
  if (args.out) fs.writeFileSync(args.out, JSON.stringify({ seed, checks: book.checks, issues }, null, 2))
  console.log(`Tiến trình chính, hạt giống ${seed}: ${book.checks} phép kiểm, ${issues.length} loại lỗi`)
  for (const issue of issues) console.log(`  ${String(issue.count).padStart(6)}  ${issue.kind}`)
  process.exit(issues.length ? 1 : 0)
})()

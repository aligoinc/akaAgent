#!/usr/bin/env node
/*
 * V728 trên app máy tính: chạy mã thật (dựng bằng esbuild) của src/main/ipc/handlers/notificationCenterHandlers.ts +
 * src/main/data/repositories/notificationCenterRepository.ts + src/shared/notificationEvents.ts, thay electron / Supabase /
 * phiên đăng nhập bằng bản giả. Kiểm: mở chi tiết ghi "open", "đọc tất cả" ghi trước khi đánh dấu và không chờ quá 2 giây,
 * bấm thông báo nổi / nút ghi đúng chi tiết, DB chưa có V728 thì ngừng gọi 30 phút, lỗi không bao giờ tới khách.
 * Dùng: node scripts/notification-events/desktop-smoke.cjs
 */
const path = require('path')
const os = require('os')
const fs = require('fs')
const assert = require('assert/strict')
const esbuild = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-events-'))

// Bản giả dùng chung giữa các bundle (qua global).
global.__ncFake = {
  handlers: new Map(),
  calls: [],
  rpc: null,
  user: { staffId: 10, organizationId: 1 },
  credentials: { username: 'nv10', password: 'mk10' }
}
const stubs = {
  electron: `module.exports = { app: { getVersion: () => '10.9.9' }, ipcMain: { handle: (c, f) => global.__ncFake.handlers.set(c, f) } }`,
  supabaseClient: `exports.getSupabaseClient = () => ({ rpc: (name, args) => {
      const f = global.__ncFake; f.calls.push({ name, args, at: Date.now() })
      const p = Promise.resolve().then(() => f.rpc(name, args))
      return { abortSignal: () => p }
    } })`,
  currentUser: `const f = () => global.__ncFake
    exports.getCurrentUser = () => f().user
    exports.requireCurrentUser = () => { if (!f().user) throw new Error('no user'); return f().user }
    exports.getCurrentUserCredentials = () => f().credentials
    exports.requireCurrentUserCredentials = () => { if (!f().credentials) throw new Error('no cred'); return f().credentials }`
}
const stubPlugin = {
  name: 'stubs',
  setup(build) {
    build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    build.onResolve({ filter: /(^|\/)supabaseClient$/ }, () => ({ path: 'supabaseClient', namespace: 'stub' }))
    build.onResolve({ filter: /(^|\/)currentUser$/ }, () => ({ path: 'currentUser', namespace: 'stub' }))
    build.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }))
  }
}
function load(entry, name) {
  const file = path.join(out, name)
  esbuild.buildSync({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'cjs', outfile: file, logLevel: 'silent',
    plugins: [stubPlugin], external: ['electron'] })
  return require(file)
}
// buildSync không chạy plugin: dựng bằng build() rồi require.
async function loadAsync(entry, name) {
  const file = path.join(out, name)
  await esbuild.build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'cjs', outfile: file, logLevel: 'silent',
    plugins: [stubPlugin] })
  return require(file)
}

let passed = 0
async function ok(name, fn) { await fn(); passed += 1; console.log(`ok  - ${name}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function main() {
  const { IPC_EVENTS } = await loadAsync('src/shared/types.ts', 'types.cjs')
  const events = await loadAsync('src/shared/notificationEvents.ts', 'events.cjs')
  const handlersMod = await loadAsync('src/main/ipc/handlers/notificationCenterHandlers.ts', 'handlers.cjs')
  const repo = await loadAsync('src/main/data/repositories/notificationCenterRepository.ts', 'repo.cjs')
  const F = global.__ncFake
  const sender = { mainFrame: {} }
  const mainWindow = { webContents: sender }
  const ev = { sender, senderFrame: sender.mainFrame }
  // Bundle handlers có bản repository riêng: trạng thái ngừng gọi lấy từ bundle đó.
  handlersMod.registerNotificationCenterHandlers(mainWindow)
  const call = (channel, ...args) => F.handlers.get(channel)(ev, ...args)
  const settle = () => sleep(20)
  const detail = { id: 7, eventType: 'report.morning', severity: 'info', title: 'T', body: null, occurredAt: '2026-12-06T00:00:00Z',
    createdAt: '2026-12-06T00:00:00Z', readAt: null, emailState: 'none', pushState: 'none', campaignId: null, accountId: null,
    dataGroupId: null, entityKey: '', content: null }
  const defaultRpc = (name, args) => {
    if (name === 'aka_agent_notification_event_desktop') return { data: { ok: true, recorded: 1 }, error: null }
    if (args.p_action === 'detail') return { data: detail, error: null }
    if (args.p_action === 'mark_read') return { data: { updated: 3, unreadCount: 0 }, error: null }
    return { data: null, error: null }
  }
  const eventCalls = () => F.calls.filter(c => c.name === 'aka_agent_notification_event_desktop')
  const reset = rpc => { F.calls = []; F.rpc = rpc || defaultRpc }

  await ok('chuẩn hoá chi tiết như DB, chỉ nhận hai sự kiện bấm từ renderer', () => {
    assert.equal(events.notificationEventDetail('Open Campaign!!'), 'open_campaign_')
    assert.equal(events.notificationEventDetail('https://evil.example/a?b=c&d=e'), 'https:_evil.example_a_b_c_d_e')
    assert.equal(events.notificationEventDetail('x'.repeat(90)).length, 60)
    assert.equal(events.notificationEventDetail(42), '')
    assert.deepEqual(events.sanitizeNotificationRendererEvent('toast_click', 5, 'Report.Morning'), { event: 'toast_click', id: 5, detail: 'report.morning' })
    assert.equal(events.sanitizeNotificationRendererEvent('open', 5, ''), null)
    assert.equal(events.sanitizeNotificationRendererEvent('read_all', 5, ''), null)
    assert.equal(events.sanitizeNotificationRendererEvent('toast_click', 0, ''), null)
    assert.equal(events.sanitizeNotificationRendererEvent('toast_click', 1.5, ''), null)
    assert.equal(events.sanitizeNotificationRendererEvent('action_click', '5', ''), null)
    assert.equal(events.notificationTargetEventDetail({ kind: 'campaign' }), 'target:campaign')
    assert.equal(events.notificationTargetEventDetail({ kind: 'chat' }, 'open_chat'), 'open_chat')
  })

  await ok('mở chi tiết ghi "open" kèm phiên bản app, sau khi đọc chi tiết', async () => {
    reset()
    const result = await call(IPC_EVENTS.NOTIFICATION_CENTER_DETAIL, 7)
    assert.equal(result.ok, true)
    await settle()
    assert.equal(F.calls[0].args.p_action, 'detail')
    const e = eventCalls()
    assert.equal(e.length, 1)
    assert.deepEqual(e[0].args, { p_staff_id: 10, p_organization_id: 1, p_auth_username: 'nv10', p_auth_password: 'mk10',
      p_payload: { event: 'open', ids: [7], clientVersion: '10.9.9' } })
  })

  await ok('mở chi tiết lỗi thì không ghi', async () => {
    reset((name, args) => args.p_action === 'detail' ? { data: null, error: { code: 'P0001', message: 'notification_not_found' } } : defaultRpc(name, args))
    const result = await call(IPC_EVENTS.NOTIFICATION_CENTER_DETAIL, 7)
    assert.equal(result.ok, false)
    await settle()
    assert.equal(eventCalls().length, 0)
  })

  await ok('"đọc tất cả" ghi read_all TRƯỚC khi đánh dấu, kèm loại đang lọc', async () => {
    reset()
    const result = await call(IPC_EVENTS.NOTIFICATION_CENTER_MARK_READ, { upToId: 99, type: 'report.scheduled' })
    assert.equal(result.ok, true)
    const order = F.calls.map(c => c.name === 'aka_agent_notification_event_desktop' ? 'event' : c.args.p_action)
    assert.deepEqual(order, ['event', 'mark_read'])
    assert.deepEqual(eventCalls()[0].args.p_payload, { event: 'read_all', upToId: 99, eventType: 'report.scheduled', clientVersion: '10.9.9' })
  })

  await ok('đánh dấu đọc theo id (mở một thông báo) không ghi read_all', async () => {
    reset()
    await call(IPC_EVENTS.NOTIFICATION_CENTER_MARK_READ, { ids: [7] })
    await settle()
    assert.equal(eventCalls().length, 0)
  })

  await ok('ghi read_all treo thì vẫn đánh dấu sau tối đa ~2 giây', async () => {
    reset((name, args) => name === 'aka_agent_notification_event_desktop' ? sleep(8000).then(() => ({ data: null, error: null })) : defaultRpc(name, args))
    const started = Date.now()
    const result = await call(IPC_EVENTS.NOTIFICATION_CENTER_MARK_READ, { upToId: 99 })
    const elapsed = Date.now() - started
    assert.equal(result.ok, true)
    assert.ok(elapsed >= 1900 && elapsed < 3000, `mất ${elapsed} ms`)
  })

  await ok('ghi read_all lỗi thì vẫn đánh dấu, khách không thấy lỗi', async () => {
    reset((name, args) => name === 'aka_agent_notification_event_desktop' ? Promise.reject(new Error('boom')) : defaultRpc(name, args))
    const result = await call(IPC_EVENTS.NOTIFICATION_CENTER_MARK_READ, { upToId: 99 })
    assert.equal(result.ok, true)
    assert.equal(result.data.unreadCount, 0)
  })

  await ok('bấm thông báo nổi / nút ghi đúng sự kiện + chi tiết; đầu vào lạ bỏ qua', async () => {
    reset()
    assert.deepEqual(await call(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, 'toast_click', 7, 'Report.Morning'), { ok: true, data: null })
    assert.deepEqual(await call(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, 'action_click', 8, 'open_chat'), { ok: true, data: null })
    assert.deepEqual(await call(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, 'action_click', 9, ''), { ok: true, data: null })
    assert.deepEqual(await call(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, 'open', 7, ''), { ok: true, data: null })
    assert.deepEqual(await call(IPC_EVENTS.NOTIFICATION_CENTER_EVENT, 'toast_click', -1, ''), { ok: true, data: null })
    await settle()
    assert.deepEqual(eventCalls().map(c => c.args.p_payload), [
      { event: 'toast_click', ids: [7], detail: 'report.morning', clientVersion: '10.9.9' },
      { event: 'action_click', ids: [8], detail: 'open_chat', clientVersion: '10.9.9' },
      { event: 'action_click', ids: [9], clientVersion: '10.9.9' }])
  })

  await ok('kênh ghi chỉ nhận từ cửa sổ chính', async () => {
    reset()
    await assert.rejects(() => F.handlers.get(IPC_EVENTS.NOTIFICATION_CENTER_EVENT)({ sender: {}, senderFrame: {} }, 'toast_click', 7, ''))
    await settle()
    assert.equal(eventCalls().length, 0)
  })

  await ok('chưa đăng nhập thì không gọi', async () => {
    reset()
    const saved = F.user
    F.user = null
    assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }, '1'), null)
    F.user = saved
    assert.equal(eventCalls().length, 0)
  })

  await ok('DB chưa có V728 (PGRST202) thì ngừng gọi 30 phút rồi thử lại', async () => {
    repo.resetNotificationEventStateForTest()
    let now = 1_000_000
    const clock = () => now
    reset(name => name === 'aka_agent_notification_event_desktop' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : null)
    assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }, null, clock), null)
    assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }, null, clock), null)
    assert.equal(eventCalls().length, 1)
    now += 29 * 60_000
    await repo.recordNotificationEvent({ event: 'open', ids: [7] }, null, clock)
    assert.equal(eventCalls().length, 1)
    now += 2 * 60_000
    reset()
    assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }, null, clock), 1)
    assert.equal(eventCalls().length, 1)
    assert.equal('clientVersion' in eventCalls()[0].args.p_payload, false)
  })

  await ok('lỗi khác (quyền, mạng) không ngừng gọi, không ném lỗi', async () => {
    repo.resetNotificationEventStateForTest()
    const warn = console.warn
    const warned = []
    console.warn = (...a) => warned.push(a.join(' '))
    try {
      reset(name => name === 'aka_agent_notification_event_desktop' ? { data: null, error: { code: '42501', message: 'desktop_staff_scope_denied' } } : null)
      assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }), null)
      assert.equal(await repo.recordNotificationEvent({ event: 'open', ids: [7] }), null)
      assert.equal(eventCalls().length, 2)
      assert.equal(warned.length, 1, 'chỉ cảnh báo một lần mỗi 10 phút')
      assert.doesNotMatch(warned[0], /nv10|mk10|desktop_staff_scope_denied/)
    } finally { console.warn = warn }
  })

  console.log(`\nV728 Desktop: ${passed} nhóm đạt`)
  fs.rmSync(out, { recursive: true, force: true })
}

main().catch(error => { console.error(error); process.exit(1) })

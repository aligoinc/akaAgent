// Real gate, IPC handlers and preload. No Electron, network, disk login or customer services.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load, fakeClock } = require('./smoke-helpers.cjs')

const { StartupUpdateGate } = load('src/main/services/startupUpdateGate.ts')
const speed = load('src/shared/uiSpeed.ts')
const { IPC_EVENTS } = load('src/shared/types.ts')
const limit = speed.UPDATE_STARTUP_CHECK_MAX_WAIT_MS
const flush = () => new Promise(resolve => setImmediate(resolve))
const cancelled = 'Đăng nhập tự động đã được hủy theo lựa chọn mới.'

function fixture({ policy = false } = {}) {
  const clock = fakeClock()
  const gate = new StartupUpdateGate(clock.globals)
  const shutdown = new AbortController()
  const handlers = new Map()
  const checks = []
  const events = []
  const credentials = { username: 'alice', password: 'fixture' }
  const options = { startupEnabled: false, autoLogin: true, rememberLogin: true }
  let user = null, revision = 0, api
  const store = {
    initialize() {}, initializeMigrationPreferences() {},
    getRevision: () => revision,
    getCredentials: () => credentials,
    snapshot: () => ({ loginOptions: options }),
    updateOptions(updates) { revision++; Object.assign(options, updates); return this.snapshot() },
    saveAuthenticated() { events.push('saved'); return this.snapshot() }
  }
  const electron = {
    app: { setLoginItemSettings() {}, getLoginItemSettings: () => ({ openAtLogin: false }) },
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    ipcRenderer: { invoke: async (channel, ...args) => handlers.get(channel)({}, ...args) },
    contextBridge: { exposeInMainWorld(_name, value) { api = value } }
  }
  const authenticated = username => ({ status: 'authenticated', user: { username, organizationId: 1, staffId: 2 } })
  const mocks = {
    '../../../shared/types': { IPC_EVENTS }, '../../../shared/uiSpeed': speed,
    '../../services/updater': {
      checkForUpdate: startup => new Promise((resolve, reject) => checks.push({ startup, resolve, reject })),
      downloadAndInstall: async () => ({ success: false })
    },
    '../../services/localLoginService': { getLocalLoginStore: () => store },
    '../../data/repositories/authRepository': {
      async login(name, _password, _assert, source) {
        events.push('login:' + source)
        return policy ? { status: 'policy_required' } : authenticated(name)
      },
      async acceptPolicyAndLogin(name, _password, _assert, source) {
        events.push('accept:' + source)
        return authenticated(name)
      }
    },
    '../../data/currentUser': {
      getCurrentUser: () => user, getCurrentUserCredentials: () => null,
      setCurrentUser(value) { user = value; if (value) events.push('user:' + value.username) },
      setCurrentUserCredentials(value) { if (value) events.push('credentials') }
    },
    '../../services/devicePresenceService': { devicePresence: { start() { events.push('presence') }, stop() {} } },
    '../../services/zaloCampaignEngagement': { resumeDesktopCampaignEngagement() { events.push('resume') } },
    '../../services/deviceIdentity': {}, '../../services/deviceChangeService': {},
    '../../data/repositories/entitlementRepository': {}, '../../data/desktopSession': {}, '../../../shared/renewalPortal': {}
  }
  const auth = load('src/main/ipc/handlers/authHandlers.ts', { electron, mocks })
  const updates = load('src/main/ipc/handlers/updateHandlers.ts', { electron, mocks })
  auth.registerAuthHandlers({
    startupUpdateGate: gate, startupShutdown: shutdown.signal,
    afterLogin: ({ username }) => events.push('afterLogin:' + username)
  })
  updates.registerUpdateHandlers({}, gate)
  load('src/preload/index.ts', { electron })
  return { api, gate, clock, checks, events, shutdown }
}

test('check finishes first, bootstrap continues immediately in the existing order', async () => {
  const { api, checks, events, clock } = fixture()
  const check = api.checkForUpdate(true)
  assert.equal(checks[0].startup, true)
  checks[0].resolve({ promptOnStartup: false })
  await check
  assert.equal((await api.bootstrapAuth()).user.username, 'alice')
  assert.deepEqual(events, ['login:automatic', 'user:alice', 'credentials', 'afterLogin:alice', 'saved', 'presence', 'resume'])
  assert.equal(clock.size, 0)
})

test('auth runs in parallel, only the first startup check can release it', async () => {
  const { api, checks, events, clock } = fixture()
  const check = api.checkForUpdate(true)
  const boot = api.bootstrapAuth()
  const other = [api.checkForUpdate(), api.checkForUpdate(1), api.checkForUpdate(true)]
  assert.deepEqual(checks.map(c => c.startup), [true, false, false, true])
  for (const c of checks.slice(1)) c.resolve({ promptOnStartup: false })
  await Promise.all(other)
  await flush()
  assert.deepEqual(events, ['login:automatic'])
  assert.equal(await api.getCurrentUser(), null)
  assert.equal(clock.size, 1)
  checks[0].resolve({ promptOnStartup: false })
  await check
  assert.equal((await boot).user.username, 'alice')
  assert.equal(clock.size, 0)
})

test('prompt cancels the deadline, failed install keeps it closed until continue', async () => {
  const { api, checks, events, clock } = fixture()
  const check = api.checkForUpdate(true)
  const boot = api.bootstrapAuth()
  await flush()
  clock.tick(limit - 1)
  checks[0].resolve({ promptOnStartup: true })
  await check
  assert.equal(clock.size, 0)
  assert.equal((await api.downloadAndInstallUpdate()).success, false)
  clock.tick(limit * 2)
  await flush()
  assert.deepEqual(events, ['login:automatic'])
  assert.equal(await api.startupUpdateContinue(), undefined)
  assert.equal((await boot).user.username, 'alice')
})

for (const started of [true, false]) {
  test((started ? 'late startup prompt' : 'no startup check') + ' opens 8s from the first wait', async () => {
    const { api, checks, gate, clock, events } = fixture()
    const check = started && api.checkForUpdate(true)
    clock.tick(12_000)
    assert.equal(clock.size, 0)
    const boot = api.bootstrapAuth()
    await flush()
    clock.tick(7_999)
    const second = gate.wait()
    await flush()
    assert.deepEqual(events, ['login:automatic'])
    clock.tick(1)
    assert.equal((await boot).user.username, 'alice')
    await second
    if (started) {
      checks[0].resolve({ promptOnStartup: true })
      assert.equal((await check).promptOnStartup, true)
    }
    await gate.wait()
    assert.equal(clock.size, 0)
  })
}

test('a rejected check opens the gate and preserves the updater error', async () => {
  const { api, checks } = fixture()
  const check = api.checkForUpdate(true)
  const boot = api.bootstrapAuth()
  await flush()
  checks[0].reject(new Error('offline'))
  await assert.rejects(check, /offline/)
  assert.equal((await boot).user.username, 'alice')
})

test('an error result passes through and lets the login finish', async () => {
  const { api, checks } = fixture()
  const check = api.checkForUpdate(true)
  const boot = api.bootstrapAuth()
  const error = { hasUpdate: false, promptOnStartup: false, error: 'offline' }
  checks[0].resolve(error)
  assert.deepEqual(await check, error)
  assert.equal((await boot).user.username, 'alice')
})

test('a delayed timer cannot turn a late check into an unlimited wait', async () => {
  const clock = fakeClock()
  const gate = new StartupUpdateGate(clock.globals)
  gate.beginCheck()
  const waiting = gate.wait()
  clock.globals.performance.now = () => limit + 1
  gate.finishCheck(true)
  await waiting
  assert.equal(clock.size, 0)
})

test('early and repeated continue cannot be undone by a late prompt', async () => {
  const { api, checks, gate } = fixture()
  const check = api.checkForUpdate(true)
  const boot = api.bootstrapAuth()
  await flush()
  await api.startupUpdateContinue()
  await api.startupUpdateContinue()
  assert.equal((await boot).user.username, 'alice')
  checks[0].resolve({ promptOnStartup: true })
  await check
  await gate.wait()
})

async function withPrompt(options) {
  const f = fixture(options)
  const check = f.api.checkForUpdate(true)
  f.checks[0].resolve({ promptOnStartup: true })
  await check
  return f
}

for (const [reason, cancel] of Object.entries({
  cancel: f => f.api.cancelPendingLogin(),
  logout: f => f.api.logout(),
  preferences: f => f.api.updateLoginPreferences({ autoLogin: false }),
  shutdown: f => f.shutdown.abort()
})) {
  test(reason + ' during the wait prevents publication and afterLogin', async () => {
    const f = await withPrompt()
    const boot = f.api.bootstrapAuth()
    await flush()
    assert.deepEqual(f.events, ['login:automatic'])
    await cancel(f)
    const result = await boot
    assert.equal(result.user, null)
    assert.equal(result.errorMessage, cancelled)
    let opened = false
    const next = f.gate.wait().then(() => { opened = true })
    await flush()
    assert.equal(opened, false)
    await f.api.startupUpdateContinue()
    await next
    assert.deepEqual(f.events, ['login:automatic'])
  })
}

test('manual login can take over while automatic login waits for the prompt', async () => {
  const { api, events } = await withPrompt()
  const boot = api.bootstrapAuth()
  await flush()
  assert.equal((await api.login('bob', 'fixture')).user.username, 'bob')
  assert.equal((await boot).errorMessage, cancelled)
  await api.startupUpdateContinue()
  assert.equal((await api.getCurrentUser()).username, 'bob')
  assert.deepEqual(events.filter(e => e.startsWith('afterLogin:')), ['afterLogin:bob'])
})

test('remembered login bypasses the gate', async () => {
  const { api } = await withPrompt()
  assert.equal((await api.loginRemembered('alice')).status, 'authenticated')
})

test('policy acceptance bypasses the gate even with an automatic source', async () => {
  const { api, events } = await withPrompt({ policy: true })
  assert.equal((await api.bootstrapAuth()).policyAcceptanceRequired, true)
  assert.equal((await api.acceptPolicyAndLogin()).status, 'authenticated')
  assert.ok(events.includes('accept:automatic'))
})

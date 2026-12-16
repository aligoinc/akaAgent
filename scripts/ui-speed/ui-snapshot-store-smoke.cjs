const assert = require('node:assert/strict')
const { mkdtemp, readFile, readdir, writeFile, stat, rm, unlink } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { load, fakeClock } = require('./smoke-helpers.cjs')

const clock = fakeClock()
const { UiSnapshotStore } = load('src/main/services/uiSnapshotStore.ts', clock.globals)
const { LocalLoginStore } = load('src/main/services/localLoginStore.ts')
const speed = load('src/shared/uiSpeed.ts')
const { IPC_EVENTS } = load('src/shared/types.ts')
const alice = { organizationId: 11, staffId: 22 }
const bob = { organizationId: 12, staffId: 22 }
const empty = { ok: true, snapshot: null }
const data = name => ({ campaignPage: null, accounts: [{ id: 1, name }] })
const json = async path => JSON.parse(await readFile(path, 'utf8'))
const absent = path => assert.rejects(stat(path), { code: 'ENOENT' })
function error(result, code) {
  assert.equal(result.ok, false)
  assert.equal(result.code, code)
  assert.ok(result.message.length > 0)
  assert.doesNotMatch(result.message, /[\\/]|alice|bob|secret/)
}

async function smoke(root) {
  const dir = join(root, 'local-data', 'ui-snapshots')
  const file = join(dir, '11-22.json')
  const other = join(dir, '12-22.json')
  const pointer = join(dir, 'remembered.json')
  const session = { user: null, username: null, autoLogin: true, rememberedUsername: 'alice' }
  const access = {
    currentUser: () => session.user, currentUsername: () => session.username, loginState: () => session
  }
  const store = new UiSnapshotStore(dir, access)
  const save = name => store.call({ action: 'save', data: data(name) })
  const get = () => store.call({ action: 'get' })
  const peek = () => store.call({ action: 'peek' })
  const clear = () => store.call({ action: 'clear' })
  for (const request of [null, {}, { action: 'other' }]) error(await store.call(request), 'invalid_request')
  for (const action of ['get', 'save', 'clear']) {
    error(await store.call({ action, data: data('x') }), 'not_logged_in')
  }
  assert.deepEqual(await peek(), empty)
  await absent(dir)

  session.user = { ...alice, username: 'wrong', extra: 'secret' }
  session.username = 'alice'
  for (const bad of [undefined, null, [], 'text', 123, { accounts: [null] }]) {
    error(await store.call({ action: 'save', data: bad }), 'invalid_request')
  }
  const dirty = data('first')
  Object.assign(dirty.accounts[0], {
    password: 'secret'.repeat(600000), proxy: 'secret', proxyId: 77, zaloSession: 'secret', device: 'secret'
  })
  const first = await store.call({ action: 'save', ...bob, savedAt: 'bad', data: { ...dirty, ...bob } })
  assert.deepEqual(first, { ok: true, snapshot: {
    ...alice, savedAt: new Date(clock.globals.Date.now()).toISOString(), data: data('first')
  } })
  assert.deepEqual(await get(), first)
  assert.deepEqual(await json(file), first.snapshot)
  assert.deepEqual(await json(pointer), { ...alice, username: 'alice' })
  await absent(other)
  for (const path of [file, pointer]) assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.deepEqual((await readdir(dir)).sort(), ['11-22.json', 'remembered.json'])
  session.user = session.username = null
  assert.deepEqual(await peek(), first)
  session.autoLogin = false
  assert.deepEqual(await peek(), empty)
  session.autoLogin = true
  for (const missing of [null, 'bob', 'ALICE']) {
    session.rememberedUsername = missing
    assert.deepEqual(await peek(), empty)
  }
  session.rememberedUsername = 'alice'
  await unlink(file)
  assert.deepEqual(await peek(), empty)
  await writeFile(file, JSON.stringify(first.snapshot), { mode: 0o600 })
  for (const invalidPointer of ['{', '{}', JSON.stringify({ ...alice, username: 'alice', staffId: '../22' })]) {
    await writeFile(pointer, invalidPointer)
    assert.deepEqual(await peek(), empty)
  }
  await writeFile(pointer, JSON.stringify({ ...alice, username: 'alice' }))
  assert.deepEqual(await peek(), first)

  session.user = alice
  session.username = 'alice'
  clock.tick(100)
  await save('second')
  clock.tick(18_900)
  const latest = await save('latest')
  assert.equal(latest.snapshot.savedAt, new Date(clock.globals.Date.now()).toISOString())
  assert.deepEqual(latest.snapshot.data, data('latest'))
  assert.equal(clock.size, 1)
  clock.tick(999)
  assert.deepEqual(await json(file), first.snapshot)
  clock.tick(1)
  assert.deepEqual(await get(), latest)
  assert.equal(clock.size, 0)
  error(await save('ế'.repeat(1100000)), 'too_large')
  assert.equal(clock.size, 0)
  assert.deepEqual(await json(file), latest.snapshot)

  // Switching tenants with the same staff id must not publish the old pending save.
  await save('old pending')
  store.switchUser()
  session.user = bob
  session.username = session.rememberedUsername = 'bob'
  assert.deepEqual(await get(), empty)
  const theirs = await save('other')
  assert.deepEqual(await json(other), theirs.snapshot)
  clock.tick(20_000)
  assert.deepEqual(await peek(), theirs)
  assert.deepEqual(await json(file), latest.snapshot)
  session.user = alice
  session.username = 'alice'
  assert.deepEqual(await clear(), empty)
  await absent(file)
  assert.deepEqual(await json(pointer), { ...bob, username: 'bob' })
  session.rememberedUsername = 'alice'
  const fresh = await save('fresh')
  await save('must not reappear')
  const clearing = clear()
  clock.tick(20_000)
  assert.deepEqual(await clearing, empty)
  assert.deepEqual(await get(), empty)
  await absent(file)
  await absent(pointer)

  const good = fresh.snapshot
  for (const bad of [
    '{', 'null', { ...good, data: undefined }, { ...good, data: [] }, { ...good, data: {} },
    { ...good, staffId: 23 }, { ...good, organizationId: 12 }, { ...good, savedAt: 'bad' },
    { ...good, savedAt: new Date(clock.globals.Date.now() - speed.UI_SNAPSHOT_MAX_AGE_MS - 1).toISOString() }
  ]) {
    await writeFile(file, typeof bad === 'string' ? bad : JSON.stringify(bad))
    assert.deepEqual(await get(), empty)
  }
  const boundary = new Date(clock.globals.Date.now() - speed.UI_SNAPSHOT_MAX_AGE_MS).toISOString()
  await writeFile(file, JSON.stringify({ ...good, savedAt: boundary }))
  assert.equal((await get()).snapshot.savedAt, boundary)
  const broken = new UiSnapshotStore(file, access)
  for (const action of ['save', 'get', 'clear', 'peek']) {
    error(await broken.call({ action, data: data('x') }), 'io_error')
  }
  await clear()

  // Use the real IPC handlers and local login file with only local test credentials.
  const loginFile = join(root, 'login-v2.json')
  const credentials = { username: 'alice', password: 'fixture' }
  await new LocalLoginStore({ file: loginFile }).saveAuthenticated(credentials)
  const login = new LocalLoginStore({ file: loginFile })
  const callbacks = new Map()
  const electron = {
    ipcMain: { handle: (name, fn) => callbacks.set(name, fn) },
    app: { getPath: () => root, setLoginItemSettings() {}, getLoginItemSettings: () => ({ openAtLogin: false }) }
  }
  let user = null, current = null
  const mocks = {
    '../../data/currentUser': {
      getCurrentUser: () => user, getCurrentUserCredentials: () => current,
      setCurrentUser: value => { user = value }, setCurrentUserCredentials: value => { current = value }
    },
    '../../services/localLoginService': { getLocalLoginStore: () => login },
    '../../services/uiSnapshotStore': { UiSnapshotStore },
    '../../../shared/uiSpeed': speed,
    '../../../shared/types': { IPC_EVENTS },
    '../../services/deviceIdentity': {}, '../../services/deviceChangeService': {},
    '../../services/devicePresenceService': { devicePresence: { start() {}, stop() {} } },
    '../../services/zaloCampaignEngagement': { resumeDesktopCampaignEngagement() {} },
    '../../data/repositories/authRepository': {
      login: async name => ({ status: 'authenticated', user: { ...(name === 'alice' ? alice : bob) } })
    },
    '../../data/repositories/entitlementRepository': {}, '../../data/desktopSession': {}, '../../../shared/renewalPortal': {}
  }
  const sender = { mainFrame: {} }
  const frame = { sender, senderFrame: sender.mainFrame }
  const handlers = load('src/main/ipc/handlers/uiSnapshotHandlers.ts', { electron, mocks })
  const uiSnapshots = handlers.registerUiSnapshotHandlers({ webContents: sender })
  const auth = load('src/main/ipc/handlers/authHandlers.ts', { electron, mocks })
  auth.registerAuthHandlers({ uiSnapshots })
  const invoke = (name, ...args) => callbacks.get(name)(frame, ...args)
  let api
  const ipcRenderer = { invoke }
  load('src/preload/index.ts', { electron: {
    ipcRenderer, contextBridge: { exposeInMainWorld(_name, value) { api = value } }
  } })
  const snapshot = api.uiSnapshot
  const ipcSave = name => snapshot({ action: 'save', data: data(name) })
  const signIn = name => invoke(IPC_EVENTS.AUTH_LOGIN, name, 'fixture', { rememberLogin: true, autoLogin: true })
  error(await callbacks.get('ui-snapshot:call')({ sender, senderFrame: {} }, { action: 'peek' }), 'invalid_request')
  await writeFile(file, JSON.stringify(good))
  await writeFile(pointer, JSON.stringify({ ...alice, username: 'alice' }))
  assert.deepEqual(await snapshot({ action: 'peek' }), fresh)
  await signIn('alice')
  for (const channel of [IPC_EVENTS.AUTH_REVOKE_REMEMBERED_LOGIN, IPC_EVENTS.AUTH_UPDATE_LOGIN_PREFERENCES]) {
    const saved = await ipcSave('remember')
    assert.deepEqual(await json(pointer), { ...alice, username: 'alice' })
    const pending = await ipcSave('after forgetting')
    await invoke(channel, { rememberLogin: false })
    await absent(pointer)
    assert.deepEqual(await json(file), saved.snapshot)
    clock.tick(20_000)
    assert.deepEqual(await snapshot({ action: 'get' }), pending)
    await absent(pointer)
    await invoke(IPC_EVENTS.AUTH_UPDATE_LOGIN_PREFERENCES, { rememberLogin: true, autoLogin: true })
    clock.tick(20_000)
  }
  const stored = await ipcSave('before switch')
  await ipcSave('pending before switch')
  await signIn('bob')
  assert.equal(clock.size, 0)
  await ipcSave('second user')
  await ipcSave('pending logout')
  await invoke(IPC_EVENTS.AUTH_LOGOUT)
  clock.tick(20_000)
  assert.deepEqual(await snapshot({ action: 'peek' }), empty)
  await absent(other)
  await absent(pointer)
  assert.deepEqual(await json(file), stored.snapshot)
  assert.equal(clock.size, 0)
  assert.deepEqual(await readdir(dir), ['11-22.json'])
  ipcRenderer.invoke = async () => { throw new Error('secret/local/path') }
  error(await snapshot({ action: 'peek' }), 'io_error')
  console.log('PASS snapshots: local IPC, peek gates, identity, filtering, size, timing, validation, permissions, switching, logout and forgetting')
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'ui-speed-'))
  try { await smoke(root) } finally { await rm(root, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

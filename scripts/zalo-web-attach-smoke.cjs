// Đăng ký lại tab Zalo trình duyệt không được đọc DB (docs/ZALO_WEB_SESSION_RECOVERY.md, mục "Đăng ký lại tab").
// Trang Trình duyệt đăng ký lại mọi tab mỗi lần vẽ lại, tức mỗi dòng tiến trình một lần: máy có 46 tài khoản Zalo trình duyệt
// từng đọc auto_accounts 46 lượt mỗi dòng (30/11/2026, 251 nghìn lượt trong 3 giờ).
// Tab ở trang trống thì vẫn phải đọc: trang tự mở lại Zalo ngay sau lượt đăng ký, trả lời sớm là hỏng đăng xuất / đổi loại.
// Đăng xuất: mở lại trang đăng nhập bị lượt mở của trang Trình duyệt đè (ERR_ABORTED) vẫn là đăng xuất xong; tab còn đang tải thì
// mở lại trang trống rồi mới xoá phiên.
// Chạy code thật: attachWebSession / detachWebSession, zaloWebRuntimeService.ts, browserHandlers.ts, webviewController.ts; chỉ giả
// tab (webContents + CDP) và lượt đọc tài khoản.
//   node scripts/zalo-web-attach-smoke.cjs
//   node scripts/zalo-web-attach-smoke.cjs --ref <git ref>    # đối chứng: chạy cùng bài trên code của một commit khác
'use strict'
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const ROOT = resolve(__dirname, '..')
const refIndex = process.argv.indexOf('--ref')
const ref = refIndex > 0 ? process.argv[refIndex + 1] : null
const read = file => ref
  ? execFileSync('git', ['show', `${ref}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  : readFileSync(join(ROOT, file), 'utf8')
const compile = code => ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText
const quiet = { ...console, log() {}, info() {}, warn() {}, error() {} }
const load = (code, modules = {}) => {
  const module = { exports: {} }
  vm.runInNewContext(compile(code), {
    Buffer, URL, Headers, AbortController, AbortSignal, setTimeout, clearTimeout, console: quiet,
    module, exports: module.exports, require: name => (name in modules ? modules[name] : require(name))
  })
  return module.exports
}

const deadline = load(read('src/main/services/requestDeadline.ts'))
const webSource = read('src/main/services/zaloWebRuntimeService.ts')
const runtimeSource = ts.createSourceFile('runtime.ts', read('src/main/services/zaloRuntimeService.ts'), ts.ScriptTarget.Latest, true)
const runtimeClass = runtimeSource.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'ZaloRuntimeService')
const method = name => {
  const member = runtimeClass.members.find(node => node.name?.getText(runtimeSource) === name)
  assert.ok(member, `không thấy ${name} trong ZaloRuntimeService`)
  return member.getText(runtimeSource)
}
const runtimeSubject = `export class Subject {
  constructor(public supabase: any, public webRuntime: any) {}
  ${method('attachWebSession')}
  ${method('detachWebSession')}
}`
const handlerSource = read('src/main/ipc/handlers/browserHandlers.ts')
const registrySource = read('src/main/playwright/webviewController.ts')

function fixture() {
  const live = new Map()
  const handlers = new Map()
  const electron = {
    session: {},
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    webContents: { fromId: id => live.get(id) }
  }
  const web = load(webSource, { electron, 'zca-js': { API: class {} }, './requestDeadline': deadline })
  const registries = load(registrySource, { electron })
  const browser = load(handlerSource, {
    electron,
    '../../../shared/types': { IPC_EVENTS: { WEBVIEW_REGISTER: 'register', WEBVIEW_UNREGISTER: 'unregister', WEBVIEW_STATUS: 'status' } },
    '../../playwright/webviewController': registries,
    '../../v2/runtime/pageController': {}
  })
  const db = { reads: 0, mode: 'ok', delayMs: 0, accounts: new Map() }
  const account = id => ({ id, flatformType: 'zalo', isZaloShowWeb: true })
  const supabase = {
    getAccountForZaloRuntime: async id => {
      db.reads += 1
      if (db.delayMs) await new Promise(done => setTimeout(done, db.delayMs))
      if (db.mode === 'error') throw new Error('fetch failed')
      if (db.mode === 'missing') return null
      return db.accounts.get(id) || account(id)
    }
  }
  const webRuntime = new web.ZaloWebRuntimeService(undefined, 25)
  const zalo = new (load(runtimeSubject).Subject)(supabase, webRuntime)
  const registry = new registries.WebviewRegistry()
  const pages = new Map()
  browser.registerBrowserHandlers(registry, { register: (id, wc) => pages.set(id, wc), unregister: id => pages.delete(id) }, {
    onRegister: async (accountId, wc, platform) => {
      if (platform === 'zalo') await zalo.attachWebSession(accountId, wc)
    },
    onUnregister: accountId => zalo.detachWebSession(accountId)
  })
  const tab = id => {
    const state = { crashed: false, destroyed: false, commandError: null, url: 'https://chat.zalo.me/', cleared: 0, loadGate: null, loads: [], loadErrors: [], order: [] }
    let attached = false
    const cdp = Object.assign(new EventEmitter(), {
      attaches: 0,
      isAttached: () => attached,
      attach() { attached = true; this.attaches += 1 },
      detach() { attached = false; this.emit('detach', {}, 'app detach') },
      drop() { attached = false; this.emit('detach', {}, 'target closed') },
      sendCommand: async () => { if (state.commandError) throw new Error(state.commandError); return {} }
    })
    const wc = Object.assign(new EventEmitter(), {
      id, state, debugger: cdp, setBackgroundThrottling() {},
      isDestroyed: () => state.destroyed, isCrashed: () => state.crashed, getURL: () => state.url, stop() {},
      loadURL: async url => {
        state.url = url
        state.loads.push(url)
        if (state.loadGate) await state.loadGate
        const failure = state.loadErrors.shift()
        if (failure) throw failure
        state.order.push('mở ' + url)
      },
      session: { clearStorageData: async () => { state.cleared += 1; state.order.push('xoá') }, clearCache: async () => undefined }
    })
    live.set(id, wc)
    return wc
  }
  const register = async (wcId, accountId = 1, platform = 'zalo') => {
    try {
      await handlers.get('register')({}, accountId, wcId, platform)
      return 'ok'
    } catch (error) {
      return error.message
    }
  }
  return {
    db, tab, register, webRuntime, zalo, account, electron,
    unregister: (accountId = 1) => handlers.get('unregister')({}, accountId),
    inRegistry: (accountId = 1) => registry.isRegistered(accountId) && pages.has(accountId),
    attached: (accountId = 1) => webRuntime.entries.has(accountId),
    captureReady: (accountId = 1) => webRuntime.entries.get(accountId)?.debuggerReady === true,
    takeReads() { const count = db.reads; db.reads = 0; return count }
  }
}

async function attachedFixture() {
  const f = fixture()
  const wc = f.tab(11)
  assert.equal(await f.register(11), 'ok')
  assert.equal(f.takeReads(), 1)
  return { f, wc }
}

const cases = {
  'lần đầu gắn tab: kiểm tài khoản một lần, vào sổ, bật CDP': async () => {
    const { f, wc } = await attachedFixture()
    assert.equal(f.inRegistry(), true)
    assert.equal(f.captureReady(), true)
    assert.equal(wc.debugger.attaches, 1)
  },
  'đăng ký lại 100 lần khi tab không đổi: 0 lượt đọc, không gắn lại CDP': async () => {
    const { f, wc } = await attachedFixture()
    for (let i = 0; i < 100; i += 1) assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 0)
    assert.equal(wc.debugger.attaches, 1)
    assert.equal(f.inRegistry() && f.captureReady(), true)
  },
  'CDP bị ngắt: lượt đăng ký lại bật lại CDP, 0 lượt đọc': async () => {
    const { f, wc } = await attachedFixture()
    wc.debugger.drop()
    assert.equal(f.captureReady(), false)
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.captureReady(), true)
    assert.equal(f.takeReads(), 0)
  },
  'tab sập: ra khỏi sổ; sống lại thì đăng ký lại được, 0 lượt đọc': async () => {
    const { f, wc } = await attachedFixture()
    wc.state.crashed = true
    wc.debugger.drop()
    wc.emit('render-process-gone')
    assert.match(await f.register(11), /không khả dụng/)
    assert.equal(f.inRegistry(), false)
    wc.state.crashed = false
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.inRegistry() && f.captureReady(), true)
    assert.equal(f.takeReads(), 0)
  },
  'tab tạo lại (webContents mới): kiểm lại tài khoản, gỡ CDP của tab cũ': async () => {
    const { f, wc } = await attachedFixture()
    const next = f.tab(12)
    assert.equal(await f.register(12), 'ok')
    assert.equal(f.takeReads(), 1)
    assert.equal(wc.debugger.isAttached(), false)
    assert.equal(next.debugger.isAttached(), true)
    assert.equal(await f.register(12), 'ok')
    assert.equal(f.takeReads(), 0)
  },
  'tab bị huỷ: hết gắn, tab mới kiểm lại tài khoản': async () => {
    const { f, wc } = await attachedFixture()
    wc.state.destroyed = true
    wc.emit('destroyed')
    assert.equal(f.attached(), false)
    f.tab(12)
    assert.equal(await f.register(12), 'ok')
    assert.equal(f.takeReads(), 1)
  },
  'app xoá phiên giữa chừng (mất gói, chuyển giao runtime): lượt đăng ký lại kiểm tài khoản rồi gắn lại': async () => {
    const { f } = await attachedFixture()
    f.webRuntime.clearAll()
    assert.equal(f.attached(), false)
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 1)
    assert.equal(f.captureReady(), true)
  },
  'xoá phiên vì mất quyền Zalo trình duyệt: lượt đăng ký lại bị từ chối, không gắn lại': async () => {
    const { f } = await attachedFixture()
    f.webRuntime.clearAll()
    f.db.mode = 'missing'
    assert.match(await f.register(11), /Không tìm thấy tài khoản Zalo/)
    assert.equal(f.takeReads(), 1)
    assert.equal(f.attached() || f.inRegistry(), false)
  },
  'đổi sang Zalo QR trong app: lượt đăng ký lại bị từ chối, không gắn lại': async () => {
    const { f, wc } = await attachedFixture()
    await f.webRuntime.clearForAccountTypeChange(1)
    assert.equal(wc.state.cleared, 1)
    f.db.accounts.set(1, { ...f.account(1), isZaloShowWeb: false })
    assert.match(await f.register(11), /không dùng trình duyệt/)
    assert.equal(f.takeReads(), 1)
    assert.equal(f.attached() || f.inRegistry(), false)
  },
  'đăng xuất trong app: tab vẫn gắn, về trang Zalo rồi đăng ký lại thì 0 lượt đọc, CDP còn bật': async () => {
    const { f, wc } = await attachedFixture()
    assert.equal(await f.webRuntime.clearForLogout(1), wc)
    assert.equal(wc.state.cleared, 1)
    await f.webRuntime.loadLoginPage(wc)
    assert.equal(wc.state.url, 'https://chat.zalo.me')
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 0)
    assert.equal(f.inRegistry() && f.captureReady(), true)
  },
  'tab ở trang trống: vẫn kiểm tài khoản ở mọi lượt đăng ký': async () => {
    const { f, wc } = await attachedFixture()
    for (const url of ['about:blank', '']) {
      wc.state.url = url
      assert.equal(await f.register(11), 'ok')
      assert.equal(f.takeReads(), 1)
    }
    wc.state.url = 'https://chat.zalo.me/'
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 0)
  },
  'đang xoá phiên (about:blank chưa tải xong): lượt đăng ký không được trả lời trước bước kiểm tài khoản': async () => {
    // Trả lời sớm thì trang mở lại chat.zalo.me, cắt ngang about:blank: lệnh đăng xuất báo ERR_ABORTED và cookie còn nguyên.
    const { f, wc } = await attachedFixture()
    let opened
    wc.state.loadGate = new Promise(done => { opened = done })
    const logout = f.webRuntime.clearForLogout(1)
    f.db.delayMs = 40
    let answered = false
    const pending = f.register(11).then(result => { answered = true; return result })
    await new Promise(done => setTimeout(done, 15))
    assert.equal(answered, false)
    assert.equal(wc.state.cleared, 0)
    opened()
    await logout
    assert.equal(wc.state.cleared, 1)
    assert.equal(await pending, 'ok')
    assert.equal(f.takeReads(), 1)
  },
  'DB lỗi đúng lúc đăng ký lại: tab đã gắn vẫn ở trong sổ': async () => {
    const { f } = await attachedFixture()
    f.db.mode = 'error'
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.inRegistry() && f.captureReady(), true)
    assert.equal(f.takeReads(), 0)
  },
  'DB lỗi ở lần gắn đầu: chưa vào sổ, lần sau kiểm lại': async () => {
    const f = fixture()
    f.tab(11)
    f.db.mode = 'error'
    assert.equal(await f.register(11), 'fetch failed')
    assert.equal(f.inRegistry() || f.attached(), false)
    f.db.mode = 'ok'
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 2)
    assert.equal(f.inRegistry() && f.captureReady(), true)
  },
  'sai quyền ở lần gắn đầu: từ chối, lần sau vẫn kiểm lại': async () => {
    const f = fixture()
    f.tab(11)
    f.db.mode = 'missing'
    for (let i = 0; i < 3; i += 1) assert.match(await f.register(11), /Không tìm thấy tài khoản Zalo/)
    assert.equal(f.takeReads(), 3)
    assert.equal(f.inRegistry() || f.attached(), false)
  },
  'lần gắn đầu hỏng giữa chừng (không bật được CDP): không bị coi là đã gắn': async () => {
    const f = fixture()
    const wc = f.tab(11)
    wc.state.commandError = 'Another debugger is already attached'
    assert.match(await f.register(11), /Không bật được capture/)
    assert.equal(f.inRegistry() || f.attached(), false)
    wc.state.commandError = null
    assert.equal(await f.register(11), 'ok')
    assert.equal(f.takeReads(), 2)
    assert.equal(f.captureReady(), true)
  },
  'tài khoản bị xoá / mất gói / đổi loại ở nơi khác: tab ở lại tới khi trang gỡ, gỡ xong thì sạch': async () => {
    for (const change of [f => { f.db.mode = 'missing' }, f => f.db.accounts.set(1, { ...f.account(1), isZaloShowWeb: false })]) {
      const { f } = await attachedFixture()
      change(f)
      assert.equal(await f.register(11), 'ok')
      assert.equal(f.takeReads(), 0)
      await f.unregister()
      assert.equal(f.inRegistry() || f.attached(), false)
      // Đã gỡ rồi mà còn một lượt vẽ lại thì phải kiểm lại và bị từ chối.
      assert.notEqual(await f.register(11), 'ok')
      assert.equal(f.takeReads(), 1)
      assert.equal(f.inRegistry() || f.attached(), false)
    }
  },
  'gỡ tab đúng lúc một lượt đăng ký lại đang dở: không sót CDP': async () => {
    const { f, wc } = await attachedFixture()
    f.db.delayMs = 30
    const pending = f.register(11)
    await new Promise(done => setTimeout(done, 5))
    await f.unregister()
    await pending
    assert.equal(f.attached(), false)
    assert.equal(wc.debugger.isAttached(), false)
  },
  'hai tài khoản độc lập: gắn tài khoản này không bỏ bước kiểm của tài khoản kia': async () => {
    const { f } = await attachedFixture()
    f.tab(21)
    assert.equal(await f.register(21, 2), 'ok')
    assert.equal(f.takeReads(), 1)
    // Tab của tài khoản 1 gửi nhầm dưới tài khoản 2: không được coi là đã gắn.
    assert.equal(await f.register(11, 2), 'ok')
    assert.equal(f.takeReads(), 1)
  },
  'tab Facebook: không đọc DB, không gắn CDP': async () => {
    const f = fixture()
    f.tab(31)
    for (let i = 0; i < 5; i += 1) assert.equal(await f.register(31, 3, 'facebook'), 'ok')
    assert.equal(f.takeReads(), 0)
    assert.equal(f.attached(3), false)
    assert.equal(f.inRegistry(3), true)
  },
  'đăng xuất / đổi loại lúc tab còn đang tải: lượt mở trang trống bị báo cắt thì mở lại, tab về trang trống rồi mới xoá phiên': async () => {
    const aborted = code => Object.assign(new Error(`${code} (-3) loading 'https://chat.zalo.me/'`), { errno: -3, code })
    const failed = Object.assign(new Error("ERR_FAILED (-2) loading 'about:blank'"), { errno: -2, code: 'ERR_FAILED' })
    for (const errors of [[aborted('')], [aborted('ERR_ABORTED')], [failed], [aborted(''), aborted('ERR_ABORTED')]]) {
      for (const kind of ['clearForLogout', 'clearForAccountTypeChange']) {
        const { f, wc } = await attachedFixture()
        wc.state.loadErrors = [...errors]
        await f.webRuntime[kind](1)
        assert.deepEqual(wc.state.loads, Array(errors.length + 1).fill('about:blank'))
        assert.deepEqual(wc.state.order, ['mở about:blank', 'xoá'])
        assert.equal(f.attached(), kind === 'clearForLogout')
      }
    }
  },
  'đăng xuất: mở lại trang trống chỉ sau khi ra khỏi sự kiện điều hướng (mở tại chỗ làm sập app)': async () => {
    const { f, wc } = await attachedFixture()
    wc.state.loadErrors = [Object.assign(new Error("ERR_ABORTED (-3) loading 'about:blank'"), { errno: -3, code: 'ERR_ABORTED' })]
    const logout = f.webRuntime.clearForLogout(1)
    for (let i = 0; i < 50; i += 1) await Promise.resolve()
    assert.equal(wc.state.loads.length, 1)
    await logout
    assert.equal(wc.state.loads.length, 2)
  },
  'đăng xuất / đổi loại: trang trống hỏng cả 3 lần thì báo lỗi, không xoá khi trang còn sống': async () => {
    for (const kind of ['clearForLogout', 'clearForAccountTypeChange']) {
      const { f, wc } = await attachedFixture()
      wc.state.loadErrors = Array.from({ length: 5 }, () => Object.assign(new Error(' (-3) loading'), { errno: -3, code: '' }))
      await assert.rejects(f.webRuntime[kind](1), /\(-3\) loading/)
      assert.equal(wc.state.loads.length, 3)
      assert.equal(wc.state.cleared, 0)
      assert.equal(f.attached(), true)
    }
  },
  'đăng xuất: tab bị đóng giữa lúc về trang trống thì báo lỗi ngay, không mở lại': async () => {
    const { f, wc } = await attachedFixture()
    wc.state.loadErrors = [Object.assign(new Error("ERR_FAILED (-2) loading 'about:blank'"), { errno: -2, code: 'ERR_FAILED' })]
    wc.state.loadGate = Promise.resolve().then(() => { wc.state.destroyed = true })
    await assert.rejects(f.webRuntime.clearForLogout(1), /ERR_FAILED/)
    assert.equal(wc.state.loads.length, 1)
    assert.equal(wc.state.cleared, 0)
  },
  'đăng xuất: không có tab thì vẫn xoá được dữ liệu phiên đã lưu': async () => {
    const f = fixture()
    const cleared = []
    f.electron.session.fromPartition = name => ({ clearStorageData: async () => { cleared.push(name) }, clearCache: async () => undefined })
    assert.equal(await f.webRuntime.clearForLogout(9), null)
    assert.deepEqual(cleared, ['persist:account_9'])
  },
  'đăng xuất: lượt mở trang đăng nhập bị lượt mở của trang Trình duyệt đè vẫn là đăng xuất xong': async () => {
    const f = fixture()
    // Electron 33: bị lượt khác đè thì errno -3; code trống (lượt trước bị cắt) hoặc ERR_ABORTED (lượt sau mở chồng lên).
    for (const code of ['', 'ERR_ABORTED']) {
      const opened = []
      const wc = {
        isDestroyed: () => false,
        loadURL: async url => {
          opened.push(url)
          throw Object.assign(new Error(`${code} (-3) loading 'https://chat.zalo.me/'`), { errno: -3, code, url })
        }
      }
      await f.webRuntime.loadLoginPage(wc)
      assert.deepEqual(opened, ['https://chat.zalo.me'])
    }
  },
  'đăng xuất: mở trang đăng nhập hỏng vì mạng, proxy hay lỗi khác thì vẫn báo lỗi': async () => {
    const f = fixture()
    const failures = [[-105, 'ERR_NAME_NOT_RESOLVED'], [-106, 'ERR_INTERNET_DISCONNECTED'], [-118, 'ERR_CONNECTION_TIMED_OUT'],
      [-130, 'ERR_PROXY_CONNECTION_FAILED'], [-2, 'ERR_FAILED'], [undefined, undefined]]
    for (const [errno, code] of failures) {
      const wc = { isDestroyed: () => false, loadURL: async () => { throw Object.assign(new Error(`${code} (${errno})`), { errno, code }) } }
      await assert.rejects(f.webRuntime.loadLoginPage(wc), new RegExp(`^Error: ${code} \\(${errno}\\)$`))
    }
  },
  'đăng xuất: không còn tab hoặc tab đã đóng thì không mở trang': async () => {
    const f = fixture()
    let opened = 0
    await f.webRuntime.loadLoginPage(null)
    await f.webRuntime.loadLoginPage({ isDestroyed: () => true, loadURL: async () => { opened += 1 } })
    assert.equal(opened, 0)
  },
  'đăng xuất: mở trang đăng nhập bình thường thì chờ mở xong': async () => {
    const f = fixture()
    let done = false
    await f.webRuntime.loadLoginPage({ isDestroyed: () => false, loadURL: async () => { await new Promise(next => setTimeout(next, 30)); done = true } })
    assert.equal(done, true)
  }
}

;(async () => {
  let failed = 0
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run()
      console.log(`PASS ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n     ${String(error.message).split('\n').slice(0, 6).join(' | ')}`)
    }
  }
  console.log(`\n${Object.keys(cases).length - failed}/${Object.keys(cases).length} đạt${ref ? ` (code của ${ref})` : ''}`)
  process.exit(failed ? 1 : 0)
})()

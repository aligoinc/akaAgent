// Đăng ký lại tab Zalo trình duyệt trên Electron thật (docs/ZALO_WEB_SESSION_RECOVERY.md, mục "Đăng ký lại tab").
// Code thật: trang Trình duyệt (BrowserPage + campaignStore), browserHandlers, WebviewRegistry, PageControllerRegistry, ZaloRuntimeService,
// ZaloWebRuntimeService; <webview>, webContents, CDP và cookie thật. Chỉ giả lượt đọc / ghi tài khoản và nội dung trang (https trả
// trang rỗng cục bộ, không chạm mạng, không DB). Có đăng xuất / đổi loại: hai lệnh đưa tab về about:blank rồi mới xoá dữ liệu, lượt
// đăng ký lại được trả lời quá sớm thì trang mở lại Zalo cắt ngang (ERR_ABORTED) và cookie phiên còn nguyên. Có cả trang mở chậm:
// trang Trình duyệt và lệnh đăng xuất cùng mở lại Zalo, hai lượt đè nhau.
//   node scripts/zalo-web-attach-electron-smoke.cjs                    # Linux không màn hình: ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a …
//   node scripts/zalo-web-attach-electron-smoke.cjs --ref <git ref>    # đối chứng: dựng từ nguyên cây mã của commit đó
'use strict'
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join, resolve } = require('node:path')
const { build } = require('esbuild')
const { _electron } = require('playwright')

const ROOT = resolve(__dirname, '..')
const MODULES = dirname(dirname(require.resolve('electron/package.json')))
const refIndex = process.argv.indexOf('--ref')
const ref = refIndex > 0 ? process.argv[refIndex + 1] : null
const ZALO_ACCOUNTS = 8
const LOG_LINES = 40

const MAIN = source => `
import { app, BrowserWindow, ipcMain, session, webContents } from 'electron'
import { ZaloRuntimeService } from '${source}/src/main/services/zaloRuntimeService'
import { WebviewRegistry } from '${source}/src/main/playwright/webviewController'
import { PageControllerRegistry } from '${source}/src/main/v2/runtime/pageController'
import { registerBrowserHandlers } from '${source}/src/main/ipc/handlers/browserHandlers'
const dir = process.env.SMOKE_DIR as string
app.setPath('userData', dir + '/userData')
const db = { reads: 0, mode: 'ok', qr: new Set<number>(), pageDelay: 0 }
let registers = 0
const supabase = {
  getAccountForZaloRuntime: async (id: number) => {
    db.reads += 1
    await new Promise(done => setTimeout(done, 60))
    if (db.mode === 'error') throw new Error('fetch failed')
    return { id, flatformType: 'zalo', isZaloShowWeb: !db.qr.has(id), isZaloServer: false, loginStatus: 'đã đăng nhập', status: 'chờ xử lý' }
  },
  clearAccountZaloSession: async (id: number) => {
    await new Promise(done => setTimeout(done, 60))
    return { id, loginStatus: 'chưa đăng nhập' }
  }
}
const zalo = new ZaloRuntimeService(supabase as any, async () => null, () => undefined, () => undefined)
const registry = new WebviewRegistry()
const pages = new PageControllerRegistry()
registerBrowserHandlers(registry, pages, {
  onRegister: async (accountId, wc, platform) => {
    registers += 1
    if (platform !== 'zalo') return
    await zalo.attachWebSession(accountId, wc)
  },
  onUnregister: accountId => { zalo.detachWebSession(accountId) }
})
ipcMain.handle('smoke:prepare', (_event, id: number) => {
  const part = session.fromPartition('persist:account_' + id)
  if (!part.protocol.isProtocolHandled('https'))
    part.protocol.handle('https', async request => {
      // Trang thật mở ra ngay rồi còn tải tiếp một lúc: lượt mở khác chen vào lúc đó thì Electron báo lượt đang tải bị cắt (-3).
      if (new URL(request.url).pathname === '/cham') await new Promise(done => setTimeout(done, db.pageDelay))
      const slow = db.pageDelay ? '<img src="/cham">' : ''
      return new Response('<!doctype html><title>tab</title>ok' + slow, { headers: { 'content-type': 'text/html' } })
    })
})
const entries = () => ((zalo as any).webRuntime.entries as Map<number, any>)
const partition = (id: number) => session.fromPartition('persist:account_' + id)
const authCookies = async (id: number) => (await partition(id).cookies.get({ url: 'https://chat.zalo.me/' })).filter(c => c.name === 'zpw_sek').length
// Chạy lệnh thật khi tab đang có cookie phiên: lệnh phải xong, cookie phải hết, tab không kẹt ở trang trống.
const clearSession = async (id: number, kind: string) => {
  await partition(id).cookies.set({ url: 'https://chat.zalo.me/', name: 'zpw_sek', value: 'phien-cu', secure: true, httpOnly: true, expirationDate: Date.now() / 1000 + 1e6 })
  const before = await authCookies(id)
  let error = null
  try {
    if (kind === 'logout') await zalo.logout(id)
    else await zalo.resetAccountTypeSession(id)
  } catch (failure: any) { error = String(failure && failure.message) }
  return { before, error, after: await authCookies(id) }
}
;(globalThis as any).smoke = {
  db, registry, zalo, entries,
  logout: (id: number) => clearSession(id, 'logout'), resetType: (id: number) => clearSession(id, 'type'),
  // Tải lại tab, trả lời lúc trang đã mở ra mà còn đang tải tiếp.
  reload: async (id: number) => {
    const wc = webContents.fromId(registry.getWebContentsId(id) as number) as any
    const opened = new Promise<void>(done => wc.once('did-navigate', () => done()))
    wc.reload()
    await opened
    return wc.isLoading()
  },
  url: (id: number) => { const wcId = registry.getWebContentsId(id); const wc = wcId ? webContents.fromId(wcId) : null; return wc && !wc.isDestroyed() ? wc.getURL() : null },
  take: () => { const out = { reads: db.reads, registers }; db.reads = 0; registers = 0; return out },
  state: (id: number) => ({
    registered: registry.isRegistered(id), page: !!pages.get(id), attached: entries().has(id),
    ready: entries().get(id)?.debuggerReady === true, wcId: registry.getWebContentsId(id) ?? null
  })
}
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: true, width: 1000, height: 700, webPreferences: {
    preload: dir + '/preload.cjs', sandbox: false, contextIsolation: true, nodeIntegration: false, webviewTag: true, backgroundThrottling: false } })
  win.loadFile(dir + '/index.html')
})
`

const PRELOAD = `
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('smokeApi', {
  prepareAccountBrowserSession: id => ipcRenderer.invoke('smoke:prepare', id),
  registerWebview: (id, wcId, platform) => ipcRenderer.invoke('webview:register', id, wcId, platform),
  unregisterWebview: id => ipcRenderer.invoke('webview:unregister', id),
  onCampaignBrowserPreview: () => () => undefined
})
`

const RENDERER = source => `
import { createRoot } from 'react-dom/client'
import BrowserPage from '${source}/src/renderer/src/pages/BrowserPage'
import { useCampaignStore } from '${source}/src/renderer/src/stores/campaignStore'
const w = window as any
w.electronAPI = new Proxy(w.smokeApi, { get: (target, key) => target[key] ?? (() => Promise.resolve(undefined)) })
const base = (id: number, extra: object) => ({ id, name: 'tab ' + id, isActive: true, isDelete: false, status: 'chờ xử lý', proxyId: null,
  isZaloShowWeb: false, isZaloServer: false, loginStatus: 'đã đăng nhập', ...extra })
const accounts = Array.from({ length: ${ZALO_ACCOUNTS} }, (_, i) => base(101 + i, { flatformType: 'zalo', isZaloShowWeb: true,
  loginStatus: i < 2 ? 'chưa đăng nhập' : 'đã đăng nhập' })).concat([base(201, { flatformType: 'facebook' })] as any)
useCampaignStore.setState({ accounts, loadAccounts: async () => undefined } as any)
w.page = {
  accounts, log: (message: string) => useCampaignStore.getState().addLog({ campaignId: 1, accountId: 103, type: 'info', message, timestamp: new Date().toISOString() } as any),
  setAccounts: (rows: any) => useCampaignStore.setState({ accounts: rows } as any)
}
createRoot(document.getElementById('root')!).render(<BrowserPage openRequest={null} onRequestHandled={() => undefined} />)
`

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'aka-zalo-web-attach-'))
  let app
  let failed = 0
  try {
    let source = ROOT
    if (ref) {
      source = join(dir, 'tree')
      mkdirSync(source)
      const archive = execFileSync('git', ['archive', ref, 'src', 'packages'], { cwd: ROOT, maxBuffer: 512 * 1024 * 1024 })
      execFileSync('tar', ['-x', '-C', source], { input: archive })
    }
    writeFileSync(join(dir, 'main.ts'), MAIN(source))
    writeFileSync(join(dir, 'renderer.tsx'), RENDERER(source))
    writeFileSync(join(dir, 'preload.cjs'), PRELOAD)
    writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><body><div id="root"></div><script src="renderer.js"></script></body>')
    const common = { bundle: true, nodePaths: [MODULES], logLevel: 'error' }
    await build({ ...common, entryPoints: [join(dir, 'main.ts')], outfile: join(dir, 'main.cjs'), platform: 'node', format: 'cjs', target: 'node20',
      external: ['electron', 'better-sqlite3', 'sharp'] })
    await build({ ...common, entryPoints: [join(dir, 'renderer.tsx')], outfile: join(dir, 'renderer.js'), platform: 'browser', format: 'iife', target: 'chrome120',
      jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"file:///smoke/x.tsx"' },
      loader: { '.png': 'dataurl', '.svg': 'dataurl', '.css': 'empty' } })

    const env = { ...process.env, SMOKE_DIR: dir }
    delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [join(dir, 'main.cjs')], cwd: dir, env })
    const page = await app.firstWindow()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', error => console.log('lỗi trang:', error.message))
    const smoke = (name, arg) => app.evaluate((_, [method, value]) => globalThis.smoke[method](value), [name, arg])
    const main = fn => app.evaluate(fn)
    const zaloIds = Array.from({ length: ZALO_ACCOUNTS }, (_, i) => 101 + i)
    const states = async () => Promise.all(zaloIds.map(id => smoke('state', id)))
    const until = async (check, label) => {
      for (let i = 0; i < 100; i += 1) { if (await check()) return; await page.waitForTimeout(100) }
      throw new Error(`quá giờ chờ: ${label}`)
    }
    const allReady = async () => (await states()).every(s => s.registered && s.page && s.attached && s.ready)
    const line = async (text = 'một dòng tiến trình') => { await page.evaluate(message => window.page.log(message), text); await page.waitForTimeout(700) }
    const step = async (name, run) => {
      try { await run(); console.log(`PASS ${name}`) }
      catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${String(error.message).split('\n').slice(0, 8).join(' | ')}`) }
    }

    await until(async () => (await allReady()) && (await smoke('state', 201)).registered, 'mọi tab mở xong')
    await page.waitForTimeout(1500)
    const opened = await smoke('take')
    console.log(`mở app: ${ZALO_ACCOUNTS} tab Zalo + 1 tab Facebook, ${opened.registers} lượt đăng ký, ${opened.reads} lượt đọc tài khoản`)

    await step('mở app: mỗi tab Zalo chỉ đọc tài khoản một lần', () => assert.equal(opened.reads, ZALO_ACCOUNTS))
    await step('một dòng tiến trình: trang vẫn đăng ký lại mọi tab nhưng 0 lượt đọc tài khoản', async () => {
      await line()
      const { reads, registers } = await smoke('take')
      assert.ok(registers >= ZALO_ACCOUNTS + 1, `chỉ có ${registers} lượt đăng ký lại`)
      assert.equal(reads, 0)
    })
    await step(`${LOG_LINES} dòng tiến trình liền nhau: 0 lượt đọc tài khoản, mọi tab còn gắn`, async () => {
      await page.evaluate(count => new Promise(done => {
        let sent = 0
        const timer = setInterval(() => { window.page.log('dòng ' + sent); sent += 1; if (sent >= count) { clearInterval(timer); done() } }, 60)
      }), LOG_LINES)
      await page.waitForTimeout(700)
      const { reads, registers } = await smoke('take')
      assert.ok(registers > ZALO_ACCOUNTS, `chỉ có ${registers} lượt đăng ký lại`)
      assert.equal(reads, 0)
      assert.equal(await allReady(), true)
    })
    await step('CDP bị ngắt: dòng tiến trình kế tiếp bật lại, 0 lượt đọc', async () => {
      await main(({ webContents }) => webContents.fromId(globalThis.smoke.state(104).wcId).debugger.detach())
      assert.equal((await smoke('state', 104)).ready, false)
      await line()
      assert.equal((await smoke('state', 104)).ready, true)
      assert.equal((await smoke('take')).reads, 0)
    })
    await step('tải lại trang trong tab: vẫn gắn, 0 lượt đọc', async () => {
      await main(({ webContents }) => webContents.fromId(globalThis.smoke.state(105).wcId).reload())
      await page.waitForTimeout(1200)
      const state = await smoke('state', 105)
      assert.equal(state.registered && state.ready, true)
      assert.equal((await smoke('take')).reads, 0)
    })
    await step('DB lỗi trong lúc chạy: mọi tab vẫn ở trong sổ', async () => {
      await main(() => { globalThis.smoke.db.mode = 'error' })
      await line()
      const after = await states()
      await main(() => { globalThis.smoke.db.mode = 'ok' })
      assert.deepEqual(after.map(s => s.registered), zaloIds.map(() => true))
      await line()
      await smoke('take')
    })
    await step('app xoá phiên Zalo giữa chừng: dòng tiến trình kế tiếp kiểm tài khoản rồi gắn lại hết', async () => {
      await main(() => { globalThis.smoke.zalo.clearAll() })
      assert.deepEqual((await states()).map(s => s.attached), zaloIds.map(() => false))
      await smoke('take')
      await line()
      await until(allReady, 'gắn lại sau khi xoá phiên')
      assert.equal((await smoke('take')).reads, ZALO_ACCOUNTS)
    })
    await step(`đăng xuất lần lượt ${ZALO_ACCOUNTS} tab: lệnh xong, hết cookie phiên, tab về trang Zalo và còn gắn`, async () => {
      const results = []
      for (const id of zaloIds) results.push(await smoke('logout', id))
      assert.deepEqual(results, zaloIds.map(() => ({ before: 1, error: null, after: 0 })))
      await line()
      await until(allReady, 'mọi tab còn gắn sau khi đăng xuất')
      for (const id of zaloIds) assert.match(String(await smoke('url', id)), /^https:\/\/chat\.zalo\.me/)
      assert.equal((await smoke('take')).reads > 0, true)
      await line()
      assert.equal((await smoke('take')).reads, 0)
    })
    await step('đăng xuất khi trang Zalo mở chậm như mạng thật, lượt mở của trang và của app đè nhau: lệnh vẫn xong, hết cookie, tab về trang Zalo và còn gắn', async () => {
      const ids = zaloIds.slice(0, 4)
      const results = []
      for (const delay of [250, 800]) {
        await app.evaluate((_, ms) => { globalThis.smoke.db.pageDelay = ms }, delay)
        for (const id of ids) results.push(await smoke('logout', id))
      }
      await main(() => { globalThis.smoke.db.pageDelay = 0 })
      assert.deepEqual(results, [...ids, ...ids].map(() => ({ before: 1, error: null, after: 0 })))
      await line()
      await until(allReady, 'mọi tab còn gắn sau khi đăng xuất')
      for (const id of ids) {
        await until(async () => /^https:\/\/chat\.zalo\.me/.test(String(await smoke('url', id))), 'tab về trang Zalo')
      }
      await smoke('take')
      await line()
      assert.equal((await smoke('take')).reads, 0)
    })
    await step('đăng xuất / đổi loại lúc tab còn đang tải, dòng tiến trình dồn dập: lệnh xong, hết cookie, app không sập, tab về trang Zalo và còn gắn', async () => {
      const ids = zaloIds.slice(0, 5)
      await app.evaluate((_, ms) => { globalThis.smoke.db.pageDelay = ms }, 600)
      await page.evaluate(() => { window.noise = setInterval(() => window.page.log('dòng tiến trình'), 60) })
      const results = []
      for (let round = 0; round < 5; round += 1) {
        for (const id of ids) {
          assert.equal(await smoke('reload', id), true, 'tab phải đang tải')
          results.push(await smoke(id === ids[4] ? 'resetType' : 'logout', id))
        }
      }
      await page.evaluate(() => clearInterval(window.noise))
      await main(() => { globalThis.smoke.db.pageDelay = 0 })
      assert.deepEqual(results, results.map(() => ({ before: 1, error: null, after: 0 })))
      await line()
      await until(allReady, 'mọi tab còn gắn')
      for (const id of ids) {
        await until(async () => /^https:\/\/chat\.zalo\.me/.test(String(await smoke('url', id))), 'tab về trang Zalo')
      }
      await smoke('take')
      await line()
      assert.equal((await smoke('take')).reads, 0)
    })
    await step('đổi một tài khoản sang Zalo QR: xoá phiên xong, hết cookie, trang gỡ tab, hết gắn', async () => {
      const reset = await smoke('resetType', 106)
      assert.deepEqual(reset, { before: 1, error: null, after: 0 })
      await main(() => { globalThis.smoke.db.qr.add(106) })
      await page.evaluate(() => window.page.setAccounts(window.page.accounts.map(row => (row.id === 106 ? { ...row, isZaloShowWeb: false } : row))))
      await until(async () => { const s = await smoke('state', 106); return !s.registered && !s.attached }, 'gỡ tab đã đổi loại')
      await line()
      const s = await smoke('state', 106)
      assert.equal(s.registered || s.attached, false)
      await smoke('take')
    })
    await step('xoá rồi thêm lại một tài khoản: tab mới, kiểm lại tài khoản đúng một lần', async () => {
      const before = (await smoke('state', 107)).wcId
      await page.evaluate(() => window.page.setAccounts(window.page.accounts.filter(row => row.id !== 107 && row.id !== 106)))
      await until(async () => { const s = await smoke('state', 107); return !s.registered && !s.attached }, 'gỡ tab đã xoá')
      await smoke('take')
      await page.evaluate(() => window.page.setAccounts(window.page.accounts.filter(row => row.id !== 106)))
      await until(async () => { const s = await smoke('state', 107); return s.registered && s.ready }, 'mở lại tab')
      await line()
      assert.notEqual((await smoke('state', 107)).wcId, before)
      assert.equal((await smoke('take')).reads, 1)
    })
  } finally {
    if (app) await app.close().catch(() => undefined)
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(failed ? `\n${failed} bước hỏng${ref ? ` (code của ${ref})` : ''}` : `\nđạt hết${ref ? ` (code của ${ref})` : ''}`)
  process.exit(failed ? 1 : 0)
}

main().catch(error => { console.error(error); process.exit(1) })

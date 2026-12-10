#!/usr/bin/env node
// Bài kiểm kiểm đăng nhập theo tab (src/main/services/websiteLoginTabCheck.ts) với tab / tài khoản / đồng hồ giả: tab chuyển trang thì kiểm sau
// 3 giây, gộp nhiều lần chuyển trang liền, mỗi tài khoản cách nhau ít nhất 20 giây (không bỏ lần chuyển trang trong khoảng đó), chỉ kiểm tài khoản
// theo trang đang chưa đăng nhập và không chạy chiến dịch, tab đăng ký lại không gắn hai lần, tắt tính năng thì không làm gì.
// Không ra mạng, không cần DB.   node scripts/listing-post/website-login-tab-smoke.cjs
// Chạy thêm với Electron để kiểm sự kiện của WebContents thật: node_modules/.bin/electron scripts/listing-post/website-login-tab-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { EventEmitter } = require('node:events')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1; console.log('PASS', name) } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.stack || error) }
}

function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'website-login-tab-'))
  const out = path.join(dir, 'bundle.cjs')
  buildSync({ entryPoints: [path.join(ROOT, 'src/main/services/websiteLoginTabCheck.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', external: ['electron'] })
  return require(out)
}
const M = load()

function account(id, extra = {}) {
  return { id, name: `TK ${id}`, flatformType: 'web', webSite: 'batdongsan', loginStatus: 'chưa đăng nhập', status: 'chờ xử lý', isActive: true, isDelete: false, ...extra }
}

/** Đồng hồ + hẹn giờ giả. */
function harness(accounts, opts = {}) {
  const h = { now: 0, timers: [], seq: 0, reads: [], checks: [], enabled: opts.enabled ?? true, accounts }
  h.check = new M.WebsiteLoginTabCheck({
    enabled: () => h.enabled,
    getAccount: async id => { h.reads.push(id); return h.accounts[id] ? { ...h.accounts[id] } : null },
    checkNow: async acc => {
      h.checks.push({ id: acc.id, at: h.now })
      if (opts.checkMs) await new Promise(resolve => h.timers.push({ id: ++h.seq, at: h.now + opts.checkMs, fn: resolve }))
      return { result: 'logged_in' }
    },
    now: () => h.now,
    setTimer: (fn, ms) => { const t = { id: ++h.seq, at: h.now + ms, fn }; h.timers.push(t); return t.id },
    clearTimer: id => { h.timers = h.timers.filter(t => t.id !== id) }
  })
  h.advance = async ms => {
    const end = h.now + ms
    for (;;) {
      h.timers.sort((a, b) => a.at - b.at)
      const next = h.timers[0]
      if (!next || next.at > end) break
      h.timers.shift()
      h.now = next.at
      next.fn()
      for (let i = 0; i < 5; i += 1) await Promise.resolve()
      await new Promise(resolve => setImmediate(resolve))
    }
    h.now = end
  }
  h.tab = () => { const tab = new EventEmitter(); tab.navigate = () => tab.emit('did-navigate', {}, 'https://x/'); tab.push = main => tab.emit('did-navigate-in-page', {}, 'https://x/#', main); return tab }
  return h
}

async function main() {
  await check('chuyển trang thì kiểm sau 3 giây, không kiểm trước đó', async () => {
    const h = harness({ 7: account(7) })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.navigate()
    await h.advance(2_900)
    assert.equal(h.checks.length, 0)
    await h.advance(200)
    assert.deepEqual(h.checks.map(c => c.id), [7])
    assert.equal(h.checks[0].at, 3_000)
  })

  await check('nhiều lần chuyển trang liền gộp thành một lần kiểm (3 giây sau lần cuối)', async () => {
    const h = harness({ 7: account(7) })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.navigate(); await h.advance(1_000); tab.navigate(); await h.advance(1_000); tab.push(true)
    await h.advance(10_000)
    assert.equal(h.checks.length, 1)
    assert.equal(h.checks[0].at, 5_000)
  })

  await check('chuyển trang trong 20 giây sau lần kiểm: hẹn lại tới hết 20 giây, không bỏ', async () => {
    const h = harness({ 7: account(7) })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.navigate(); await h.advance(3_000)
    assert.equal(h.checks.length, 1)
    await h.advance(2_000); tab.navigate()
    await h.advance(10_000)
    assert.equal(h.checks.length, 1)
    await h.advance(10_000)
    assert.equal(h.checks.length, 2)
    assert.equal(h.checks[1].at, 23_000)
  })

  await check('chuyển trang trong khung con (iframe) không tính', async () => {
    const h = harness({ 7: account(7) })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.push(false)
    await h.advance(30_000)
    assert.equal(h.checks.length, 0)
    assert.equal(h.reads.length, 0)
  })

  await check('đổi trang trong trang (pushState, Nhà Tốt) có tính', async () => {
    const h = harness({ 7: account(7, { webSite: 'nhatot' }) })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.push(true)
    await h.advance(3_000)
    assert.equal(h.checks.length, 1)
  })

  await check('tài khoản đã đăng nhập / đang chạy / Website chung / đã xoá / không còn: chỉ đọc, không kiểm', async () => {
    const h = harness({
      1: account(1, { loginStatus: 'đã đăng nhập' }),
      2: account(2, { status: 'đang chạy' }),
      3: account(3, { webSite: null }),
      4: account(4, { isDelete: true }),
      5: account(5, { isActive: false })
    })
    for (const id of [1, 2, 3, 4, 5, 6]) { const tab = h.tab(); h.check.attach(id, tab); tab.navigate() }
    await h.advance(5_000)
    assert.deepEqual(h.reads.sort(), [1, 2, 3, 4, 5, 6])
    assert.equal(h.checks.length, 0)
  })

  await check('checkpoint vẫn kiểm', async () => {
    const h = harness({ 7: account(7, { loginStatus: 'checkpoint' }) })
    const tab = h.tab(); h.check.attach(7, tab); tab.navigate()
    await h.advance(3_000)
    assert.equal(h.checks.length, 1)
  })

  await check('tab đăng ký lại nhiều lần chỉ gắn một lần', async () => {
    const h = harness({ 7: account(7) })
    const tab = h.tab()
    for (let i = 0; i < 20; i += 1) h.check.attach(7, tab)
    assert.equal(tab.listenerCount('did-navigate'), 1)
    assert.equal(tab.listenerCount('did-navigate-in-page'), 1)
    tab.navigate(); await h.advance(3_000)
    assert.equal(h.checks.length, 1)
  })

  await check('tab mới (tạo lại) của cùng tài khoản được gắn', async () => {
    const h = harness({ 7: account(7) })
    const a = h.tab(); h.check.attach(7, a)
    const b = h.tab(); h.check.attach(7, b)
    assert.equal(b.listenerCount('did-navigate'), 1)
  })

  await check('tắt tính năng (chưa bật đăng tin / đăng xuất): không đọc, không kiểm', async () => {
    const h = harness({ 7: account(7) }, { enabled: false })
    const tab = h.tab(); h.check.attach(7, tab); tab.navigate()
    await h.advance(30_000)
    assert.equal(h.reads.length + h.checks.length, 0)
    h.enabled = true; tab.navigate(); h.enabled = false
    await h.advance(30_000)
    assert.equal(h.reads.length + h.checks.length, 0)
  })

  await check('tab đóng (destroyed) / huỷ đăng ký: huỷ lượt đang hẹn', async () => {
    const h = harness({ 7: account(7), 8: account(8) })
    const a = h.tab(); h.check.attach(7, a); a.navigate(); a.emit('destroyed')
    const b = h.tab(); h.check.attach(8, b); b.navigate(); h.check.cancel(8)
    await h.advance(30_000)
    assert.equal(h.checks.length, 0)
  })

  await check('lượt kiểm chưa xong mà tab chuyển trang: kiểm lại sau khi xong, không chạy chồng', async () => {
    const h = harness({ 7: account(7) }, { checkMs: 25_000 })
    const tab = h.tab(); h.check.attach(7, tab)
    tab.navigate(); await h.advance(3_000)
    assert.equal(h.checks.length, 1)
    await h.advance(18_000); tab.navigate()
    await h.advance(5_000)
    assert.equal(h.checks.length, 1, 'không chạy chồng khi lượt trước còn chạy')
    await h.advance(30_000)
    assert.equal(h.checks.length, 2)
  })

  await check('hai tài khoản độc lập', async () => {
    const h = harness({ 7: account(7), 8: account(8, { webSite: 'muaban' }) })
    const a = h.tab(); h.check.attach(7, a)
    const b = h.tab(); h.check.attach(8, b)
    a.navigate(); b.navigate()
    await h.advance(3_000)
    assert.deepEqual(h.checks.map(c => c.id).sort(), [7, 8])
  })

  await check('lỗi đọc tài khoản / lỗi kiểm không làm hỏng lượt sau', async () => {
    const h = harness({ 7: account(7) })
    let n = 0
    const real = h.check.deps.getAccount
    h.check.deps.getAccount = async id => { n += 1; if (n === 1) throw new Error('fetch failed'); return real(id) }
    const tab = h.tab(); h.check.attach(7, tab)
    const warn = console.warn; console.warn = () => {}
    try {
      tab.navigate(); await h.advance(3_000)
      assert.equal(h.checks.length, 0)
      tab.navigate(); await h.advance(25_000)
      assert.equal(h.checks.length, 1)
    } finally { console.warn = warn }
  })

  if (process.versions.electron) await electronChecks()
  console.log(`\nwebsite login tab: ${pass} đạt, ${fail} hỏng`)
  if (process.versions.electron) require('electron').app.exit(fail ? 1 : 0)
  else process.exit(fail ? 1 : 0)
}

/** WebContents thật của Electron: sự kiện chuyển trang (tải trang, form đăng nhập POST rồi chuyển hướng, pushState, iframe) đúng tên / tham số. */
async function electronChecks() {
  const { app, BrowserWindow } = require('electron')
  await app.whenReady()
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/login') { res.writeHead(302, { location: '/home?logged=1' }); res.end(); return }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    if (req.url.startsWith('/frame')) { res.end('<p>frame</p>'); return }
    res.end(`<!doctype html><form id="f" method="post" action="/login"><input name="u"></form><iframe id="fr" src="/frame"></iframe>`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  const wc = win.webContents
  const reads = []
  const checks = []
  const tabCheck = new M.WebsiteLoginTabCheck({
    enabled: () => true,
    getAccount: async id => { reads.push(id); return account(id) },
    checkNow: async acc => { checks.push(acc.id) }
  })
  tabCheck.attach(9, wc)
  const settle = ms => new Promise(resolve => setTimeout(resolve, ms))
  await check('Electron: tải trang -> kiểm sau ~3 giây', async () => {
    await wc.loadURL(`${base}/`)
    await settle(1_000)
    assert.equal(checks.length, 0)
    await settle(2_800)
    assert.deepEqual(checks, [9])
  })
  await check('Electron: iframe chuyển trang không tính, form đăng nhập POST + chuyển hướng có tính (sau 20 giây kể từ lần trước)', async () => {
    await wc.executeJavaScript(`document.getElementById('fr').src = '/frame2'`)
    await settle(500)
    await wc.executeJavaScript(`history.pushState({}, '', '/after-push')`)
    await settle(200)
    await wc.executeJavaScript(`document.getElementById('f').submit()`)
    await settle(1_500)
    assert.match(wc.getURL(), /\/home\?logged=1$/)
    // Lần kiểm đầu lúc ~3,8 giây; chuyển trang ở ~6 giây nên hẹn tới ~23,8 giây.
    await settle(14_000)
    assert.equal(checks.length, 1)
    await settle(6_000)
    assert.deepEqual(checks, [9, 9])
  })
  win.destroy()
  server.close()
}

main().catch(error => { console.error(error); process.exit(1) })

#!/usr/bin/env electron
// Trang "Tin nhắn" có cả Facebook và TikTok (anh chốt 15/12/2026: chung một trang, tên theo gói), chạy FacebookMessagesPage thật
// trong Electron: webview thật, phân vùng riêng từng tài khoản, trang facebook.com/messages và tiktok.com/messages giả (không ra mạng).
// Kiểm: tài khoản nào hiện, webview mở đúng trang, UA (Facebook giả Chrome như tab Trình duyệt, TikTok giữ UA gốc), đếm chưa đọc
// từng nền tảng, nhãn nền tảng, Trợ lý aka chỉ nhận số Facebook.
//   node_modules/.bin/electron scripts/run-messages-page-electron-smoke.cjs   (MSG_PAGE_SHOTS=<thư mục> để chụp)
'use strict'
const { app, BrowserWindow, session } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const ROOT = path.resolve(__dirname, '..')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'msg-page-electron-')))
app.on('window-all-closed', () => {})

const FB_PAGE = `<!doctype html><html lang="vi"><body><div role="grid">
  <a href="/messages/t/1/"><span>Khách A</span><div>Tin nhắn chưa đọc:</div></a>
  <a href="/messages/e2ee/t/2/"><span>Khách B</span><div>Tin nhắn chưa đọc:</div></a>
  <a href="/messages/t/3/"><span>Khách C</span></a></div></body></html>`
const TT_PAGE = `<!doctype html><html lang="vi"><body><div data-e2e="dm-new-conversation-list" mode="2">
  <div data-e2e="dm-new-conversation-item"><p data-e2e="dm-new-conversation-nickname"><span>Khách T</span></p><div data-e2e="dm-new-conversation-unread">4</div></div>
  <div data-e2e="dm-new-conversation-item"><p data-e2e="dm-new-conversation-nickname"><span>Khách U</span></p></div></div></body></html>`

const seen = []
function fakeSite(partition) {
  session.fromPartition(partition).protocol.handle('https', request => {
    const url = new URL(request.url)
    seen.push({ partition, url: url.origin + url.pathname, ua: request.headers.get('user-agent') || '' })
    if (url.hostname === 'www.facebook.com' && url.pathname.startsWith('/messages')) return new Response(FB_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    if (url.hostname === 'www.tiktok.com' && url.pathname.startsWith('/messages')) return new Response(TT_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    return new Response('', { status: 404 })
  })
}

let passed = 0
const ok = name => { passed += 1; console.log(`PASS ${name}`) }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor(win, expr, ms = 15000) {
  const until = Date.now() + ms
  for (;;) {
    const value = await win.webContents.executeJavaScript(expr)
    if (value) return value
    if (Date.now() > until) throw new Error(`Chờ quá lâu: ${expr}`)
    await sleep(200)
  }
}

async function open(dir, query) {
  const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { webviewTag: true, contextIsolation: false } })
  await win.loadURL(`file://${path.join(dir, 'index.html')}${query}`)
  await waitFor(win, 'Boolean(window.pageSmoke)')
  return win
}

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msg-page-bundle-'))
  await esbuild.build({ entryPoints: [path.join(__dirname, 'messages-page-electron-smoke.tsx')], outdir: dir, bundle: true, platform: 'browser',
    format: 'iife', jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"file:///akaagent/smoke/x.tsx"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' }, logLevel: 'warning' })
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="messages-page-electron-smoke.css"><body><div id="root"></div><script src="messages-page-electron-smoke.js"></script></body></html>')
  for (const id of [101, 102, 103]) fakeSite(`persist:account_${id}`)
  const shots = process.env.MSG_PAGE_SHOTS || ''
  if (shots) fs.mkdirSync(shots, { recursive: true })
  try {
    // 1. Có cả Facebook lẫn TikTok.
    let win = await open(dir, '?facebook=1&tiktok=1')
    const rows = await waitFor(win, `(() => { const r = Array.from(document.querySelectorAll('.fb-messages-account-row')).map(n => n.innerText.replace(/\\s+/g, ' ').trim()); return r.length === 3 ? r : null })()`)
    assert.equal(rows.length, 3, 'tài khoản Zalo không hiện')
    assert.ok(rows[0].includes('fb LD') && rows[0].includes('Facebook'), rows[0])
    assert.ok(rows[1].includes('tt kjuenn') && rows[1].includes('TikTok'), rows[1])
    assert.ok(rows[2].includes('Chưa đăng nhập'), rows[2])
    ok('cả hai gói: 3 tài khoản (Facebook, TikTok, TikTok chưa đăng nhập), có nhãn nền tảng, không có Zalo')

    const counts = await waitFor(win, `(() => { const s = window.pageSmoke.summary(); const c = s && s.accounts.filter(a => a.state === 'counted'); return c && c.length === 2 ? s : null })()`, 20000)
    assert.equal(counts.total, 3)
    assert.deepEqual(counts.accounts.map(a => [a.id, a.state, a.unread]), [[101, 'counted', 2], [102, 'counted', 1], [103, 'logged_out', 0]])
    ok('đếm đoạn chat chưa đọc: Facebook 2 + TikTok 1 (ô số 4 tin vẫn là 1 đoạn chat) = 3, tài khoản chưa đăng nhập không mở webview')

    const webviews = await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('webview')).map(w => [w.getAttribute('partition'), w.getAttribute('src'), w.getAttribute('useragent')])`)
    assert.deepEqual(webviews.map(w => w.slice(0, 2)), [
      ['persist:account_101', 'https://www.facebook.com/messages/'],
      ['persist:account_102', 'https://www.tiktok.com/messages']
    ])
    assert.ok(/Chrome\/120/.test(webviews[0][2] || ''), 'Facebook giữ UA Chrome như tab Trình duyệt')
    assert.equal(webviews[1][2], null, 'TikTok không đặt UA')
    const ttUa = seen.find(r => r.partition === 'persist:account_102')
    assert.ok(ttUa && /Electron\//.test(ttUa.ua), 'webview TikTok gửi UA gốc của app')
    assert.equal(seen.some(r => r.partition === 'persist:account_103'), false)
    ok('webview: đúng trang + phân vùng từng tài khoản, UA Facebook giả Chrome, TikTok UA gốc')

    const reported = await win.webContents.executeJavaScript('window.pageSmoke.reported')
    const last = reported[reported.length - 1]
    assert.deepEqual(last, [{ accountId: 101, count: 2 }])
    ok('Trợ lý aka chỉ nhận số Facebook')

    await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.fb-messages-account-row'))[1].click()`)
    const toolbar = await waitFor(win, `(() => { const t = document.querySelector('.fb-messages-toolbar-name').innerText; return t.includes('tt kjuenn') ? t : null })()`)
    assert.ok(toolbar.includes('TikTok'))
    await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Chọn tài khoản')).click()`)
    const picker = await waitFor(win, `(() => { const d = document.querySelector('.fb-messages-picker'); return d ? d.innerText : null })()`)
    assert.ok(picker.includes('Chọn tài khoản hiện ở Tin nhắn'), picker)
    assert.ok(!picker.includes('Tin nhắn Facebook'), picker)
    assert.ok(picker.includes('mở trang tin nhắn chạy ngầm'), picker)
    if (shots) fs.writeFileSync(path.join(shots, 'both-picker.png'), (await win.webContents.capturePage()).toPNG())
    ok('chọn tài khoản TikTok: thanh trên có nhãn; hộp chọn tên "Tin nhắn", câu "trang tin nhắn"')
    assert.deepEqual(await win.webContents.executeJavaScript('window.pageSmoke.errors'), [])
    win.destroy()

    // 2. Chỉ Facebook: như trước (không có TikTok, không nhãn, câu Messenger).
    win = await open(dir, '?facebook=1&tiktok=0')
    const fbRows = await waitFor(win, `(() => { const r = Array.from(document.querySelectorAll('.fb-messages-account-row')).map(n => n.innerText); return r.length ? r : null })()`)
    assert.equal(fbRows.length, 1)
    assert.equal(await win.webContents.executeJavaScript(`document.querySelectorAll('.fb-messages-platform').length`), 0)
    await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Chọn tài khoản')).click()`)
    const fbPicker = await waitFor(win, `(() => { const d = document.querySelector('.fb-messages-picker'); return d ? d.innerText : null })()`)
    assert.ok(fbPicker.includes('Chọn tài khoản hiện ở Tin nhắn Facebook') && fbPicker.includes('mở Messenger chạy ngầm'), fbPicker)
    ok('chỉ Facebook: giữ nguyên như trước')
    win.destroy()

    // 3. Chỉ TikTok.
    win = await open(dir, '?facebook=0&tiktok=1')
    const ttRows = await waitFor(win, `(() => { const r = Array.from(document.querySelectorAll('.fb-messages-account-row')).map(n => n.innerText); return r.length === 2 ? r : null })()`)
    assert.ok(ttRows.every(r => r.includes('tt ')))
    assert.equal(await win.webContents.executeJavaScript(`document.querySelectorAll('.fb-messages-platform').length`), 0)
    await waitFor(win, `(() => { const s = window.pageSmoke.summary(); return s && s.total === 1 })()`, 20000)
    if (shots) fs.writeFileSync(path.join(shots, 'tiktok-only.png'), (await win.webContents.capturePage()).toPNG())
    ok('chỉ TikTok: 2 tài khoản TikTok, đếm 1 đoạn chat')
    win.destroy()
  } catch (error) {
    console.error('FAIL', error)
    process.exitCode = 1
  }
  console.log(`\n${passed} nhóm đạt`)
  fs.rmSync(dir, { recursive: true, force: true })
  app.exit(process.exitCode || 0)
})

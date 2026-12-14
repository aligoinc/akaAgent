/* Kiểm đăng nhập tài khoản TikTok (src/main/services/tiktokLoginCheck.ts): cookie phiên + gỡ "checkpoint" chỉ khi trang hết captcha.
 * Chạy: node scripts/tiktok/login-check-smoke.cjs   (phần đọc trang chạy trên Chrome, đặt TIKTOK_CHROME nếu Chrome ở chỗ khác)
 */
const path = require('path')
const os = require('os')
const fs = require('fs')
const assert = require('assert/strict')
const root = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-login-')), 'm.cjs')
esbuild.buildSync({ entryPoints: [path.join(root, 'src/main/services/tiktokLoginCheck.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' })
const { TiktokLoginCheck, tiktokChallengeScript } = require(out)

const ON = 'đã đăng nhập'; const OFF = 'chưa đăng nhập'; const CP = 'checkpoint'
let passed = 0
const ok = name => { passed += 1; console.log('PASS', name) }

function make({ status, cookie = 'x', expired = false, challenge = 'unknown', running = false, cookieError = false, challengeError = false }) {
  const account = { id: 7, flatformType: 'tiktok', loginStatus: status, status: running ? 'đang chạy' : 'chờ xử lý' }
  const writes = []; let reads = 0; let timer = null
  const check = new TiktokLoginCheck({
    enabled: () => true,
    getAccount: async () => account,
    cookies: () => ({ get: async () => { if (cookieError) throw new Error('x'); return cookie ? [{ value: cookie, expirationDate: expired ? 1 : 4e9 }] : [] } }),
    readChallenge: async () => { reads += 1; if (challengeError) throw new Error('x'); return challenge },
    setLoginStatus: async (_a, next) => { writes.push(next); account.loginStatus = next },
    now: () => 1e12, setTimer: fn => { timer = fn; return 1 }, clearTimer: () => { timer = null }
  })
  return { check, account, writes, reads: () => reads, fire: async () => { const fn = timer; timer = null; fn(); await new Promise(r => setTimeout(r, 5)) } }
}

async function unit() {
  const cases = [
    ['chưa đăng nhập, có cookie → lên, không đọc trang', { status: OFF }, 'logged_in', [ON], 0],
    ['đã đăng nhập, có cookie → giữ', { status: ON }, 'logged_in', [], 0],
    ['đã đăng nhập, mất cookie → hạ', { status: ON, cookie: '' }, 'logged_out', [OFF], 0],
    ['cookie hết hạn → hạ', { status: ON, expired: true }, 'logged_out', [OFF], 0],
    ['mất cookie lúc đang chạy → giữ', { status: ON, cookie: '', running: true }, 'logged_out', [], 0],
    ['checkpoint, trang hết captcha → lên', { status: CP, challenge: 'clear' }, 'logged_in', [ON], 1],
    ['checkpoint, trang còn captcha → giữ', { status: CP, challenge: 'challenge' }, 'challenge', [], 1],
    ['checkpoint, chưa mở tab / trang chưa tải xong → giữ', { status: CP, challenge: 'unknown' }, 'challenge', [], 1],
    ['checkpoint, đọc trang lỗi → giữ', { status: CP, challengeError: true }, 'challenge', [], 1],
    ['checkpoint, mất cookie → hạ chưa đăng nhập', { status: CP, cookie: '' }, 'logged_out', [OFF], 0],
    ['đọc cookie lỗi → không đổi', { status: ON, cookieError: true }, 'unknown', [], 0]
  ]
  for (const [name, opts, result, writes, reads] of cases) {
    const t = make(opts)
    assert.deepEqual((await t.check.checkNow(t.account)).result, result, name)
    assert.deepEqual(t.writes, writes, name); assert.equal(t.reads(), reads, name)
    ok(name)
  }
  // Tab của tài khoản checkpoint chuyển trang mà còn captcha: không được gỡ (lỗi cũ: cookie còn là gỡ ngay).
  const t = make({ status: CP, challenge: 'challenge' })
  const handlers = {}
  t.check.attach(7, { on: (event, fn) => { handlers[event] = fn }, once: () => {} })
  handlers['did-navigate'](); await t.fire()
  assert.deepEqual(t.writes, []); assert.equal(t.account.loginStatus, CP)
  ok('tab chuyển trang khi còn captcha: giữ checkpoint')
}

async function page() {
  let chromium
  try { ({ chromium } = require('playwright')) } catch { ({ chromium } = require('playwright-core')) }
  const executablePath = process.env.TIKTOK_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    const context = await browser.newContext()
    let html = ''
    await context.route('**/*', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
    const p = await context.newPage()
    const { ELEMENTS } = (() => { try { return require('../build-v758-sql.cjs') } catch { return {} } })()
    const xpath = (ELEMENTS || []).find?.(item => item.name === 'tiktok_captcha')?.xpath
      || fs.readFileSync(path.join(root, 'scripts/build-v758-sql.cjs'), 'utf8').match(/name: 'tiktok_captcha', xpath: `([^`]+)`/)[1]
    const script = tiktokChallengeScript(xpath)
    const data = user => `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.app-context': { user } } })}</script>`
    const logged = data({ uniqueId: 'shop' })
    const read = async (url, body) => { html = `<!doctype html><html><head><title>TikTok</title></head><body>${body}</body></html>`; await p.goto(url); return p.evaluate(script) }
    const cases = [
      ['trang thường đang đăng nhập → clear', 'https://www.tiktok.com/foryou', logged, 'clear'],
      ['khung captcha hiện → challenge', 'https://www.tiktok.com/@a', `${logged}<div id="captcha-verify-container-main-page" style="width:300px;height:200px">x</div>`, 'challenge'],
      ['khung captcha ẩn → clear', 'https://www.tiktok.com/@a', `${logged}<div id="captcha-verify-container-main-page" style="display:none;width:300px;height:200px">x</div>`, 'clear'],
      ['trang trắng lúc TikTok chặn tạm → unknown', 'https://www.tiktok.com/@a', '', 'unknown'],
      ['trang chưa đăng nhập → unknown', 'https://www.tiktok.com/', data({}), 'unknown'],
      ['trang khác tên miền → unknown', 'https://www.tiktok.com.example.net/', logged, 'unknown'],
      ['tên miền gần giống → unknown', 'https://faketiktok.com/', logged, 'unknown']
    ]
    for (const [name, url, body, expected] of cases) { assert.equal(await read(url, body), expected, name); ok(name) }
  } finally { await browser.close() }
}

unit().then(page).then(() => console.log(`Tổng: ${passed} đạt`)).catch(error => { console.error('FAIL', error); process.exit(1) })

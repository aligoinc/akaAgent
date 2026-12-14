#!/usr/bin/env node
// Bài kiểm vòng kiểm đăng nhập tài khoản Website đăng tin (src/main/services/websiteLoginWatcher.ts) với tài khoản / trang giả: chọn tài khoản,
// nhịp kiểm, hai lần liền mới hạ "chưa đăng nhập", nâng lại ngay khi đã đăng nhập, bỏ qua tài khoản đang chạy, kiểm ngay khi khách bấm; và
// script kiểm đăng nhập (listingLoginScript) của Batdongsan / Nhà Tốt / Mua Bán với trang + API giả (Cafeland / Guland / Alonhadat: bài
// Electron review-page-electron-smoke.cjs). Không ra mạng, không cần DB.   node scripts/listing-post/website-login-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.stack || error) }
}

function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'website-login-'))
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/main/services/websiteLoginWatcher.ts'))}
export { listingLoginScript } from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingReviewPage.ts'))}
export { websiteLoginCheckText } from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPostReview.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', external: ['electron'] })
  return require(out)
}

const M = load()
const MIN = 60_000

function account(id, extra = {}) {
  return { id, name: `TK ${id}`, flatformType: 'web', webSite: 'batdongsan', loginStatus: 'đã đăng nhập', status: 'chờ xử lý', isActive: true, isDelete: false, ...extra }
}

/** Vòng kiểm với tài khoản giả: reads[id] là danh sách kết quả lần lượt của trang (hết thì lặp kết quả cuối). */
function harness(accounts, reads) {
  const h = { now: 0, opened: [], closed: 0, set: [], accounts, reads, used: {} }
  h.watcher = new M.WebsiteLoginWatcher({
    enabled: () => true,
    canStartWork: () => true,
    listAccounts: async () => h.accounts.map(a => ({ ...a })),
    openPage: async (acc, site) => {
      h.opened.push(`${acc.id}:${site}`)
      if (h.reads[acc.id] === 'throw') throw new Error('không mở được trang quản lý tin')
      return {
        checkLogin: async () => {
          const list = h.reads[acc.id] || [{ loggedIn: true }]
          const i = Math.min(h.used[acc.id] || 0, list.length - 1)
          h.used[acc.id] = (h.used[acc.id] || 0) + 1
          return list[i]
        },
        close: () => { h.closed += 1 }
      }
    },
    setLoginStatus: async (acc, status) => {
      h.set.push(`${acc.id}:${status}`)
      const real = h.accounts.find(a => a.id === acc.id)
      if (real) real.loginStatus = status
    },
    now: () => h.now
  })
  h.tick = async (ms = MIN) => { h.now += ms; await h.watcher.runOnce() }
  return h
}

async function main() {
  await check('chỉ kiểm tài khoản Website có trang đăng tin, đang bật; tối đa 3 tài khoản mỗi lượt, lượt sau kiểm phần còn lại', async () => {
    const h = harness([
      account(1), account(2, { webSite: 'nhatot' }), account(3, { webSite: 'muaban' }), account(4, { webSite: 'guland' }),
      account(5, { webSite: null }), account(6, { flatformType: 'facebook', webSite: null }), account(7, { isActive: false }),
      account(8, { webSite: 'khong-co' })
    ], {})
    await h.tick()
    assert.deepEqual(h.opened, ['1:batdongsan', '2:nhatot', '3:muaban'])
    await h.tick()
    assert.deepEqual(h.opened.slice(3), ['4:guland'])
    assert.equal(h.closed, 4)
    assert.deepEqual(h.set, [])
  })
  await check('đã đăng nhập: không kiểm lại trước 30 phút', async () => {
    const h = harness([account(1)], {})
    await h.tick()
    for (let i = 0; i < 28; i++) await h.tick()
    assert.equal(h.opened.length, 1)
    await h.tick(2 * MIN)
    assert.equal(h.opened.length, 2)
  })
  await check('trang đòi đăng nhập hai lần liền mới hạ "chưa đăng nhập" (lần hai kiểm ngay lượt sau)', async () => {
    const h = harness([account(1)], { 1: [{ loginRequired: true }] })
    await h.tick()
    assert.deepEqual(h.set, [])
    await h.tick()
    assert.deepEqual(h.set, ['1:chưa đăng nhập'])
    assert.equal(h.opened.length, 2)
  })
  await check('đòi đăng nhập rồi trang lỗi / đòi xác minh: không hạ, đếm lại từ đầu', async () => {
    const h = harness([account(1)], { 1: [{ loginRequired: true }, { pending: true, challenge: true }, { loginRequired: true }, { loggedIn: true }] })
    await h.tick()
    await h.tick()
    assert.equal(h.opened.length, 2)
    await h.tick(30 * MIN)
    assert.deepEqual(h.set, [])
    await h.tick()
    assert.deepEqual(h.set, [])
  })
  await check('không mở được trang: không đổi trạng thái, cửa sổ không bị giữ', async () => {
    const h = harness([account(1)], { 1: 'throw' })
    await h.tick()
    await h.tick(30 * MIN)
    assert.deepEqual(h.set, [])
    assert.equal(h.opened.length, 2)
  })
  await check('chưa đăng nhập: kiểm lại 5 phút một lần, thấy đã đăng nhập thì nâng ngay', async () => {
    const h = harness([account(1, { loginStatus: 'chưa đăng nhập' })], { 1: [{ loginRequired: true }, { loginRequired: true }, { loggedIn: true }] })
    await h.tick()
    await h.tick()
    assert.equal(h.opened.length, 2)
    for (let i = 0; i < 4; i++) await h.tick()
    assert.equal(h.opened.length, 2)
    await h.tick()
    assert.equal(h.opened.length, 3)
    assert.deepEqual(h.set, ['1:đã đăng nhập'])
  })
  await check('tài khoản đang chạy chiến dịch: bỏ qua', async () => {
    const h = harness([account(1, { status: 'đang chạy' })], { 1: [{ loginRequired: true }] })
    await h.tick()
    await h.tick()
    assert.deepEqual(h.opened, [])
  })
  await check('khách bấm Kiểm tra đăng nhập: đổi trạng thái ngay theo một lần kiểm', async () => {
    const h = harness([account(1)], { 1: [{ loginRequired: true }, { loggedIn: true }, { pending: true, challenge: true }, { error: 'x' }] })
    assert.deepEqual(await h.watcher.checkNow(h.accounts[0]), { result: 'logged_out', site: 'batdongsan' })
    assert.deepEqual(h.set, ['1:chưa đăng nhập'])
    assert.deepEqual(await h.watcher.checkNow(h.accounts[0]), { result: 'logged_in', site: 'batdongsan' })
    assert.deepEqual(h.set, ['1:chưa đăng nhập', '1:đã đăng nhập'])
    assert.equal((await h.watcher.checkNow(h.accounts[0])).result, 'challenge')
    assert.equal((await h.watcher.checkNow(h.accounts[0])).result, 'unknown')
    assert.equal(h.set.length, 2)
    assert.deepEqual(await h.watcher.checkNow(account(5, { webSite: null })), { result: 'unknown', site: null })
    assert.equal(h.closed, 4)
  })
  await check('lượt kế: 5 phút khi mọi tài khoản đã kiểm, 1 phút khi còn tài khoản chờ kiểm hoặc chờ xác nhận đăng xuất', async () => {
    const h = harness([account(1), account(2), account(3), account(4)], { 4: [{ loginRequired: true }] })
    h.now += MIN
    assert.equal(await h.watcher.runOnce(), MIN)
    h.now += MIN
    assert.equal(await h.watcher.runOnce(), MIN)
    h.now += MIN
    assert.equal(await h.watcher.runOnce(), 5 * MIN)
    assert.deepEqual(h.set, ['4:chưa đăng nhập'])
    const empty = harness([], {})
    assert.equal(await empty.watcher.runOnce(), 5 * MIN)
  })
  await check('tắt tính năng thì sync() dừng, không kiểm', async () => {
    let enabled = false
    let listed = 0
    const w = new M.WebsiteLoginWatcher({ enabled: () => enabled, canStartWork: () => true, listAccounts: async () => { listed += 1; return [] },
      openPage: async () => { throw new Error('x') }, setLoginStatus: async () => {} })
    w.sync()
    w.stop()
    assert.equal(listed, 0)
    enabled = true
    w.sync()
    w.stop()
  })

  // Script kiểm đăng nhập (chạy trong trang thật bằng executeJavaScript): Batdongsan / Nhà Tốt / Mua Bán với trang + API giả.
  async function runScript(site, env) {
    const fetched = []
    const g = {
      document: {
        title: env.title || 'Quản lý tin', readyState: 'complete', body: {}, cookie: env.cookie || '',
        querySelector: () => null, querySelectorAll: () => [], documentElement: { innerHTML: env.html || '' }
      },
      location: { href: env.href || 'https://example.test/', pathname: env.pathname || '/', protocol: env.protocol || 'https:' },
      localStorage: { getItem: key => (env.storage || {})[key] ?? null },
      fetch: async (url, init = {}) => {
        fetched.push({ url, init })
        const reply = await env.fetch(url, init)
        return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, url, json: async () => reply.body, text: async () => String(reply.body ?? '') }
      },
      URL, JSON, Date, Number, String, Array, Object, Promise, encodeURIComponent, decodeURIComponent, RegExp
    }
    const result = await new Function('env', `with (env) { return ${M.listingLoginScript(site)} }`)(g)
    return { result, fetched }
  }

  await check('script Batdongsan: API trả 200 là đã đăng nhập, 401 / 403 là chưa, lỗi khác báo lỗi', async () => {
    const ok = await runScript('batdongsan', { fetch: async () => ({ status: 200, body: { Result: [] } }) })
    assert.deepEqual(ok.result, { loggedIn: true })
    assert.equal(JSON.parse(ok.fetched[0].init.body).pageSize, 1)
    assert.deepEqual((await runScript('batdongsan', { fetch: async () => ({ status: 401 }) })).result, { loginRequired: true })
    assert.deepEqual((await runScript('batdongsan', { fetch: async () => ({ status: 403 }) })).result, { loginRequired: true })
    assert.match((await runScript('batdongsan', { fetch: async () => ({ status: 502 }) })).result.error, /HTTP 502/)
  })
  await check('script Nhà Tốt: không có privateToken là chưa đăng nhập (không gọi API), token hết hạn (401) cũng vậy', async () => {
    const none = await runScript('nhatot', { fetch: async () => { throw new Error('không được gọi') } })
    assert.deepEqual(none.result, { loginRequired: true })
    const ok = await runScript('nhatot', { cookie: 'privateToken=abc', fetch: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer abc')
      return { status: 200, body: {} }
    } })
    assert.deepEqual(ok.result, { loggedIn: true })
    assert.deepEqual((await runScript('nhatot', { cookie: 'privateToken=abc', fetch: async () => ({ status: 401 }) })).result, { loginRequired: true })
  })
  await check('script Mua Bán: token trong localStorage, API 401 là chưa đăng nhập', async () => {
    assert.deepEqual((await runScript('muaban', { fetch: async () => { throw new Error('không được gọi') } })).result, { loginRequired: true })
    assert.deepEqual((await runScript('muaban', { storage: { token: JSON.stringify('t') }, fetch: async () => ({ status: 200, body: {} }) })).result, { loggedIn: true })
    assert.deepEqual((await runScript('muaban', { storage: { token: 't' }, fetch: async () => ({ status: 401 }) })).result, { loginRequired: true })
  })
  await check('script: trang chưa tải / đang đòi xác minh thì chưa kết luận', async () => {
    const blank = await runScript('batdongsan', { protocol: 'about:', fetch: async () => ({ status: 200 }) })
    assert.deepEqual(blank.result, { pending: true })
    const cf = await runScript('batdongsan', { title: 'Just a moment...', fetch: async () => ({ status: 200 }) })
    assert.deepEqual(cf.result, { pending: true, challenge: true })
    assert.equal(blank.fetched.length + cf.fetched.length, 0)
  })
  await check('câu cho khách khi bấm Kiểm tra đăng nhập', async () => {
    assert.equal(M.websiteLoginCheckText('TK A', 'Batdongsan', 'logged_in'), '✅ TK A: Đã đăng nhập Batdongsan')
    for (const r of ['logged_out', 'challenge', 'unknown']) assert.match(M.websiteLoginCheckText('TK A', 'Nhà Tốt', r), /^❌ TK A: /)
  })

  console.log(`listing-post website login: ${pass} đạt, ${fail} hỏng`)
  process.exitCode = fail ? 1 : 0
}

main().catch(error => { console.error(error); process.exitCode = 1 })

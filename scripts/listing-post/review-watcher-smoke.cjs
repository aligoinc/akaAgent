#!/usr/bin/env node
// Bài kiểm bộ theo dõi trạng thái duyệt tin (đợt 3): src/main/services/listingReviewWatcher.ts với DB / trang giả (lịch đọc lại, gom theo
// tài khoản, lỗi đọc, "không thấy tin" chỉ ghi từ lần đọc thứ ba, dòng lịch sử khi trạng thái đổi, dừng khi lỗi không tạm thời) và script đọc
// trang src/main/services/listingReviewPage.ts cho Batdongsan / Nhà Tốt / Mua Bán với trang + API giả (Cafeland / Guland cần DOMParser: bài
// Electron). Không ra mạng, không cần DB.   node scripts/listing-post/review-watcher-smoke.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
let pass = 0
let fail = 0
async function check(name, fn) {
  try { await fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.stack || error) }
}

function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-review-watcher-'))
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingReviewWatcher.ts'))}
export * from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingReviewPage.ts'))}
export * as review from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPostReview.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error', external: ['electron'] })
  const original = Module._load
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { BrowserWindow: class { constructor() { throw new Error('không mở cửa sổ trong bài kiểm') } } }
    return original.call(this, request, ...rest)
  }
  try { return require(out) } finally { Module._load = original }
}

const M = load()

function row(id, extra = {}) {
  return { id, accountId: 7, campaignId: 70, listingPostId: 41, site: 'nhatot', listingId: String(1000 + id), title: 'Tin ' + id, link: null,
    status: 'pending', siteStatus: null, reason: null, checkCount: 0, postedAt: '2026-12-09T01:00:00Z', checkedAt: null, nextCheckAt: null, ...extra }
}

function harness(opts = {}) {
  const saved = []
  const logs = []
  const opened = []
  const closed = []
  const rows = opts.rows || [row(1)]
  const now = Date.parse('2026-12-09T03:00:00Z')
  const deps = {
    enabled: () => opts.enabled !== false,
    canStartWork: () => true,
    due: async () => {
      if (opts.dueError) throw opts.dueError
      return { items: rows, nextAt: opts.nextAt === undefined ? null : opts.nextAt }
    },
    save: async (id, result) => {
      saved.push({ id, ...result })
      const before = rows.find(r => r.id === id)
      if ('error' in result) return { changed: false, previous: before.status, item: { ...before, checkCount: before.checkCount + 1 } }
      const item = { ...before, status: result.status, siteStatus: result.siteStatus ?? null, reason: result.reason ?? null, link: result.link ?? before.link }
      return { changed: before.status !== result.status, previous: before.status, item }
    },
    log: async (campaignId, text) => { logs.push({ campaignId, text }) },
    getAccount: async id => opts.account === null ? null : { id, name: 'tk', flatformType: opts.platform || 'web', proxyId: null },
    openPage: async (account, site) => {
      opened.push({ accountId: account.id, site })
      if (opts.openError) throw new Error(opts.openError)
      return {
        read: async listingId => {
          const reply = opts.reads && opts.reads[listingId]
          if (reply instanceof Error) throw reply
          return reply || { found: true, status: 'shown', siteStatus: 'Đang hiển thị', link: `https://www.nhatot.com/${listingId}.htm` }
        },
        close: () => closed.push({ accountId: account.id, site })
      }
    },
    isFatal: error => error && error.fatal === true,
    now: () => now
  }
  return { deps, saved, logs, opened, closed, now, watcher: new M.ListingReviewWatcher(deps) }
}

async function main() {
  await check('đọc được trạng thái: lưu, ghi một dòng lịch sử khi trạng thái đổi', async () => {
    const h = harness({ rows: [row(1), row(2, { status: 'shown' })] })
    await h.watcher.runOnce()
    assert.deepEqual(h.saved.map(s => [s.id, s.status]), [[1, 'shown'], [2, 'shown']])
    assert.equal(h.logs.length, 1)
    assert.equal(h.logs[0].campaignId, 70)
    assert.equal(h.logs[0].text, '✅ Nhà Tốt đã duyệt tin 1001, tin đang hiển thị: https://www.nhatot.com/1001.htm')
    // Một tài khoản, một trang: mở trang quản lý tin một lần, đóng lại sau khi đọc.
    assert.deepEqual(h.opened, [{ accountId: 7, site: 'nhatot' }])
    assert.deepEqual(h.closed, h.opened)
  })
  await check('tin bị từ chối: dòng lịch sử có lý do của trang', async () => {
    const h = harness({ reads: { 1001: { found: true, status: 'rejected', siteStatus: 'Bị từ chối', reason: 'Ảnh không đúng thực tế' } } })
    await h.watcher.runOnce()
    assert.equal(h.logs[0].text, '❌ Nhà Tốt không duyệt tin 1001. Lý do: Ảnh không đúng thực tế')
  })
  await check('nhiều tài khoản: mỗi tài khoản một cửa sổ', async () => {
    const h = harness({ rows: [row(1), row(2, { accountId: 8, site: 'muaban' }), row(3)] })
    await h.watcher.runOnce()
    assert.deepEqual(h.opened, [{ accountId: 7, site: 'nhatot' }, { accountId: 8, site: 'muaban' }])
    assert.equal(h.saved.length, 3)
  })
  await check('chưa đăng nhập / Cloudflare / trang chưa tải xong / lỗi đọc: lưu lỗi, không ghi lịch sử', async () => {
    const h = harness({ rows: [row(1), row(2), row(3), row(4)], reads: {
      1001: { loginRequired: true }, 1002: { pending: true, challenge: true }, 1003: { pending: true }, 1004: new Error('Nhà Tốt trả lỗi HTTP 500')
    } })
    await h.watcher.runOnce()
    assert.deepEqual(h.saved.map(s => s.error), ['Tài khoản chưa đăng nhập Nhà Tốt', 'Nhà Tốt đang đòi xác minh (Cloudflare)',
      'Trang quản lý tin của Nhà Tốt chưa tải xong', 'Nhà Tốt trả lỗi HTTP 500'])
    assert.equal(h.logs.length, 0)
  })
  await check('không thấy tin: hai lần đầu là lỗi (trang chưa kịp liệt kê), từ lần thứ ba mới ghi "không thấy tin"', async () => {
    const reads = { 1001: { found: false, status: 'missing' }, 1002: { found: false, status: 'missing' } }
    const h = harness({ rows: [row(1, { checkCount: 1 }), row(2, { checkCount: 2 })], reads })
    await h.watcher.runOnce()
    assert.deepEqual(h.saved.map(s => s.error || s.status), ['Chưa thấy tin trong trang quản lý tin', 'missing'])
    assert.equal(h.logs.length, 1)
    assert.match(h.logs[0].text, /^⚠️ Không thấy tin 1002 trong trang quản lý tin của Nhà Tốt$/)
  })
  await check('tài khoản không đọc được / không phải Website: lưu lỗi, không mở trang', async () => {
    for (const opts of [{ account: null }, { platform: 'zalo' }]) {
      const h = harness(opts)
      await h.watcher.runOnce()
      assert.deepEqual(h.saved.map(s => s.error), ['Không đọc được tài khoản Website'])
      assert.equal(h.opened.length, 0)
    }
  })
  await check('không mở được trang: mọi tin của tài khoản lưu lỗi', async () => {
    const h = harness({ rows: [row(1), row(2)], openError: 'Không đọc được proxy của tài khoản.' })
    await h.watcher.runOnce()
    assert.deepEqual(h.saved.map(s => s.error), ['Không đọc được proxy của tài khoản.', 'Không đọc được proxy của tài khoản.'])
  })
  await check('lượt kế: theo giờ DB trả (1–30 phút), 30 tin tới lượt thì đọc tiếp sau 1 phút', async () => {
    const at = ms => new Date(Date.parse('2026-12-09T03:00:00Z') + ms).toISOString()
    assert.equal(await harness({ nextAt: at(5 * 60_000) }).watcher.runOnce(), 5 * 60_000 + 2_000)
    assert.equal(await harness({ nextAt: null }).watcher.runOnce(), 30 * 60_000)
    assert.equal(await harness({ nextAt: at(-60_000) }).watcher.runOnce(), 60_000)
    assert.equal(await harness({ nextAt: at(5 * 3600_000) }).watcher.runOnce(), 30 * 60_000)
    assert.equal(await harness({ rows: Array.from({ length: 30 }, (_, i) => row(i + 1)), nextAt: at(20 * 60_000) }).watcher.runOnce(), 60_000)
  })
  await check('lịch: bật theo phiên (tổ chức tắt đăng tin thì không hẹn gì), lỗi không tạm thời thì ngừng, lỗi tạm thời thì thử lại', async () => {
    const realSet = global.setTimeout
    const realClear = global.clearTimeout
    const timers = []
    global.setTimeout = (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t }
    global.clearTimeout = t => { if (t) t.cleared = true }
    const warn = console.warn
    console.warn = () => {}
    try {
      const off = harness({ enabled: false })
      off.watcher.sync()
      assert.equal(timers.length, 0)

      const fatal = Object.assign(new Error('chưa có trên DB'), { fatal: true })
      const h = harness({ dueError: fatal })
      h.watcher.sync()
      assert.equal(timers.length, 1)
      assert.equal(timers[0].ms, 90_000)
      timers[0].fn()
      await new Promise(resolve => realSet(resolve, 5))
      assert.equal(timers.filter(t => !t.cleared).length, 1, 'lỗi không tạm thời: không hẹn lượt mới')

      timers.length = 0
      const flaky = harness({ dueError: new Error('mất mạng') })
      flaky.watcher.start()
      timers[0].fn()
      await new Promise(resolve => realSet(resolve, 5))
      assert.equal(timers.at(-1).ms, 5 * 60_000)
      flaky.watcher.stop()
      assert.equal(timers.at(-1).cleared, true)

      timers.length = 0
      const ok = harness({ nextAt: null })
      ok.watcher.start()
      ok.watcher.start()
      assert.equal(timers.length, 1, 'start lần hai không hẹn thêm')
      timers[0].fn()
      await new Promise(resolve => realSet(resolve, 5))
      assert.equal(timers.at(-1).ms, 30 * 60_000)
      ok.watcher.stop()
    } finally {
      global.setTimeout = realSet
      global.clearTimeout = realClear
      console.warn = warn
    }
  })
  await check('dừng giữa lượt: không lưu tin còn lại', async () => {
    const h = harness({ rows: [row(1), row(2)] })
    const read = h.deps.openPage
    h.deps.openPage = async (...args) => {
      const page = await read(...args)
      return { ...page, read: async id => { h.watcher.stop(); return page.read(id) } }
    }
    await h.watcher.runOnce()
    assert.equal(h.saved.length, 0)
    assert.equal(h.closed.length, 1)
  })

  // Script đọc trang (chạy trong trang thật bằng executeJavaScript): Batdongsan / Nhà Tốt / Mua Bán với trang + API giả.
  async function runScript(site, id, env) {
    const fetched = []
    const g = {
      document: {
        title: env.title || 'Quản lý tin', readyState: 'complete', body: {}, cookie: env.cookie || '',
        querySelector: () => null, querySelectorAll: () => [], documentElement: { innerHTML: '' }
      },
      location: { href: env.href || 'https://example.test/', pathname: env.pathname || '/', protocol: env.protocol || 'https:' },
      localStorage: { getItem: key => (env.storage || {})[key] ?? null },
      fetch: async (url, init = {}) => {
        fetched.push({ url, init })
        const reply = await env.fetch(url, init)
        return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, url, json: async () => reply.body, text: async () => JSON.stringify(reply.body) }
      },
      URL, JSON, Date, Number, String, Array, Object, Promise, encodeURIComponent, decodeURIComponent, RegExp
    }
    const body = `with (env) { return ${M.listingReviewScript(site, id)} }`
    const result = await new Function('env', body)(g)
    return { result, fetched }
  }

  await check('script Batdongsan: tìm theo mã tin, đổi mã trạng thái, link đầy đủ', async () => {
    const { result, fetched } = await runScript('batdongsan', '46655680', {
      fetch: async () => ({ status: 200, body: { Result: [{ ProductId: 46655680, StatusInfo: { Status: 2, StatusText: 'Chờ duyệt' }, Note: '', Url: '/ban-nha/pr46655680' }] } })
    })
    assert.deepEqual(result, { found: true, status: 'pending', siteStatus: 'Chờ duyệt', reason: '', link: 'https://batdongsan.com.vn/ban-nha/pr46655680' })
    assert.equal(JSON.parse(fetched[0].init.body).textSearch, '46655680')
    const shown = await runScript('batdongsan', '46655680', { fetch: async () => ({ status: 200, body: { Result: [{ ProductId: 46655680, StatusInfo: { Status: 7 } }] } }) })
    assert.equal(shown.result.status, 'shown')
    const rejected = await runScript('batdongsan', '1', { fetch: async () => ({ status: 200, body: { Result: [{ ProductId: 1, StatusInfo: { Status: 5, StatusText: 'Không duyệt' }, Note: 'Sai giá' }] } }) })
    assert.equal(rejected.result.status, 'rejected')
    assert.equal(rejected.result.reason, 'Sai giá')
    const missing = await runScript('batdongsan', '9', { fetch: async () => ({ status: 200, body: { Result: [] } }) })
    assert.deepEqual(missing.result, { found: false, status: 'missing' })
    const login = await runScript('batdongsan', '9', { fetch: async () => ({ status: 401, body: {} }) })
    assert.deepEqual(login.result, { loginRequired: true })
  })
  await check('script Nhà Tốt: chỉ hỏi nhóm có tin (counting), khớp ad_id hoặc list_id, không có token thì chưa đăng nhập', async () => {
    const groupsAsked = []
    const { result } = await runScript('nhatot', '180641391', {
      cookie: 'a=1; privateToken=abc%20d',
      fetch: async (url, init) => {
        const group = init.headers['ad-type']
        groupsAsked.push(group)
        assert.equal(init.headers.Authorization, 'Bearer abc d')
        const counting = { pending_review: 0, accepted: 1, refused: 0, hidden: 0, unpaid: 0, unverified: 0, other: 0, deleted: 0, draft: 0 }
        return { status: 200, body: { counting, [group]: group === 'accepted' ? [{ info: { ad_id: 180641391, list_id: 136288782, status: 'active' } }] : [] } }
      }
    })
    assert.deepEqual(result, { found: true, status: 'shown', siteStatus: 'Đang hiển thị', reason: '', link: 'https://www.nhatot.com/136288782.htm' })
    assert.deepEqual(groupsAsked, ['pending_review', 'accepted'])
    const byList = await runScript('nhatot', '136288782', { cookie: 'privateToken=t', fetch: async (url, init) => ({ status: 200, body: {
      [init.headers['ad-type']]: init.headers['ad-type'] === 'refused' ? [{ info: { ad_id: 1, list_id: 136288782, messages_general: ['Tin trùng'] } }] : [] } }) })
    assert.equal(byList.result.status, 'rejected')
    assert.equal(byList.result.reason, 'Tin trùng')
    const noToken = await runScript('nhatot', '1', { fetch: async () => { throw new Error('không được gọi') } })
    assert.deepEqual(noToken.result, { loginRequired: true })
  })
  await check('script Mua Bán: token trong localStorage, mã 555 / 556 / 557, link bỏ tham số', async () => {
    const reply = c => ({ status: 200, body: { data: [c] } })
    const shown = await runScript('muaban', '71427865', { storage: { token: JSON.stringify('tok') }, fetch: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer tok')
      assert.match(url, /keyword=71427865/)
      return reply({ id: 71427865, status_id: 555, status_name: 'Đang hiển thị', url: '/ban-nha-id71427865?v=3' })
    } })
    assert.deepEqual(shown.result, { found: true, status: 'shown', siteStatus: 'Đang hiển thị', reason: '', link: 'https://muaban.net/ban-nha-id71427865' })
    const hidden = await runScript('muaban', '5', { storage: { token: 'tok' }, fetch: async () => reply({ id: 5, status_id: 555, is_hidden: true }) })
    assert.equal(hidden.result.status, 'hidden')
    const rejected = await runScript('muaban', '5', { storage: { token: 'tok' }, fetch: async () => reply({ id: 5, status_id: 557, first_error_message: 'Thiếu ảnh' }) })
    assert.equal(rejected.result.status, 'rejected')
    assert.equal(rejected.result.reason, 'Thiếu ảnh')
    const pending = await runScript('muaban', '5', { storage: { token: 'tok' }, fetch: async () => reply({ id: 5, status_id: 556 }) })
    assert.equal(pending.result.status, 'pending')
    const noToken = await runScript('muaban', '5', { fetch: async () => { throw new Error('không được gọi') } })
    assert.deepEqual(noToken.result, { loginRequired: true })
  })
  await check('script: cửa sổ còn ở about:blank thì chờ, không báo chưa đăng nhập', async () => {
    const { result, fetched } = await runScript('nhatot', '1', { protocol: 'about:', href: 'about:blank', fetch: async () => ({ status: 200, body: {} }) })
    assert.deepEqual(result, { pending: true })
    assert.equal(fetched.length, 0)
  })
  await check('script: trang đang đòi xác minh Cloudflare thì chờ, không gọi API', async () => {
    const { result, fetched } = await runScript('batdongsan', '1', { title: 'Just a moment...', fetch: async () => ({ status: 200, body: {} }) })
    assert.deepEqual(result, { pending: true, challenge: true })
    assert.equal(fetched.length, 0)
  })
  await check('câu cho khách theo từng trạng thái (bản nháp chờ duyệt) và lịch giãn dần', async () => {
    const R = M.review
    for (const status of R.LISTING_REVIEW_STATUSES) assert.ok(R.listingReviewText('guland', '7', status).length > 10, status)
    assert.deepEqual([0, 1, 6, 9].map(R.listingReviewDelayMinutes), [10, 30, 720, 720])
    assert.ok(!R.LISTING_REVIEW_SITES.includes('alonhadat'))
  })

  console.log(`listing-post review watcher: ${pass} đạt, ${fail} hỏng`)
  process.exitCode = fail ? 1 : 0
}

main().catch(error => { console.error(error); process.exitCode = 1 })

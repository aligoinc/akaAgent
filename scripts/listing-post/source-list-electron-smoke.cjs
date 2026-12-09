#!/usr/bin/env node
// Bài kiểm bộ đọc trang nguồn của Copy từ nguồn bằng Electron của repo: dựng source-list-electron-smoke.main.ts (readListingSourceList thật, trang
// giả phục vụ bằng protocol.handle, không ra mạng) rồi chạy, so link tin / chữ ngày / câu lỗi.
//   node scripts/listing-post/source-list-electron-smoke.cjs [thư mục ra]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const outDir = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-source-electron-')))
fs.mkdirSync(outDir, { recursive: true })
let pass = 0
let fail = 0
function check(name, fn) {
  try { fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.message || error) }
}

async function main() {
  const bundle = path.join(outDir, 'main.js')
  await build({
    entryPoints: [path.join(__dirname, 'source-list-electron-smoke.main.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    external: ['electron'], logLevel: 'error',
    plugins: [{ name: 'session-stub', setup(b) {
      b.onResolve({ filter: /repositories\/accountRepository$/ }, () => ({ path: 'account-stub', namespace: 'stub' }))
      b.onResolve({ filter: /data\/currentUser$/ }, () => ({ path: 'user-stub', namespace: 'stub' }))
      b.onLoad({ filter: /^account-stub$/, namespace: 'stub' }, () => ({ loader: 'js', contents: 'exports.getAccount = async () => null' }))
      b.onLoad({ filter: /^user-stub$/, namespace: 'stub' }, () => ({ loader: 'js', contents: 'exports.requireCurrentUser = () => ({ staffId: 5 })' }))
    } }]
  })
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const out = path.join(outDir, 'result.json')
  const r = spawnSync(electron, [bundle], { stdio: 'inherit', env: { ...process.env, SMOKE_OUT: out, SMOKE_USERDATA: path.join(outDir, 'userdata'),
    ELECTRON_ENABLE_LOGGING: '0' }, timeout: 5 * 60 * 1000 })
  if (r.status !== 0) console.log('electron exit', r.status, r.signal)
  const res = JSON.parse(fs.readFileSync(out, 'utf8'))
  if (res.fatal) { console.log('FATAL', res.fatal); process.exit(1) }
  const dump = c => JSON.stringify(c, null, 1).slice(0, 2500)
  const good = (c, site) => { assert.equal(c.ok, true, dump(c)); assert.equal(c.windowsAfter, 0, 'cửa sổ đọc chưa đóng'); assert.equal(c.result.site, site); return c.result.entries }
  const bad = (c, message) => { assert.equal(c.ok, false, dump(c)); assert.equal(c.isLinkError, true, dump(c)); assert.equal(c.error, message); assert.equal(c.windowsAfter, 0) }

  check('batdongsan: link tin gộp theo thẻ, bỏ tham số; chữ ngày theo thẻ; bỏ link chung của trang', () => {
    assert.deepEqual(good(res.batdongsan, 'batdongsan'), [
      { url: 'https://batdongsan.com.vn/ban-nha-rieng-quan-7-pr45678901', posted: 'hôm nay' },
      { url: 'https://batdongsan.com.vn/ban-can-ho-quan-2-pr45678902', posted: '7 giờ trước' },
      { url: 'https://batdongsan.com.vn/ban-dat-long-an-pr45678903', posted: '3 ngày trước' },
      { url: 'https://batdongsan.com.vn/ban-dat-binh-duong-pr45678904', posted: '05/12/2026' },
      { url: 'https://batdongsan.com.vn/cho-thue-nha-pr45678905', posted: null }
    ])
  })
  check('Nhà Tốt trang cá nhân: hỏi API công khai theo mã tài khoản, ngày đăng gốc, không gửi cookie', () => {
    assert.deepEqual(good(res.nhatotUser, 'nhatot'), [
      { url: 'https://www.nhatot.com/136285301.htm', posted: Date.parse('2026-12-09T01:00:00Z') },
      { url: 'https://www.nhatot.com/136285302.htm', posted: Date.parse('2026-11-20T01:00:00Z') }
    ])
    assert.equal(res.apiHits.length, 1, JSON.stringify(res.apiHits))
    assert.ok(res.apiHits[0].url.includes('account_id=991122') && res.apiHits[0].url.includes('cg=1000'))
    assert.equal(res.apiHits[0].cookie, '')
  })
  check('Nhà Tốt trang tìm kiếm: link tin trong trang', () => {
    assert.deepEqual(good(res.nhatotSearch, 'nhatot'), [
      { url: 'https://www.nhatot.com/mua-ban-nha-dat-quan-7/136285278.htm', posted: '2 giờ trước' },
      { url: 'https://www.nhatot.com/mua-ban-nha-dat-quan-7/136285279.htm', posted: 'hôm qua' }
    ])
  })
  check('Mua Bán: danh sách tin trong dữ liệu Next.js, ngày đăng (created_at trước publish_at)', () => {
    assert.deepEqual(good(res.muaban, 'muaban'), [
      { url: 'https://muaban.net/bat-dong-san/ban-nha/ban-nha-quan-7-id71347129', posted: '2026-12-09T02:00:00Z' },
      { url: 'https://muaban.net/bat-dong-san/ban-dat/ban-dat-id71347130', posted: '2026-12-01T03:00:00Z' }
    ])
  })
  check('Alonhadat: "Hôm nay" và ngày dd/mm/yyyy', () => {
    assert.deepEqual(good(res.alonhadat, 'alonhadat'), [
      { url: 'https://alonhadat.com.vn/gan-cv-hoang-van-thu-4-tang-19265119.html', posted: 'Hôm nay' },
      { url: 'https://alonhadat.com.vn/ban-dat-quan-9-19265120.html', posted: '08/12/2026' }
    ])
  })
  check('Cafeland: thẻ không ghi ngày (mở tin mới biết)', () => {
    assert.deepEqual(good(res.cafeland, 'cafeland'), [
      { url: 'https://nhadat.cafeland.vn/can-cuoi-cung-mat-tien-3199196.html', posted: null },
      { url: 'https://nhadat.cafeland.vn/nha-pho-quan-7-3199197.html', posted: null }
    ])
  })
  check('Guland: "Cập nhật 2 giờ trước"', () => {
    assert.deepEqual(good(res.guland, 'guland'), [
      { url: 'https://guland.vn/post/chinh-chu-ban-lo-dat-100m2-2927777', posted: '2 giờ trước' },
      { url: 'https://guland.vn/post/ban-nha-hem-2927778', posted: '2 ngày trước' }
    ])
  })
  check('danh sách vẽ muộn: chờ tới khi có tin', () => {
    assert.deepEqual(good(res.late, 'batdongsan'), [{ url: 'https://batdongsan.com.vn/ban-nha-pr45670001', posted: 'hôm nay' }])
  })
  check('trang không có tin: trả danh sách rỗng (chờ ~8 giây rồi thôi)', () => {
    assert.deepEqual(good(res.empty, 'guland'), [])
    assert.ok(res.empty.ms >= 7000 && res.empty.ms < 20000, `${res.empty.ms} ms`)
  })
  check('Cloudflare chưa qua: báo mở trong tab Trình duyệt', () => bad(res.challenge,
    'Trang đang đòi xác minh (Cloudflare). Bạn mở link trong tab Trình duyệt của tài khoản trang đó, qua bước xác minh rồi gửi lại link.'))
  check('link Facebook: không mở', () => {
    bad(res.facebook, 'aka chưa đọc được link Facebook / Zalo / TikTok. Bạn chép nội dung tin rồi dán vào đây.')
    assert.ok(res.facebook.ms < 500)
  })
  check('huỷ giữa chừng: dừng, đóng cửa sổ', () => {
    assert.equal(res.aborted.ok, false)
    assert.equal(res.aborted.isLinkError, false)
    assert.ok(res.aborted.ms < 3000, `${res.aborted.ms} ms`)
    assert.equal(res.aborted.windowsAfter, 0)
  })

  console.log(`listing-post source list: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })

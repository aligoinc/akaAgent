#!/usr/bin/env node
// Bài kiểm cửa sổ đọc trạng thái duyệt tin (openListingReviewPage + script listingReviewPage.ts) bằng Electron của repo trên trang giả cục bộ:
// Cafeland (Quản lý tin), Guland (Tin đã đăng theo nhóm), trang đòi đăng nhập / Cloudflare / không tải xong / không mở được, dừng và đóng cửa
// sổ giữa lúc đọc. Không ra mạng.   node scripts/listing-post/review-page-electron-smoke.cjs [thư mục ra]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const outDir = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-review-electron-')))
fs.mkdirSync(outDir, { recursive: true })
let pass = 0
let fail = 0
function check(name, fn) {
  try { fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.message || error) }
}

async function main() {
  const bundle = path.join(outDir, 'main.js')
  await build({ entryPoints: [path.join(__dirname, 'review-page-electron-smoke.main.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    external: ['electron'], logLevel: 'error' })
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const out = path.join(outDir, 'result.json')
  const r = spawnSync(electron, [bundle, `--user-data-dir=${path.join(outDir, 'userdata')}`], { stdio: 'inherit',
    env: { ...process.env, SMOKE_OUT: out, ELECTRON_ENABLE_LOGGING: '0' }, timeout: 5 * 60 * 1000 })
  if (r.status !== 0) console.log('electron exit', r.status, r.signal)
  const res = JSON.parse(fs.readFileSync(out, 'utf8'))
  if (res.fatal) { console.log('FATAL', res.fatal); process.exitCode = 1; return }
  const result = key => { assert.ok(res[key], 'không có kết quả ' + key); return res[key].result }

  check('cafeland: chờ duyệt / đang hiển thị, link tin, đúng hàng của mã tin', () => {
    assert.deepEqual(result('cfPending'), { found: true, status: 'pending', siteStatus: 'Chờ duyệt', link: 'https://nhadat.cafeland.vn/ban-nha-quan-7-3199459.html' })
    assert.equal(result('cfShown').status, 'shown')
    assert.deepEqual(result('cfMissing'), { found: false, status: 'missing' })
  })
  check('cafeland: trang đăng nhập là chưa đăng nhập', () => assert.deepEqual(result('cfLogin'), { loginRequired: true }))
  check('guland: tìm theo từng nhóm tin', () => {
    assert.deepEqual(result('glPending'), { found: true, status: 'pending', siteStatus: 'Chờ duyệt', link: 'https://guland.vn/post/ban-nha-3283120' })
    assert.equal(result('glShown').status, 'shown')
    assert.equal(result('glRejected').status, 'rejected')
    assert.deepEqual(result('glMissing'), { found: false, status: 'missing' })
    assert.deepEqual(result('glLogin'), { loginRequired: true })
  })
  check('alonhadat: tìm theo mã trong từng nhóm của Quản lý tin, link tin, lý do không duyệt, chưa đăng nhập', () => {
    assert.deepEqual(result('aloPending'), { found: true, status: 'pending', siteStatus: 'Chờ duyệt', reason: '',
      link: 'https://alonhadat.com.vn/ban-nha-quan-7-19272090.html' })
    assert.deepEqual(res.aloPendingAsked, ['0:19272090'])
    assert.equal(result('aloShown').status, 'shown')
    assert.deepEqual([result('aloRejected').status, result('aloRejected').reason], ['rejected', 'Tin trùng'])
    assert.deepEqual([result('aloHidden').status, result('aloHidden').siteStatus], ['hidden', 'Tạm dừng đăng'])
    assert.deepEqual(result('aloMissing'), { found: false, status: 'missing' })
    assert.deepEqual(res.aloMissingAsked, ['0:1', '1:1', '2:1', '4:1', '5:1'])
    assert.deepEqual(result('aloForbidden'), { loginRequired: true })
    assert.deepEqual(result('aloLogin'), { loginRequired: true })
  })
  check('kiểm đăng nhập: Cafeland / Guland / Alonhadat đã đăng nhập, trang đăng nhập / forbidden / lệnh 10 trả 0 là chưa, Cloudflare chưa kết luận', () => {
    assert.deepEqual(result('loginCfOk'), { loggedIn: true })
    assert.deepEqual(result('loginCfNo'), { loginRequired: true })
    assert.deepEqual(result('loginGlOk'), { loggedIn: true })
    assert.deepEqual(result('loginGlNo'), { loginRequired: true })
    assert.deepEqual(result('loginAloOk'), { loggedIn: true })
    assert.deepEqual(result('loginAloForbidden'), { loginRequired: true })
    assert.deepEqual(result('loginAloNo'), { loginRequired: true })
    assert.deepEqual(result('loginChallenge'), { pending: true, challenge: true })
  })
  check('cloudflare: chờ tới hết hạn, trả "đang đòi xác minh"', () => {
    assert.deepEqual(result('challenge'), { pending: true, challenge: true })
    assert.ok(res.challenge.ms >= 3_500 && res.challenge.ms < 9_000, String(res.challenge.ms))
  })
  check('trang không tải xong: hết hạn, trả "đang tải", không treo', () => {
    assert.deepEqual(result('hang'), { pending: true })
    assert.ok(res.hang.ms < 9_000, String(res.hang.ms))
  })
  check('không mở được trang: báo lỗi', () => assert.match(res.refused.error || '', /Không mở được trang quản lý tin/))
  check('dừng giữa lúc đọc: kết thúc ngay', () => {
    assert.match(res.aborted.error || '', /Đã huỷ/)
    assert.ok(res.aborted.ms < 4_000, String(res.aborted.ms))
  })
  check('đóng cửa sổ giữa lúc đọc: không treo', () => {
    assert.ok(res.closed.error || res.closed.result, JSON.stringify(res.closed))
    assert.ok(res.closed.ms < 5_000, String(res.closed.ms))
  })
  console.log(`listing-post review page electron: ${pass} đạt, ${fail} hỏng (${out})`)
  process.exitCode = fail ? 1 : 0
}

main().catch(error => { console.error(error); process.exitCode = 1 })

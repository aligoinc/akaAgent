#!/usr/bin/env node
// Bài kiểm block đăng tin BĐS (V740) bằng Electron của repo trên trang giả: dựng blocks-electron-smoke.main.ts (bộ chạy + PageController +
// BlockExecutor thật, code block từ bộ sinh V740) rồi chạy, so từng ô trang giả nhận được và kết quả bộ chạy báo. Không ra mạng.
//   node scripts/listing-post/blocks-electron-smoke.cjs [thư mục ra]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build } = require('esbuild')
const V = require('../build-v740-sql.cjs')

const ROOT = path.resolve(__dirname, '../..')
const outDir = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-electron-')))
fs.mkdirSync(outDir, { recursive: true })
let pass = 0
let fail = 0
function check(name, fn) {
  try { fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.message || error) }
}

async function main() {
  const bundle = path.join(outDir, 'main.js')
  await build({
    entryPoints: [path.join(__dirname, 'blocks-electron-smoke.main.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    external: ['electron'], define: { __BLOCKS__: JSON.stringify(Object.fromEntries(V.BLOCKS.map(b => [b.name, b.code]))) }, logLevel: 'error',
    plugins: [{ name: 'element-stub', setup(b) {
      b.onResolve({ filter: /elementV2Repository$/ }, () => ({ path: 'element-stub', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ loader: 'js', contents: `exports.resolveXpathByName = async name => { throw new Error('Element không có: ' + name) };
        exports.invalidateElementCache = () => {};` }))
    } }]
  })
  const electron = require(path.join(ROOT, 'node_modules/electron'))
  const out = path.join(outDir, 'result.json')
  const r = spawnSync(electron, [bundle], { stdio: 'inherit', env: { ...process.env, SMOKE_OUT: out, SMOKE_USERDATA: path.join(outDir, 'userdata'),
    ELECTRON_ENABLE_LOGGING: '0' }, timeout: 10 * 60 * 1000 })
  if (r.status !== 0) console.log('electron exit', r.status, r.signal)
  const res = JSON.parse(fs.readFileSync(out, 'utf8'))
  if (res.fatal) console.log('FATAL', res.fatal)
  const raw = c => (c.events.find(e => e.type === 'report') || {}).raw || {}
  const begins = c => c.events.filter(e => e.type === 'begin').length
  const names = c => c.blocks.map(b => b.name)
  const dump = c => JSON.stringify({ raw: raw(c), blocks: c.blocks.map(b => ({ name: b.name, ms: b.ms, success: b.success, error: b.error, output: b.output })) }, null, 1).slice(0, 3000)

  const bds = res.bdsPosted
  check('batdongsan: đăng được qua 4 block', () => {
    assert.ok(bds, 'không có kết quả')
    assert.deepEqual(names(bds), ['[engine] web_post_batdongsan_fill', '[engine] web_post_batdongsan_photos', '[engine] web_post_batdongsan_config',
      '[engine] web_post_batdongsan_submit'], dump(bds))
    assert.equal(raw(bds).ok, true, dump(bds))
    assert.equal(begins(bds), 1)
    assert.deepEqual(raw(bds).data.listingPost, { site: 'batdongsan', listingPostId: 41, listingId: '45678901',
      link: 'https://batdongsan.com.vn/ban-nha-rieng-duong-nguyen-thi-thap-pr45678901', fee: 0 })
    assert.deepEqual(bds.cleaned, [3])
  })
  check('batdongsan: trang nhận đúng từng ô', () => {
    const s = bds.state
    assert.ok(s, 'trang giả không ghi lại gì (chưa bấm gửi?)')
    assert.equal(s.need, 'type=Sell')
    assert.deepEqual([s.city.label, s.district.label, s.ward.label, s.street.label, s.detail], ['Hồ Chí Minh', 'Quận 7', 'Phường Tân Phong', 'Nguyễn Thị Thập', '12/3'])
    assert.deepEqual([s.category.code, s.unit.code, s.legal.label, s.furniture.label, s.direction.code], ['41', '1', 'Sổ đỏ/ Sổ hồng', 'Đầy đủ', '8'])
    assert.deepEqual([s.area, s.price, s.roadWidth, s.frontage], ['62,5', '8500000000', '6', '4'])
    assert.deepEqual([s.bedrooms, s.bathrooms, s.floors], [4, 3, 3])
    assert.equal(s.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.match(s.description, /^Nhà hẻm xe hơi đường Nguyễn Thị Thập/)
    assert.deepEqual([s.photos, s.package, s.days, s.submitted], [3, 'flow=new,type=5', 15, true])
  })
  check('batdongsan: phí vượt tối đa thì dừng trước khi bấm gửi', () => {
    const c = res.bdsFeeOver
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_fee_over_max', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.equal(begins(c), 0)
    assert.ok(!names(c).includes('[engine] web_post_batdongsan_submit'))
    assert.equal(c.state, null, 'không bấm gửi')
    assert.match(raw(c).signal.message, /66\.150 đ/)
  })
  check('batdongsan: trang đòi đăng nhập là WP01', () => {
    const c = res.bdsLogin
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_login_required', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.deepEqual(names(c), ['[engine] web_post_batdongsan_fill'])
  })
  const nt = res.ntPosted
  check('nhà tốt: đăng được qua 2 block', () => {
    assert.ok(nt, 'không có kết quả')
    assert.deepEqual(names(nt), ['[engine] web_post_nhatot_fill', '[engine] web_post_nhatot_submit'], dump(nt))
    assert.equal(raw(nt).ok, true, dump(nt))
    assert.deepEqual(raw(nt).data.listingPost, { site: 'nhatot', listingPostId: 41, listingId: '123456789',
      link: 'https://www.nhatot.com/mua-ban-nha-dat-quan-7/123456789.htm', fee: null })
  })
  check('nhà tốt: trang nhận đúng từng ô', () => {
    const s = nt.state
    assert.ok(s, 'trang giả không ghi lại gì')
    assert.deepEqual([s.cat, s.want, s.poster], ['Nhà ở', 'Bán', 'Cá nhân'])
    assert.equal(s.address, 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh')
    assert.deepEqual([s.houseNumber, s.houseType, s.bedrooms, s.bathrooms, s.direction, s.legal, s.furniture],
      ['12/3', 'Nhà ngõ, hẻm', '4', '3', 'Đông Nam', 'Đã có sổ', 'Nội thất đầy đủ'])
    assert.deepEqual([s.area, s.width, s.length, s.floors, s.price], ['62.5', '4', '15.5', '3', '8500000000'])
    assert.equal(s.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.deepEqual([s.photos, s.submitted], [3, true])
  })
  check('nhà tốt: hộp địa chỉ điền sẵn địa chỉ khác thì xoá rồi chọn lại', () => {
    const c = res.ntPrefill
    assert.equal(raw(c).ok, true, dump(c))
    assert.equal(c.state.address, 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh')
  })
  for (const [name, c] of Object.entries(res)) {
    if (c && Array.isArray(c.blocks)) console.log(`  ${name}: ${c.ms} ms, ${c.blocks.map(b => `${b.name.replace('[engine] web_post_', '')} ${b.ms}ms`).join(', ')}`)
  }
  console.log(`listing-post electron: ${pass} đạt, ${fail} hỏng (${out})`)
  if (fail) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })

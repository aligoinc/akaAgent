#!/usr/bin/env node
// Bài kiểm bộ đọc link của AI nhập liệu Đăng tin BĐS bằng Electron của repo: dựng link-reader-electron-smoke.main.ts (readListingLink thật, trang
// giả phục vụ bằng protocol.handle, không ra mạng) rồi chạy, so chữ / ảnh / câu lỗi / hồ sơ mở link.
//   node scripts/listing-post/link-reader-electron-smoke.cjs [thư mục ra]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build } = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const outDir = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'listing-link-electron-')))
fs.mkdirSync(outDir, { recursive: true })
let pass = 0
let fail = 0
function check(name, fn) {
  try { fn(); pass += 1 } catch (error) { fail += 1; console.log('FAIL', name); console.log(error && error.message || error) }
}

async function main() {
  const bundle = path.join(outDir, 'main.js')
  await build({
    entryPoints: [path.join(__dirname, 'link-reader-electron-smoke.main.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    external: ['electron'], logLevel: 'error',
    plugins: [{ name: 'session-stub', setup(b) {
      // Tài khoản / người dùng giả (bộ đọc chỉ hỏi tài khoản để chọn hồ sơ mở link).
      b.onResolve({ filter: /repositories\/accountRepository$/ }, () => ({ path: 'account-stub', namespace: 'stub' }))
      b.onResolve({ filter: /data\/currentUser$/ }, () => ({ path: 'user-stub', namespace: 'stub' }))
      b.onLoad({ filter: /^account-stub$/, namespace: 'stub' }, () => ({ loader: 'js',
        contents: 'exports.getAccount = async id => (globalThis.__SMOKE_ACCOUNTS || {})[id] || null' }))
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
  const good = c => { assert.equal(c.ok, true, dump(c)); assert.equal(c.windowsAfter, 0, 'cửa sổ đọc chưa đóng'); return c.result }
  const bad = (c, message) => { assert.equal(c.ok, false, dump(c)); assert.equal(c.isLinkError, true, dump(c)); assert.equal(c.error, message); assert.equal(c.windowsAfter, 0) }
  const has = (text, ...parts) => { for (const p of parts) assert.ok(text.includes(p), `thiếu "${p}" trong:\n${text}`) }
  const lacks = (text, ...parts) => { for (const p of parts) assert.ok(!text.includes(p), `không được có "${p}" trong:\n${text}`) }
  // Lượt tải ảnh của bộ đọc (ses.fetch); trang tự nạp <img> thì Accept bắt đầu bằng image/.
  const hits = (prefix) => res.imageHits.filter(h => h.path.startsWith(prefix) && !/^image\//.test(h.accept))

  check('bộ đọc tải ảnh có lượt riêng (phân biệt với trang tự nạp ảnh)', () => assert.ok(res.imageHits.some(h => !/^image\//.test(h.accept)), JSON.stringify(res.imageHits.slice(0, 3))))
  check('batdongsan: tiêu đề, danh mục, đặc điểm, địa chỉ, mô tả, ảnh của tin', () => {
    const r = good(res.batdongsan)
    assert.equal(r.site, 'batdongsan')
    assert.equal(r.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập 62m2')
    has(r.text, 'Danh mục: Bán / Nhà riêng tại Hồ Chí Minh / Quận 7', 'Địa chỉ: Đường Nguyễn Thị Thập', 'Diện tích: 62 m²', 'Mức giá: 8,5 tỷ',
      'Pháp lý: Sổ đỏ/ Sổ hồng', 'Mô tả:\nNhà 1 trệt 2 lầu, 4 phòng ngủ.\nHẻm 6m')
    lacks(r.text, 'Menu trang', 'Chân trang')
    assert.deepEqual(r.images.map(i => i.name), ['Ảnh 1.jpg', 'Ảnh 2.jpg'])
    assert.ok(r.images.every(i => i.head.startsWith('data:image/jpeg;base64,')))
    assert.equal(r.skippedImages, 0)
    assert.deepEqual([...new Set(hits('file4.batdongsan').map(h => h.path))].sort(),
      ['file4.batdongsan.com.vn/crop/393x222/2026/12/08/a2.jpg', 'file4.batdongsan.com.vn/resize/1275x717/2026/12/08/a1.jpg'], 'không tải ảnh chia sẻ / ảnh nhỏ')
    assert.ok(hits('file4.batdongsan').every(h => h.referer === 'https://batdongsan.com.vn/'), 'ảnh khác tên miền: Referer chỉ tên miền trang (gửi cả đường dẫn thì Chromium huỷ)')
    assert.ok(hits('file4.batdongsan').some(h => h.partition === 'listing-link-smoke'), 'ảnh tải bằng phiên của cửa sổ đọc')
  })
  check('nhatot: dữ liệu tin; ảnh JPEG / PNG / WebP lấy, ảnh lỗi / quá lớn / không phải ảnh / quá 10 ảnh bỏ', () => {
    const r = good(res.nhatot)
    assert.equal(r.site, 'nhatot')
    assert.equal(r.title, 'Căn hộ 2PN Sunrise City 70m2')
    has(r.text, 'Loại tin: Bán\nDanh mục: Căn hộ/Chung cư', 'Giá: 4,2 tỷ', 'Số phòng ngủ: 2 phòng', 'Diện tích: 70 m²', 'Địa chỉ: Sunrise City', 'Mô tả:\nCăn góc, view sông.\nNội thất đầy đủ.')
    lacks(r.text, 'Đang tải')
    assert.deepEqual(r.images.map(i => i.head.split(';')[0]), ['data:image/jpeg', 'data:image/png', 'data:image/webp', 'data:image/jpeg', 'data:image/jpeg',
      'data:image/jpeg', 'data:image/jpeg'])
    assert.equal(r.images.length, 7)
    assert.equal(r.skippedImages, 5, '3 ảnh hỏng + 2 ảnh quá 10')
    assert.ok(!hits('cdn.chotot.com').some(h => /\/(k|l)\.jpg$/.test(h.path)), 'không tải ảnh thứ 11, 12')
  })
  check('nhatot tin nhà: size và living_size cùng nhãn thì size gọi là "Diện tích đất"', () => {
    const r = good(res.nhatotHouse)
    has(r.text, 'Diện tích đất: 50 m²', 'Diện tích sử dụng: 210 m²', 'Chiều ngang: 4,2 m')
  })
  check('muaban: dữ liệu tin Next.js, mô tả HTML thành dòng, ảnh url / source_url', () => {
    const r = good(res.muaban)
    assert.equal(r.site, 'muaban')
    has(r.text, 'Danh mục: Bất động sản / Mua bán', 'Giá: 52,2 tỷ', 'Địa chỉ: Phường Tân Phong, Quận 7, TP.HCM', 'Địa chỉ mới: Phường Tân Hưng, TP.HCM',
      'Diện tích đất: 126 m²', 'Mô tả:\nNhà 1 trệt 2 lầu.\nMặt tiền 7m\nSổ hồng chính chủ.')
    lacks(r.text, 'Trang chủ')
    assert.equal(r.images.length, 2)
  })
  check('alonhadat: khối tin, bỏ form phản ánh và tin liên quan', () => {
    const r = good(res.alonhadat)
    assert.equal(r.site, 'alonhadat')
    has(r.text, 'GẦN CV HOÀNG VĂN THỤ', 'Giá: 4,75 tỷ')
    lacks(r.text, 'Phản ánh tin đăng', 'Tin liên quan', 'Menu trang')
    assert.equal(r.images.length, 2, 'không lấy logo')
    assert.ok(hits('alonhadat.com.vn').every(h => h.referer === 'https://alonhadat.com.vn/gan-cv-hoang-van-thu-4-tang-19265119.html'), 'ảnh cùng tên miền: Referer cả đường dẫn')
  })
  check('cafeland: cột tin, bỏ ghi chú / gợi ý tìm kiếm', () => {
    const r = good(res.cafeland)
    assert.equal(r.site, 'cafeland')
    has(r.text, 'Giá bán 8 tỷ 800 triệu', 'Nhà phố mặt tiền đại lộ 47m')
    lacks(r.text, 'Chú ý:', 'Tìm kiếm Mua bán', 'Previous Next')
    assert.equal(r.images.length, 1)
  })
  check('guland: ảnh theo mã tin, bỏ ảnh tin khác và form liên hệ', () => {
    const r = good(res.guland)
    assert.equal(r.site, 'guland')
    has(r.text, '1 tỷ · 100m²')
    lacks(r.text, 'Gửi yêu cầu liên hệ')
    assert.equal(r.images.length, 1)
    assert.ok(r.images[0].head.startsWith('data:image/webp'))
    assert.ok(!hits('bizcdn.guland.vn/images/posts/9999').length, 'không tải ảnh của tin khác')
  })
  check('trang Batdongsan không phải trang tin: chờ khối tin rồi đọc theo cách chung, vẫn ghi là link Batdongsan', () => {
    const r = good(res.bdsNotListing)
    assert.equal(r.site, 'batdongsan')
    has(r.text, 'Giá căn hộ Quận 7 tăng nhẹ')
    assert.ok(res.bdsNotListing.ms >= 6000, `chờ ${res.bdsNotListing.ms} ms`)
  })
  check('trang khác: og:title, og:description, chữ chính, og:image + ảnh lớn; bỏ menu / quảng cáo / ảnh nhỏ', () => {
    const r = good(res.generic)
    assert.equal(r.site, null)
    assert.equal(r.title, 'Bán biệt thự Thảo Điền')
    has(r.text, 'Biệt thự Thảo Điền 300m2, giá 65 tỷ', 'Biệt thự sân vườn, hồ bơi, 5 phòng ngủ.')
    lacks(r.text, 'Trang chủ · Tin tức', 'Quảng cáo vay', 'Menu trang')
    assert.deepEqual([...new Set(hits('nhadep.example.vn').map(h => h.path))].sort(), ['nhadep.example.vn/anh-lon.png', 'nhadep.example.vn/og.jpg'])
    assert.equal(r.images.length, 2)
  })
  check('Cloudflare chưa qua: báo mở trong tab Trình duyệt', () => bad(res.challenge,
    'Trang đang đòi xác minh (Cloudflare). Bạn mở link trong tab Trình duyệt của tài khoản trang đó, qua bước xác minh rồi gửi lại link.'))
  check('trang 404', () => bad(res.notFound, 'Trang báo lỗi 404 khi mở link.'))
  check('trang không có nội dung', () => bad(res.empty, 'Link không có nội dung tin để đọc.'))
  check('trang tự chuyển sang máy nội bộ: chặn', () => bad(res.redirectPrivate, 'Trang chuyển sang link aka không mở: aka chỉ mở link trang web công khai.'))
  check('trang mở cửa sổ mới / tải tệp: chặn, vẫn đọc được tin', () => {
    const r = good(res.popup)
    has(r.text, 'Bán đất nền Long An 120m2')
    assert.ok(!res.imageHits.some(h => h.path.startsWith('quang-cao')))
  })
  check('link Facebook / máy nội bộ: không mở', () => {
    bad(res.facebook, 'aka chưa đọc được link Facebook / Zalo / TikTok. Bạn chép nội dung tin rồi dán vào đây.')
    bad(res.privateHost, 'aka chỉ mở link trang web công khai.')
    assert.ok(res.facebook.ms < 500 && res.privateHost.ms < 500, 'từ chối ngay, không mở cửa sổ')
  })
  check('huỷ giữa chừng: dừng, đóng cửa sổ', () => {
    assert.equal(res.aborted.ok, false)
    assert.equal(res.aborted.isLinkError, false)
    assert.equal(res.aborted.error, 'Khách huỷ')
    assert.ok(res.aborted.ms < 3000, `${res.aborted.ms} ms`)
    assert.equal(res.aborted.windowsAfter, 0)
  })
  check('hồ sơ mở link: tài khoản Website đúng trang của chính nhân viên, còn lại phiên tạm', () => {
    const p = res.partitions
    for (const k of Object.keys(p)) assert.equal(p[k].ok, true, `${k}: ${p[k].error}`)
    assert.deepEqual(p.own.partitions, ['persist:account_77'])
    for (const k of ['otherSite', 'otherStaff', 'notWeb', 'missing', 'none']) assert.deepEqual(p[k].partitions, ['listing-link-read'], k)
  })

  console.log(`listing-post link reader: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exit(1)
}
main().catch(error => { console.error(error); process.exit(1) })

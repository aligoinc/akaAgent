#!/usr/bin/env node
// Đăng tin BĐS: luật biết sẵn form chặn lúc soạn tin (09/12/2026). Anh chốt cùng ngày: form chỉ chặn luật biết sẵn, thứ phải hỏi trang mới biết
// để lúc chạy báo (đã gỡ bước kiểm trên trang lúc soạn tin).
//   - Ô riêng của trang / trang không có lựa chọn: câu chỉ chỗ điền ngay ở phần của trang.
//   - Ảnh: định dạng, dung lượng một ảnh, tổng dung lượng theo từng trang (bộ trường).
//   - Guland: tiêu đề không có link, "Thời gian đã xây" số nguyên 1–50; câu báo tin cùng tiêu đề.
// Chạy: node scripts/listing-post/form-rules-smoke.cjs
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-form-rules-'))
  const out = path.join(dir, 'bundle.cjs')
  buildSync({ entryPoints: [path.join(ROOT, 'src/shared/listingPost.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' })
  return require(out)
}
const S = load()

const user = value => ({ value, source: { kind: 'user' } })
function draftOf(fields, photos = []) {
  const out = { version: 1, fields: {}, photos }
  for (const [key, value] of Object.entries(fields)) out.fields[key] = user(value)
  return out
}
const photo = (name, extra = {}) => ({ id: name, name, cloudUrl: `https://cdn.example/${name}`, source: { kind: 'user' }, ...extra })
const MB = 1024 * 1024

async function main() {
  // 1. Định dạng ảnh
  await check('định dạng ảnh: loại tệp trước, rồi tên / đường dẫn', async () => {
    assert.equal(S.listingPhotoFormat({ name: 'a', mimeType: 'image/jpeg' }), 'jpg')
    assert.equal(S.listingPhotoFormat({ name: 'nha.JPEG' }), 'jpg')
    assert.equal(S.listingPhotoFormat({ name: 'nha', cloudUrl: 'https://x/y/abc.webp?v=2' }), 'webp')
    assert.equal(S.listingPhotoFormat({ name: 'nha', mimeType: '' , localPath: 'C:\\anh\\so-do.heic' }), 'heic')
    assert.equal(S.listingPhotoFormat({ name: 'nha', mimeType: 'image/x-png' }), 'png')
    assert.equal(S.listingPhotoFormat({ name: 'khong-duoi' }), null)
  })

  await check('ảnh: Mua Bán chặn WebP, ảnh quá 6 MB; ảnh không rõ dung lượng thì bỏ qua', async () => {
    const spec = S.MUABAN_SPEC
    assert.deepEqual(S.listingPhotoIssues([photo('a.jpg', { sizeBytes: 2 * MB }), photo('b.png')], spec), [])
    const one = S.listingPhotoIssues([photo('a.jpg'), photo('b.webp', { mimeType: 'image/webp' })], spec)
    assert.deepEqual(one.map(i => i.code), ['photo_format'])
    assert.equal(one[0].message, 'Mua Bán chỉ nhận ảnh JPG, PNG, GIF; ảnh "b.webp" là WEBP.')
    const many = S.listingPhotoIssues([photo('b.webp'), photo('c.heic')], spec)
    assert.equal(many[0].message, 'Mua Bán chỉ nhận ảnh JPG, PNG, GIF; 2 ảnh của tin không đúng định dạng (ví dụ "b.webp").')
    const big = S.listingPhotoIssues([photo('a.jpg', { sizeBytes: 7.2 * MB })], spec)
    assert.equal(big[0].code, 'photo_too_large')
    assert.equal(big[0].message, 'Mua Bán nhận mỗi ảnh tối đa 6 MB; ảnh "a.jpg" nặng 7,2 MB.')
    const bigs = S.listingPhotoIssues([photo('a.jpg', { sizeBytes: 7 * MB }), photo('b.jpg', { sizeBytes: 9 * MB })], spec)
    assert.equal(bigs[0].message, 'Mua Bán nhận mỗi ảnh tối đa 6 MB; 2 ảnh của tin nặng hơn (ví dụ "a.jpg" 7 MB).')
  })

  await check('ảnh: Alonhadat tính tổng dung lượng, Nhà Tốt nhận WebP, Cafeland chỉ JPG / PNG', async () => {
    const total = S.listingPhotoIssues([photo('a.jpg', { sizeBytes: 15 * MB }), photo('b.jpg', { sizeBytes: 15 * MB })], S.ALONHADAT_SPEC)
    assert.deepEqual(total.map(i => i.code), ['photos_too_large'])
    assert.equal(total[0].message, 'Alonhadat nhận tổng dung lượng ảnh tối đa 29 MB; ảnh của tin nặng 30 MB.')
    assert.deepEqual(S.listingPhotoIssues([photo('a.webp')], S.NHATOT_SPEC), [])
    assert.deepEqual(S.listingPhotoIssues([photo('a.gif')], S.CAFELAND_SPEC).map(i => i.code), ['photo_format'])
    assert.deepEqual(S.listingPhotoIssues([photo('a.png', { sizeBytes: 16 * MB })], S.BATDONGSAN_SPEC).map(i => i.code), ['photo_too_large'])
  })

  await check('bộ kiểm lúc lưu gồm cả lỗi ảnh', async () => {
    const draft = draftOf({}, [photo('a.webp'), photo('b.jpg'), photo('c.jpg')])
    const issues = S.validateListingForSite(draft, S.BATDONGSAN_SPEC)
    const photoIssue = issues.find(i => i.code === 'photo_format')
    assert.ok(photoIssue && photoIssue.field === 'photos', JSON.stringify(issues.map(i => i.code)))
  })

  await check('bộ trường: nhận formats / maxBytes hợp lệ, từ chối sai kiểu', async () => {
    assert.ok(S.parseListingSiteSpec(JSON.stringify(S.MUABAN_SPEC)))
    assert.equal(S.parseListingSiteSpec({ ...S.MUABAN_SPEC, photos: { min: 0, max: 30, formats: 'jpg' } }), null)
    assert.equal(S.parseListingSiteSpec({ ...S.MUABAN_SPEC, photos: { min: 0, max: 30, maxBytes: -1 } }), null)
    assert.ok(S.parseListingSiteSpec({ ...S.MUABAN_SPEC, photos: { min: 0, max: 30 } }))
  })

  // 2. Câu ô riêng của trang / trang không có lựa chọn
  await check('ô riêng của trang: câu chỉ chỗ nhập ngay ở phần của trang', async () => {
    const draft = draftOf({ deal: 'sell', propertyType: 'house', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong', area: 80,
      legal: 'shared_book', title: 'Bán nhà hẻm xe hơi Quận 7 sổ hồng riêng', description: 'Nhà đẹp, hẻm xe hơi, gần chợ, sổ hồng riêng chính chủ.' })
    const issues = S.validateListingForSite(draft, S.MUABAN_SPEC)
    const land = issues.find(i => i.field === 'landArea')
    assert.equal(land && land.message, 'Mua Bán cần Diện tích đất (m²). Nhập ở phần Mua Bán.')
    const legal = issues.find(i => i.code === 'not_in_options')
    assert.ok(legal && /Chọn ở phần Mua Bán\.$/.test(legal.message), legal && legal.message)
  })

  // 3. Luật Guland biết sẵn (đọc code trang 09/12/2026), tin cùng tiêu đề (chỉ báo)
  await check('Guland: tiêu đề có link, "Thời gian đã xây" ngoài 1–50 hoặc lẻ thì form chặn', async () => {
    assert.equal(S.textHasLink('Bán nhà xem tại https://abc'), true)
    assert.equal(S.textHasLink('Bán nhà www.nha-dep'), true)
    assert.equal(S.textHasLink('Bán nhà nhadep.vn giá tốt'), true)
    assert.equal(S.textHasLink('Bán nhà 4.5 tỷ, 62.5m2, sổ hồng riêng'), false)
    const spec = S.GULAND_SPEC
    const title = spec.fields.find(field => field.key === 'title')
    const years = spec.fields.find(field => field.key === 'builtYears')
    assert.equal(title.noLink, true)
    assert.deepEqual([years.min, years.max, years.integer], [1, 50, true])
    const base = { deal: 'sell', propertyType: 'house', title: 'Bán nhà hẻm xe hơi Quận 7 xem thêm tại nhadep.vn', description: 'x'.repeat(80) }
    const issues = S.validateListingForSite(draftOf(base), spec, { builtYears: '2.5' })
    assert.ok(issues.some(issue => issue.field === 'title' && issue.code === 'has_link'), JSON.stringify(issues.map(i => i.code)))
    assert.ok(issues.some(issue => issue.field === 'builtYears' && issue.code === 'out_of_range'))
    const ok = S.validateListingForSite(draftOf({ ...base, title: 'Bán nhà hẻm xe hơi Quận 7, 62m2, sổ hồng riêng, giá tốt' }), spec, { builtYears: '12' })
    assert.ok(!ok.some(issue => issue.field === 'title' || issue.field === 'builtYears'), JSON.stringify(ok.map(i => [i.field, i.code])))
    const zero = S.validateListingForSite(draftOf(base), spec, { builtYears: '0' })
    assert.ok(zero.some(issue => issue.field === 'builtYears' && issue.code === 'out_of_range'))
  })

  await check('tin cùng tiêu đề: đã đăng thì báo ngày đăng gần nhất, chỉ chờ đăng thì báo đang chờ, trang khác không báo', async () => {
    const item = (extra) => ({ site: 'guland', accountId: 5, campaignId: 1, posted: false, postedAt: null, link: null, ...extra })
    assert.equal(S.listingHistoryNote('guland', []), null)
    assert.equal(S.listingHistoryNote('nhatot', [item({})]), null)
    assert.equal(S.listingHistoryNote('guland', [item({})]), 'Tài khoản này đã có chiến dịch đăng tin cùng tiêu đề lên Guland đang chờ đăng.')
    const note = S.listingHistoryNote('guland', [item({}), item({ posted: true, postedAt: '2026-12-01T03:00:00Z' }), item({ posted: true, postedAt: '2026-12-08T20:00:00Z' })])
    assert.equal(note, 'Tài khoản này đã đăng tin cùng tiêu đề lên Guland ngày 09/12/2026.')
  })

  console.log(`listing-post form rules: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exitCode = 1
}

main().catch(error => { console.error(error); process.exitCode = 1 })

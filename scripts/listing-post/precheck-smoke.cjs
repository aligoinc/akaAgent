#!/usr/bin/env node
// Đăng tin BĐS: chặn ở form lúc soạn tin (09/12/2026, anh: "Sửa cả 4 chỗ").
//   - Ô riêng của trang / trang không có lựa chọn: câu chỉ chỗ điền ngay ở phần của trang.
//   - Ảnh: định dạng, dung lượng một ảnh, tổng dung lượng theo từng trang (bộ trường).
//   - Kiểm trên trang (src/shared/listingPostPrecheck.ts + src/main/services/listingPrecheckService.ts với cửa sổ giả).
// Chạy: node scripts/listing-post/precheck-smoke.cjs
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-precheck-'))
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * as shared from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPost.ts'))}
export * as pre from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPostPrecheck.ts'))}
export { runListingPrecheck, ListingPrecheckError } from ${JSON.stringify(path.join(ROOT, 'src/main/services/listingPrecheckService.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  // Phần Electron (createDesktopListingPrecheckDeps) nạp module lúc chạy: bài kiểm không gọi nên để ngoài gói.
  buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error',
    external: ['electron', '*/pageController', '*/blockExecutor', '*/webScanRepository', '*/accountRepository', '*/currentUser'] })
  return require(out)
}
const M = load()
const S = M.shared
const P = M.pre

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

  // 3. Kiểm trên trang: phần dùng chung
  await check('giá trị gửi kiểm: chỉ ô block cần, bỏ ô trống, khoá ổn định', async () => {
    const values = { province: { value: 'Hồ Chí Minh' }, district: { value: 'Quận 7' }, title: { value: 'x' }, street: { value: '' },
      oldWard: { value: 'Phường Tân Phong', code: '123' } }
    const out = P.listingPrecheckValues('guland', values)
    assert.deepEqual(out, { province: { value: 'Hồ Chí Minh' }, district: { value: 'Quận 7' }, oldWard: { value: 'Phường Tân Phong', code: '123' } })
    const a = P.listingPrecheckKey({ site: 'guland', accountId: 5, values: out, poster: null })
    const b = P.listingPrecheckKey({ site: 'guland', accountId: 5, values: P.listingPrecheckValues('guland', { ...values, title: { value: 'khác' } }), poster: null })
    assert.equal(a, b)
    assert.notEqual(a, P.listingPrecheckKey({ site: 'guland', accountId: 6, values: out, poster: null }))
  })

  await check('kết quả block → kết quả kiểm', async () => {
    assert.deepEqual(P.listingPrecheckResultOf({ ok: true, checked: ['contact', 'address', 'x'] }), { status: 'ok', checked: ['contact', 'address'] })
    assert.deepEqual(P.listingPrecheckResultOf({ loginRequired: true }), { status: 'unchecked', reason: 'login' })
    assert.deepEqual(P.listingPrecheckResultOf({ challenge: true }), { status: 'unchecked', reason: 'challenge' })
    assert.deepEqual(P.listingPrecheckResultOf({ contactMissing: true }), { status: 'contact_missing' })
    assert.deepEqual(P.listingPrecheckResultOf({ addressNotFound: 'Phường X', field: 'oldWard', options: ['Phường A', 'Phường A', ' ', 'Phường B'] }),
      { status: 'address_not_found', field: 'oldWard', value: 'Phường X', options: ['Phường A', 'Phường B'] })
    assert.deepEqual(P.listingPrecheckResultOf({ streetNotInList: 'Đường Y', field: 'street', options: [] }),
      { status: 'address_not_found', field: 'street', value: 'Đường Y', options: [], street: true })
    // Kết quả cũ không có field (block bản trước): không chặn.
    assert.equal(P.listingPrecheckResultOf({ addressNotFound: 'X' }).status, 'unchecked')
    assert.deepEqual(P.listingPrecheckResultOf({ layoutChanged: true, field: 'address' }), { status: 'unchecked', reason: 'error', message: 'trang đổi giao diện (address)' })
    assert.deepEqual(P.listingPrecheckResultOf(null, 'Đã huỷ.'), { status: 'unchecked', reason: 'error', message: 'Đã huỷ.' })
  })

  await check('lỗi chặn lưu + dòng ở phần của trang', async () => {
    const label = key => ({ oldWard: 'Phường / Xã (cũ)', street: 'Đường' })[key] || key
    assert.deepEqual(P.listingPrecheckIssues('guland', { status: 'ok', checked: [] }, label), [])
    assert.deepEqual(P.listingPrecheckIssues('guland', { status: 'unchecked', reason: 'login' }, label), [])
    const contact = P.listingPrecheckIssues('alonhadat', { status: 'contact_missing' }, label)
    assert.equal(contact[0].message, 'Tài khoản Alonhadat chưa có tên hoặc số điện thoại liên hệ. Cập nhật thông tin cá nhân trên Alonhadat trong tab Trình duyệt của tài khoản rồi bấm "Kiểm tra lại".')
    const ward = P.listingPrecheckIssues('muaban', { status: 'address_not_found', field: 'oldWard', value: 'Phường X', options: ['Phường A'] }, label)
    assert.equal(ward[0].field, 'oldWard')
    assert.equal(ward[0].message, 'Mua Bán không có Phường / Xã (cũ) "Phường X" trong danh sách. Chọn ở phần Mua Bán.')
    const noList = P.listingPrecheckIssues('muaban', { status: 'address_not_found', field: 'oldWard', value: 'Phường X', options: [] }, label)
    assert.equal(noList[0].message, 'Mua Bán không có Phường / Xã (cũ) "Phường X" trong danh sách. Sửa địa chỉ của tin.')
    const street = P.listingPrecheckIssues('guland', { status: 'address_not_found', field: 'street', value: 'Đường Y', options: ['Đường Y1'], street: true }, label)
    assert.equal(street[0].message, 'Guland bắt buộc chọn đường trong danh sách của khu vực này, không có đường "Đường Y". Chọn đường ở phần Guland.')
    assert.equal(P.listingPrecheckNote('guland', { checking: true, result: null }), 'Đang kiểm tra tin trên Guland…')
    assert.equal(P.listingPrecheckNote('guland', { checking: false, result: { status: 'ok', checked: [] } }), 'Đã kiểm tra trên Guland.')
    assert.match(P.listingPrecheckNote('guland', { checking: false, result: { status: 'unchecked', reason: 'login' } }), /chưa đăng nhập Guland/)
    assert.equal(P.listingPrecheckNote('guland', { checking: false, result: { status: 'contact_missing' } }), null)
  })

  // 3b. Tin trùng, hết lượt đăng, luật Guland (09/12/2026, anh: "Làm cả 3")
  await check('kiểm trên trang: Cafeland tin trùng chặn lưu ở ô tiêu đề, lấy tin giống nhất', async () => {
    const result = P.listingPrecheckResultOf({ duplicate: [{ title: 'Tin A', percent: 72 }, { title: 'Tin B', percent: 89.4 }] })
    assert.deepEqual(result, { status: 'duplicate', matches: [{ title: 'Tin A', percent: 72 }, { title: 'Tin B', percent: 89 }] })
    const issues = P.listingPrecheckIssues('cafeland', result, key => key)
    assert.equal(issues.length, 1)
    assert.equal(issues[0].field, 'title')
    assert.ok(/"Tin B" giống 89%/.test(issues[0].message), issues[0].message)
    assert.equal(P.listingPrecheckNote('cafeland', { checking: false, result }), null)
    // Bản ghi ok kèm 'duplicate' = đã kiểm không trùng.
    assert.deepEqual(P.listingPrecheckResultOf({ ok: true, checked: ['contact', 'duplicate', 'la'] }), { status: 'ok', checked: ['contact', 'duplicate'] })
  })

  await check('kiểm trên trang: hết lượt đăng chỉ báo, không chặn lưu', async () => {
    const result = P.listingPrecheckResultOf({ ok: true, checked: ['contact', 'address'], quota: 'tài khoản hết lượt "Tin miễn phí", lượt mới từ 10/12/2026' })
    assert.equal(result.status, 'ok')
    assert.deepEqual(P.listingPrecheckIssues('muaban', result, key => key), [])
    assert.ok(/^Mua Bán đang báo tài khoản hết lượt/.test(P.listingPrecheckNote('muaban', { checking: false, result })))
    assert.equal(P.listingPrecheckNote('muaban', { checking: false, result: { status: 'ok', checked: [] } }), 'Đã kiểm tra trên Mua Bán.')
  })

  await check('Cafeland kiểm lại khi đổi tiêu đề / mô tả / loại / tỉnh', async () => {
    for (const key of ['title', 'description', 'category', 'province', 'deal']) assert.ok(P.LISTING_PRECHECK_KEYS.cafeland.includes(key), key)
  })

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

  // 4. Phần chạy ở tiến trình chính (cửa sổ giả)
  const account = (id, extra = {}) => ({ id, flatformType: 'web', webSite: 'guland', staffId: 7, status: 'chờ xử lý', ...extra })
  function deps(overrides = {}) {
    const log = { opened: 0, closed: 0, maxOpen: 0, open: 0, inputs: [] }
    const d = {
      staffId: () => 7,
      getAccount: async id => account(id),
      loadBlock: async name => `// ${name}`,
      openPage: async () => {
        log.opened++; log.open++; log.maxOpen = Math.max(log.maxOpen, log.open)
        return {
          run: async (code, name, input, signal) => {
            log.inputs.push({ name, input })
            if (overrides.run) return overrides.run(signal)
            return { ok: true, output: { ok: true, checked: ['contact', 'address'] } }
          },
          close: () => { log.closed++; log.open-- }
        }
      },
      ...overrides.deps
    }
    return { d, log }
  }
  const request = (extra = {}) => ({ site: 'guland', accountId: 11, values: { province: { value: 'Hồ Chí Minh' } }, poster: 'Chính chủ', ...extra })

  await check('chạy: đúng tài khoản thì mở trang, chạy block kiểm, đóng cửa sổ', async () => {
    const { d, log } = deps()
    const result = await M.runListingPrecheck(request(), new AbortController().signal, d)
    assert.deepEqual(result, { status: 'ok', checked: ['contact', 'address'] })
    assert.equal(log.opened, 1)
    assert.equal(log.closed, 1)
    assert.equal(log.inputs[0].name, '[engine] web_post_guland_precheck')
    assert.deepEqual(log.inputs[0].input, { values: { province: { value: 'Hồ Chí Minh' } }, poster: 'Chính chủ', waitMs: 30000 })
  })

  await check('chạy: tài khoản khác trang / khác nhân viên / không phải Website thì từ chối, không mở trang', async () => {
    for (const bad of [account(11, { webSite: 'muaban' }), account(11, { staffId: 9 }), account(11, { flatformType: 'facebook' }), null]) {
      const { d, log } = deps({ deps: { getAccount: async () => bad } })
      await assert.rejects(M.runListingPrecheck(request(), new AbortController().signal, d), M.ListingPrecheckError)
      assert.equal(log.opened, 0)
    }
    const { d } = deps()
    await assert.rejects(M.runListingPrecheck(request({ site: 'khac' }), new AbortController().signal, d), M.ListingPrecheckError)
    await assert.rejects(M.runListingPrecheck(request({ accountId: 0 }), new AbortController().signal, d), M.ListingPrecheckError)
  })

  await check('chạy: tài khoản đang chạy chiến dịch thì không mở trang (không kiểm được, không chặn)', async () => {
    const { d, log } = deps({ deps: { getAccount: async id => account(id, { status: 'đang chạy' }) } })
    assert.deepEqual(await M.runListingPrecheck(request(), new AbortController().signal, d), { status: 'unchecked', reason: 'busy' })
    assert.equal(log.opened, 0)
  })

  await check('chạy: DB chưa có block kiểm / block lỗi thì không kiểm được', async () => {
    const missing = deps({ deps: { loadBlock: async () => null } })
    assert.deepEqual(await M.runListingPrecheck(request(), new AbortController().signal, missing.d), { status: 'unchecked', reason: 'error', message: 'chưa tải được bước kiểm' })
    assert.equal(missing.log.opened, 0)
    const broken = deps({ run: async () => ({ ok: false, error: 'Mở trang quá 30 giây' }) })
    assert.deepEqual(await M.runListingPrecheck(request(), new AbortController().signal, broken.d), { status: 'unchecked', reason: 'error', message: 'Mở trang quá 30 giây' })
    assert.equal(broken.log.closed, 1)
  })

  await check('chạy: huỷ giữa chừng (khách sửa địa chỉ) thì thôi chờ, đóng cửa sổ', async () => {
    const controller = new AbortController()
    const { d, log } = deps({ run: signal => new Promise(resolve => signal.addEventListener('abort', () => resolve({ ok: false, error: 'Đã huỷ.' }), { once: true })) })
    const pending = M.runListingPrecheck(request(), controller.signal, d)
    await new Promise(resolve => setTimeout(resolve, 20))
    controller.abort()
    await assert.rejects(pending)
    assert.equal(log.closed, 1)
  })

  await check('chạy: quá giờ thì không kiểm được, đóng cửa sổ', async () => {
    const { d, log } = deps({ run: signal => new Promise(resolve => signal.addEventListener('abort', () => resolve({ ok: false, error: 'Kiểm trên trang quá lâu' }), { once: true })) })
    d.timeoutMs = 50
    const result = await M.runListingPrecheck(request(), new AbortController().signal, d)
    assert.equal(result.status, 'unchecked')
    assert.equal(log.closed, 1)
  })

  await check('chạy: tối đa 2 cửa sổ cùng lúc, mỗi tài khoản một lượt một lúc', async () => {
    let release
    const gate = new Promise(resolve => { release = resolve })
    const { d, log } = deps({ run: async () => { await gate; return { ok: true, output: { ok: true, checked: [] } } } })
    const runs = [11, 12, 13, 11].map(id => M.runListingPrecheck(request({ accountId: id }), new AbortController().signal, d))
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(log.open, 2)
    release()
    await Promise.all(runs)
    assert.equal(log.maxOpen, 2)
    assert.equal(log.opened, 4)
    assert.equal(log.closed, 4)
  })

  console.log(`listing-post precheck: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exitCode = 1
}

main().catch(error => { console.error(error); process.exitCode = 1 })

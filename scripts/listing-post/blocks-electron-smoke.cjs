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
// SMOKE_ONLY=pre: chỉ chạy các ca kiểm trên trang lúc soạn tin (~1 phút).
function check(name, fn) {
  if (process.env.SMOKE_ONLY === 'pre' && !name.startsWith('kiểm trên trang')) return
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
    ELECTRON_ENABLE_LOGGING: '0' }, timeout: 15 * 60 * 1000 })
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
    // Trang kết quả (Kết quả giao dịch) không có link tin: /nha-dat/tin-pr<mã> chuyển sang trang tin.
    assert.deepEqual(raw(bds).data.listingPost, { site: 'batdongsan', listingPostId: 41, listingId: '45678901',
      link: 'https://batdongsan.com.vn/nha-dat/tin-pr45678901', fee: 0, siteStatus: 'Chờ duyệt' })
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
    assert.deepEqual([s.photos, s.package, s.days, s.submitted, s.paid], [3, 'flow=new,type=5', 15, true, true])
    assert.equal(s.warned, undefined)
  })
  check('batdongsan: loại BĐS không có ô "Pháp lý" (thuê văn phòng, phòng trọ) vẫn điền tiếp, ghi legal vào missing', () => {
    const c = res.bdsNoLegal
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual(c.blocks[0].output.missing, ['legal'], dump(c))
    assert.equal(c.state.legal, undefined)
    assert.equal(c.state.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
  })
  check('batdongsan: danh sách quận tải chậm sau khi chọn tỉnh thì đợi, không báo nhầm "không có địa chỉ"', () => {
    const c = res.bdsSlowList
    assert.equal(raw(c).ok, true, dump(c))
    assert.equal(c.state.district.label, 'Quận 7')
  })
  check('batdongsan: hộp "Tin đăng cần chỉnh sửa" thì bấm "Không, tiếp tục" một lần rồi thanh toán 0 đ', () => {
    const c = res.bdsWarn
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual([c.state.warned, c.state.paid], [1, true])
    assert.equal(raw(c).data.listingPost.listingId, '45678901')
  })
  check('batdongsan: bước Thanh toán tổng khác 0 đ thì WP07, không bấm Thanh toán', () => {
    const c = res.bdsPayFee
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_payment_step', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.match(raw(c).signal.message, /30\.000 đ/)
    assert.equal(c.state.paid, undefined)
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
    // Gửi form xong sang nhatot.com chọn hạng tin (Cơ Bản 0 ₫), xác nhận đơn 0 ₫; trang báo được tặng tin miễn phí, không có link tin.
    assert.deepEqual(raw(nt).data.listingPost, { site: 'nhatot', listingPostId: 41, listingId: '123456789',
      link: 'https://www.nhatot.com/dashboard/pos/new/123456789?created=yes', fee: null, siteStatus: null })
    assert.equal(nt.state.confirmed, true)
  })
  check('nhà tốt: trang nhận đúng từng ô', () => {
    const s = nt.state
    assert.ok(s, 'trang giả không ghi lại gì')
    assert.deepEqual([s.cat, s.want, s.poster], ['Nhà ở', 'Bán', 'Cá nhân'])
    assert.equal(s.address, 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh')
    assert.deepEqual([s.houseNumber, s.houseType, s.bedrooms, s.bathrooms, s.direction, s.legal, s.furniture],
      ['12/3', 'Nhà ngõ, hẻm', '4', '3', 'Đông Nam', 'Đã có sổ', 'Nội thất đầy đủ'])
    // Nhà Tốt nhận phần thập phân bằng dấu phẩy ("Phần thập phân được ngăn cách bởi dấu phẩy").
    assert.deepEqual([s.area, s.width, s.length, s.floors, s.price], ['62,5', '4', '15,5', '3', '8500000000'])
    assert.equal(s.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.deepEqual([s.photos, s.submitted], [3, true])
  })
  check('nhà tốt: đơn hàng tổng khác 0 ₫ thì WP07, không bấm Xác nhận', () => {
    const c = res.ntFee
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_payment_step', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.match(raw(c).signal.message, /15\.000 đ; tin 123456789 đã tạo, chưa hiển thị/)
    assert.equal(c.state.confirmed, undefined)
  })
  check('nhà tốt: hộp địa chỉ điền sẵn địa chỉ khác thì xoá rồi chọn lại', () => {
    const c = res.ntPrefill
    assert.equal(raw(c).ok, true, dump(c))
    assert.equal(c.state.address, 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh')
  })
  check('nhà tốt: cú bấm đầu vào ô địa chỉ bị mất thì bấm lại, không báo trang đổi giao diện', () => {
    const c = res.ntLostClick
    assert.equal(raw(c).ok, true, dump(c))
    assert.equal(c.state.lostClicks, 1)
    assert.equal(c.state.address, 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh')
  })
  const ALO = ['[engine] web_post_alonhadat_fill', '[engine] web_post_alonhadat_captcha', '[engine] web_post_alonhadat_submit']
  const alo = res.aloPosted
  check('alonhadat: đăng được qua 3 block, khách gõ mã một lần', () => {
    assert.ok(alo, 'không có kết quả')
    assert.deepEqual(names(alo), ALO, dump(alo))
    assert.equal(raw(alo).ok, true, dump(alo))
    assert.equal(begins(alo), 1)
    assert.deepEqual(alo.asked, [{ attempt: 0, image: true }])
    // Trước khi bấm ghi lại tin cùng tiêu đề đang có (19000001), sau khi đăng nhận tin mới ở nhóm chờ duyệt.
    assert.deepEqual(raw(alo).data.listingPost, { site: 'alonhadat', listingPostId: 41, listingId: '19272090',
      link: 'https://alonhadat.com.vn/ban-nha-hem-xe-hoi-19272090.html', fee: null, siteStatus: 'Chờ duyệt' })
    assert.deepEqual(alo.aloLists, ['0:trước', '1:trước', '0:sau', '1:sau'])
  })
  check('alonhadat: trang nhận đúng từng ô', () => {
    const s = alo.state
    assert.ok(s, 'trang giả không ghi lại gì')
    assert.deepEqual([s.loaitin, s.loaibds, s.tinh, s.huyen, s.phuong, s.duong, s.diachi], ['1', '2', '2', '138', '845', '1600', '12/3'])
    assert.deepEqual([s.dientich, s.gia, s.cachtinh, s.chieungang, s.chieudai, s.duongrong, s.huong, s.phaply, s.solau, s.sophongngu],
      ['63', '8500000', '1', '4', '15.5', '6', '5', '1', '3', '4'])
    assert.equal(s.tieude, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.match(s.noidung, /^Nhà hẻm xe hơi đường Nguyễn Thị Thập/)
    assert.deepEqual([s.photos, s.agree, s.hinhthucdang, s.submitted], [3, true, '0', true])
    assert.equal(s.draftClicked, undefined, 'không bấm Lưu nháp')
  })
  check('alonhadat: gõ sai mã thì trang đổi mã, hỏi lại; đường không có trong danh sách ghi vào địa chỉ', () => {
    const c = res.aloWrongThenRight
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual(c.asked, [{ attempt: 0, image: true }, { attempt: 1, image: true }])
    assert.deepEqual(names(c), [ALO[0], ALO[1], ALO[1], ALO[2]])
    assert.deepEqual([c.state.duong, c.state.diachi], ['0', '12/3 Nguyễn Thị Thập'])
  })
  check('alonhadat: khách bấm Để sau thì WP09, chưa bấm gửi', () => {
    const c = res.aloLater
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_captcha', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.equal(begins(c), 0)
    assert.deepEqual(names(c), [ALO[0]])
    assert.equal(c.state, null)
  })
  check('alonhadat: gõ sai 3 lần thì WP09, chưa bấm gửi', () => {
    const c = res.aloWrong3
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_captcha', dump(c))
    assert.equal(c.asked.length, 3)
    assert.equal(begins(c), 0)
    assert.match(raw(c).signal.message, /3 lần/)
  })
  check('alonhadat: chưa đăng nhập WP01, hết lượt WP10, thiếu liên hệ WP06', () => {
    assert.equal(raw(res.aloLogin).signal.errorCode, 'err_web_post_login_required', dump(res.aloLogin))
    assert.equal(raw(res.aloQuota).signal.errorCode, 'err_web_post_site_quota', dump(res.aloQuota))
    assert.equal(raw(res.aloContact).signal.errorCode, 'err_web_post_listing_invalid', dump(res.aloContact))
    for (const c of [res.aloLogin, res.aloQuota, res.aloContact]) { assert.equal(begins(c), 0); assert.deepEqual(c.asked, []) }
  })
  check('alonhadat: trang từ chối sau khi nhận form thì WP04 kèm câu trang', () => {
    const c = res.aloRejected
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.equal(raw(c).signal.message, 'Tin đăng bị trùng với tin đã có.')
    assert.equal(begins(c), 1)
  })
  check('alonhadat: không đọc được Quản lý tin thì vẫn đã đăng, link trang quản lý, không mã tin', () => {
    const c = res.aloNoList
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual(raw(c).data.listingPost, { site: 'alonhadat', listingPostId: 41, listingId: null, link: 'https://alonhadat.com.vn/quan-ly-ca-nhan.html', fee: null, siteStatus: null })
    assert.ok(c.blocks.find(b => b.name === ALO[2]).ms >= 3000, 'thử lại 3 lần cách 1 giây')
  })
  const CF = ['[engine] web_post_cafeland_fill', '[engine] web_post_cafeland_submit']
  const cf = res.cfPosted
  check('cafeland: đăng được qua 2 block, qua hộp hỏi AI, chọn Tin Thường miễn phí', () => {
    assert.ok(cf, 'không có kết quả')
    assert.deepEqual(names(cf), CF, dump(cf))
    assert.equal(raw(cf).ok, true, dump(cf))
    assert.equal(begins(cf), 1)
    // Gửi xong trang chuyển sang Quản lý tin: chọn hàng theo tiêu đề (tin cũ khác tiêu đề đứng trước).
    assert.deepEqual(raw(cf).data.listingPost, { site: 'cafeland', listingPostId: 41, listingId: '2145678',
      link: 'https://nhadat.cafeland.vn/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-62m2-4-phong-ngu-so-hong-rieng-2145678.html', fee: 0, siteStatus: 'Chờ duyệt' })
    assert.equal(cf.state.aiDone, true, 'không qua hộp hỏi AI')
    assert.deepEqual(cf.cleaned, [3])
  })
  check('cafeland: trang nhận đúng từng ô', () => {
    const p = cf.posted
    assert.ok(p, 'máy chủ giả không nhận được form')
    assert.deepEqual([p.purpose, p.listingSaleCategory, p.listingCategory], ['sale', '1', '1-2'])
    assert.deepEqual([p.province, p.ward, p.street, p.house_number], ['TP. Hồ Chí Minh', 'Tân Hưng', 'Nguyễn Thị Thập', '12/3'])
    assert.equal(cf.state.manualStreet, false, 'đường có trong danh sách thì phải chọn, không gõ tay')
    assert.deepEqual([p.land_area, p.floor_area, p.price, p.negotiable], ['62.5', '', '8.500.000.000', undefined])
    assert.deepEqual([p.width, p.depth, p.bedrooms, p.bathrooms, p.floors], ['4', '15.5', '4', '3', '3'])
    assert.deepEqual([p.house_direction, p.legal, p.furniture, p.road_width], ['6', '1', '3', '6'])
    assert.equal(p.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.match(p.description, /^Nhà hẻm xe hơi đường Nguyễn Thị Thập/)
    assert.deepEqual([p.contact_name, p.contact_mobile], ['Lan', '0900000000'])
    assert.deepEqual(JSON.parse(p.images).map(i => [i.role, i.cover]), [['cover', '1'], ['plan', '0'], ['plan', '0']])
    assert.deepEqual([p.listing_package_id, p.listing_package_total, p.listing_package_weeks], ['standard_free', '0', '1'])
  })
  check('cafeland: cho thuê căn hộ, đường không có trong danh sách thì gõ tay', () => {
    const c = res.cfRent
    assert.equal(raw(c).ok, true, dump(c))
    const p = c.posted
    assert.deepEqual([p.purpose, p.listingSaleCategory, p.listingCategory], ['rent', undefined, '3-5'])
    assert.deepEqual([p.street, c.state.manualStreet], ['Nguyễn Thị Thập', true])
    assert.deepEqual([p.land_area, p.floor_area, p.price, p.floors, p.furniture], ['', '62.5', '15.000.000', '', '2'])
  })
  check('cafeland: cho thuê phòng trọ điền "Số người tối đa"', () => {
    const c = res.cfRoom
    assert.equal(raw(c).ok, true, dump(c))
    const p = c.posted
    assert.deepEqual([p.purpose, p.listingCategory, p.floor_area, p.price, p.max_occupants, p.bedrooms], ['rent', '3-15', '20', '3.500.000', '3', ''])
  })
  check('cafeland: cho thuê văn phòng điền "Thời hạn thuê tối thiểu" theo tháng', () => {
    const c = res.cfOffice
    assert.equal(raw(c).ok, true, dump(c))
    const p = c.posted
    assert.deepEqual([p.purpose, p.listingCategory, p.floor_area, p.price, p.minimum_lease_term, p.minimum_lease_term_unit],
      ['rent', '3-6', '120', '50.000.000', '12', 'month'])
    // Văn phòng: nhóm "Hình ảnh chung" có mã riêng (office_amenities), block chọn theo tên.
    assert.deepEqual(JSON.parse(p.images).map(i => i.role), ['cover', 'office_amenities', 'office_amenities'])
  })
  check('cafeland: danh sách tỉnh về sau khi đã mở hộp chọn thì đóng hộp mở lại', () => {
    const c = res.cfLateList
    assert.equal(raw(c).ok, true, dump(c))
    assert.equal(c.state.modalClosed, 1, 'đóng hộp đúng một lần')
    assert.deepEqual([c.posted.province, c.posted.ward, c.posted.street], ['TP. Hồ Chí Minh', 'Tân Hưng', 'Nguyễn Thị Thập'])
  })
  check('cafeland: phí tin thường khác 0 thì dừng trước khi bấm gửi (WP03)', () => {
    const c = res.cfFee
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_fee_over_max', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.equal(begins(c), 0)
    assert.deepEqual(names(c), [CF[0]])
    assert.equal(c.posted, null, 'không gửi form')
    assert.match(raw(c).signal.message, /5\.000 đ/)
  })
  check('cafeland: chưa đăng nhập WP01, thiếu liên hệ WP06, không tải được phường / xã NET01', () => {
    assert.equal(raw(res.cfLogin).signal.errorCode, 'err_web_post_login_required', dump(res.cfLogin))
    assert.equal(raw(res.cfContact).signal.errorCode, 'err_web_post_listing_invalid', dump(res.cfContact))
    assert.equal(raw(res.cfLoadError).signal.errorCode, 'err_network_offline', dump(res.cfLoadError))
    assert.match(raw(res.cfLoadError).signal.message, /Không tải được danh sách phường\/xã/)
    for (const c of [res.cfLogin, res.cfContact, res.cfLoadError]) { assert.equal(begins(c), 0); assert.equal(c.posted, null); assert.equal(raw(c).phase, 'before_send') }
  })
  check('cafeland: trang báo nội dung trùng thì WP04 kèm câu trang, chưa gửi', () => {
    const c = res.cfDup
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.match(raw(c).signal.message, /^Phát hiện tin tương đồng 86%/)
    assert.equal(begins(c), 0)
    assert.equal(c.posted, null)
  })
  check('cafeland: ảnh tải lỗi thì WP08, chưa gửi', () => {
    const c = res.cfPhotoFail
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_photos', dump(c))
    assert.match(raw(c).signal.message, /không tải lên được/)
    assert.equal(begins(c), 0)
    assert.equal(c.posted, null)
  })
  check('cafeland: trang từ chối sau khi gửi WP04, thiếu số dư WP02', () => {
    const c = res.cfRejected
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.equal(raw(c).signal.message, 'Đăng tin thất bại: Tiêu đề trùng với tin bạn đã đăng.')
    assert.equal(begins(c), 1)
    assert.equal(raw(res.cfTopUp).signal && raw(res.cfTopUp).signal.errorCode, 'err_web_post_balance', dump(res.cfTopUp))
  })
  const GL = ['[engine] web_post_guland_fill', '[engine] web_post_guland_submit']
  const gl = res.glPosted
  check('guland: đăng được qua 2 block, đọc link tin từ câu trả lời của trang', () => {
    assert.ok(gl, 'không có kết quả')
    assert.deepEqual(names(gl), GL, dump(gl))
    assert.equal(raw(gl).ok, true, dump(gl))
    assert.equal(begins(gl), 1)
    // Trang trả /tin-da-dang-<mã tài khoản>?status=0 (không có mã tin): đọc thẻ tin đầu tiên của trang đó.
    assert.deepEqual(raw(gl).data.listingPost, { site: 'guland', listingPostId: 41, listingId: '4567890',
      link: 'https://guland.vn/post/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-4567890', fee: null, siteStatus: null })
    assert.equal(gl.gl.dupAsked, 1)
    assert.deepEqual(gl.cleaned, [3])
  })
  check('guland: trang nhận đúng từng ô (quận cũ + phường cũ, đường trong danh sách)', () => {
    const p = gl.posted
    assert.ok(p, 'máy chủ giả không nhận được form')
    assert.deepEqual([p.is_public, p.method, p.user_type, p.post_type_vip, p.bds_type], ['1', '1', '2', '1', '34'])
    assert.deepEqual([p.province_id, p.district_id, p.ward_id, p.road_id, p.address], ['79', '778', '27490', '74580', '12/3'])
    assert.deepEqual(gl.gl.roadSearch, ['Nguyễn Thị Thập@778'])
    assert.deepEqual([p.size, p.size_with_people, p.horizontal, p.long, p.direction], ['62.5', '62.5', '4', '15.5', '6'])
    assert.deepEqual([p.size_floor, p.number_floor, p.built_years, p.number_bed_room, p.number_bath_room, p.direction_door, p.furniture_status],
      ['62.5', '3', '5', '4', '3', '6', 'day-du'])
    assert.deepEqual([p.construction_type, p.road, p.road_position, p.legal_book_type, p.legal_book_status, p.price],
      ['nha-pho-2-3-tang', '6', 'hem-o-to-lon', 'so-hong', 'so-san', '8500000000'])
    assert.equal(p.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
    assert.match(p.amenity, /^Nhà hẻm xe hơi đường Nguyễn Thị Thập/)
    assert.equal(p.images.split(',').length, 3)
  })
  check('guland: tin chờ lấy sổ thì chọn "Chờ lấy sổ" và bỏ chọn "Sổ sẵn"', () => {
    const r = res.glPendingBook
    assert.ok(r && r.posted, 'máy chủ giả không nhận được form ' + dump(r))
    assert.equal(raw(r).ok, true, dump(r))
    assert.deepEqual([r.posted.legal_book_type, r.posted.legal_book_status], ['cho-lay-so', ''])
  })
  check('guland: cho thuê căn hộ Hà Nội, chỉ có phường mới', () => {
    const c = res.glRent
    assert.equal(raw(c).ok, true, dump(c))
    const p = c.posted
    assert.deepEqual([p.method, p.bds_type, p.province_id, p.district_id, p.ward_id, p.road_id, p.address], ['2', '18', '01', '00166', '', '244791', 'Tòa A'])
    assert.deepEqual([p.size_floor_apartment, p.number_bed_room_apartment, p.number_bath_room, p.price, p.size, p.legal_book_type],
      ['75', '2', '2', '15000000', undefined, undefined])
  })
  check('guland: đường không có trong danh sách (trang bắt buộc) thì WP04, chưa gửi', () => {
    const c = res.glNoRoad
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).signal.message, 'Guland không có đường "Nguyễn Thị Thập" trong danh sách đường của khu vực này (Guland bắt buộc chọn đường trong danh sách)')
    assert.equal(begins(c), 0)
    assert.equal(c.posted, null)
  })
  check('guland: chưa đăng nhập WP01, thiếu liên hệ WP06, không tải được quận NET01, ảnh lỗi WP08', () => {
    assert.equal(raw(res.glLogin).signal.errorCode, 'err_web_post_login_required', dump(res.glLogin))
    assert.equal(raw(res.glContact).signal.errorCode, 'err_web_post_listing_invalid', dump(res.glContact))
    assert.equal(raw(res.glLoadError).signal.errorCode, 'err_network_offline', dump(res.glLoadError))
    assert.match(raw(res.glLoadError).signal.message, /Không tải được danh sách quận/)
    assert.equal(raw(res.glPhotoFail).signal.errorCode, 'err_web_post_photos', dump(res.glPhotoFail))
    assert.match(raw(res.glPhotoFail).signal.message, /Ảnh không đúng định dạng/)
    for (const c of [res.glLogin, res.glContact, res.glLoadError, res.glPhotoFail]) {
      assert.equal(begins(c), 0); assert.equal(c.posted, null); assert.equal(raw(c).phase, 'before_send')
    }
  })
  check('guland: trang báo tin trùng khi bấm gửi thì WP04, chưa gửi tin', () => {
    const c = res.glDup
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.equal(raw(c).signal.message, 'Tin đăng của bạn trùng với tin đã đăng trước đó')
    assert.equal(begins(c), 1)
    assert.equal(c.posted, null)
  })
  check('guland: trang từ chối sau khi gửi WP04', () => {
    const c = res.glRejected
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.equal(raw(c).signal.message, 'Tiêu đề không được chứa số điện thoại')
    assert.equal(begins(c), 1)
    assert.ok(c.posted, 'đã gửi form')
  })
  const MB = ['[engine] web_post_muaban_fill', '[engine] web_post_muaban_submit']
  const mb = res.mbPosted
  check('muaban: bỏ tin đang nhập dở, đăng được qua 2 block, chọn Tin miễn phí, đọc link tin', () => {
    assert.ok(mb, 'không có kết quả')
    assert.deepEqual(names(mb), MB, dump(mb))
    assert.equal(raw(mb).ok, true, dump(mb))
    assert.equal(begins(mb), 1)
    assert.deepEqual(raw(mb).data.listingPost, { site: 'muaban', listingPostId: 41, listingId: '90001234',
      link: 'https://muaban.net/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-id90001234', fee: null, siteStatus: null })
    assert.deepEqual(mb.mb.bought, { service: 'Tin miễn phí' })
    // Trang Thanh toán tổng 0 đ: bấm Thanh toán một lần (buy-cart), trang báo "Cảm ơn bạn đã mua dịch vụ".
    assert.deepEqual(mb.mb.paid, { total: 0 })
    assert.deepEqual(mb.mb.freeAsked, ['Bearer tok-fake'])
    assert.equal(mb.mb.streetsAdded, 0)
    assert.deepEqual(mb.cleaned, [3])
  })
  check('muaban: trang nhận đúng từng ô (tỉnh / quận / phường cũ, phường mới gợi ý, đường trong danh sách, số lẻ dấu phẩy)', () => {
    const r = mb.mb.created
    assert.ok(r, 'trang không tạo tin')
    assert.ok(!('title' in r && r.title === 'Tin cũ đang nhập dở'), 'còn nội dung của tin đang nhập dở')
    assert.deepEqual([r.category_id, r.city_id, r.district_id, r.ward_id, r.merge_ward_id, r.street_id, r.street_number],
      ['169', '30', '372', '11012', '11009', '86002', '12/3'])
    assert.deepEqual([r.property_subtype, r.legal_id, r.direction_id, r.furnishing], ['2522', '402', '416', '420'])
    assert.deepEqual([r.floors, r.living_area, r.land_area, r.width, r.length, r.price, r.bedroom, r.bathroom, r.road_width, r.negotiable],
      [3, 62.5, 80, 4, 15.5, 8500000000, 4, 3, 6, undefined])
    assert.equal(r.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ')
    assert.match(r.body, /^Nhà hẻm xe hơi đường Nguyễn Thị Thập/)
    assert.equal(r.images.length, 3)
  })
  check('muaban: đường không có trong danh sách thì ghi kèm số nhà, không bấm "Thêm tên đường"', () => {
    const c = res.mbNoStreet
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual([c.mb.created.street_id, c.mb.created.street_number, c.mb.created.street_name], [undefined, '12/3 Nguyễn Thị Thập', undefined])
    assert.equal(c.mb.streetsAdded, 0)
  })
  check('muaban: không có giá thì tích "Giá thỏa thuận"', () => {
    const c = res.mbNegotiable
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual([c.mb.created.negotiable, c.mb.created.price], [true, undefined])
  })
  check('muaban: cho thuê căn hộ Hà Nội', () => {
    const c = res.mbRent
    assert.equal(raw(c).ok, true, dump(c))
    const r = c.mb.created
    assert.deepEqual([r.category_id, r.city_id, r.district_id, r.ward_id, r.merge_ward_id, r.street_id, r.street_number],
      ['46', '24', '290', '3923', '16206', '12751', undefined])
    assert.deepEqual([r.property_subtype, r.living_area, r.price, r.bedroom, r.bathroom, r.furnishing, r.legal_id, r.land_area],
      ['2529', 75, 15000000, 2, 2, '420', undefined, undefined])
  })
  check('muaban: chưa đăng nhập WP01, thiếu liên hệ WP06, hết lượt Tin miễn phí WP10, không tải được phường NET01, ảnh lỗi WP08 (chưa tạo tin)', () => {
    assert.equal(raw(res.mbLogin).signal.errorCode, 'err_web_post_login_required', dump(res.mbLogin))
    assert.equal(raw(res.mbContact).signal.errorCode, 'err_web_post_listing_invalid', dump(res.mbContact))
    assert.equal(raw(res.mbQuota).signal.errorCode, 'err_web_post_site_quota', dump(res.mbQuota))
    assert.match(raw(res.mbQuota).signal.message, /hết lượt "Tin miễn phí", lượt mới từ 20\/12\/2026/)
    assert.equal(raw(res.mbLoadError).signal.errorCode, 'err_network_offline', dump(res.mbLoadError))
    assert.match(raw(res.mbLoadError).signal.message, /danh sách phường/)
    assert.equal(raw(res.mbPhotoFail).signal.errorCode, 'err_web_post_photos', dump(res.mbPhotoFail))
    assert.match(raw(res.mbPhotoFail).signal.message, /vượt quá dung lượng 6MB/)
    for (const c of [res.mbLogin, res.mbContact, res.mbQuota, res.mbLoadError, res.mbPhotoFail]) {
      assert.equal(begins(c), 0); assert.equal(c.mb.created, null); assert.equal(raw(c).phase, 'before_send')
    }
  })
  check('muaban: trang từ chối ở bước 1 thì WP04, chưa tạo tin', () => {
    const c = res.mbStep1Reject
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'before_send')
    assert.equal(raw(c).signal.message, 'Tiêu đề không được chứa số điện thoại')
    assert.equal(begins(c), 1)
    assert.equal(c.mb.bought, null)
  })
  check('muaban: bước 2 không có Tin miễn phí / tổng tiền khác 0 / trang chuyển sang thanh toán thì WP07, tin đã tạo, không mua dịch vụ', () => {
    for (const [c, re] of [[res.mbNoFree, /không còn "Tin miễn phí".*tin 90001234 đã tạo/], [res.mbFee, /đòi thanh toán 5\.000 đ.*tin 90001234 đã tạo/]]) {
      assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_payment_step', dump(c))
      assert.match(raw(c).signal.message, re)
      assert.equal(raw(c).phase, 'after_send')
      assert.equal(c.mb.bought, null)
    }
    const p = res.mbPay
    assert.equal(raw(p).signal && raw(p).signal.errorCode, 'err_web_post_payment_step', dump(p))
    assert.equal(raw(p).phase, 'after_send')
    assert.deepEqual(p.mb.bought, { service: 'Tin miễn phí' })
    assert.match(raw(p).signal.message, /50\.000 đ/)
    assert.equal(p.mb.paid, null, 'không bấm Thanh toán khi tổng khác 0 đ')
  })
  check('muaban: giao diện bước 2 cũ (.name / .total-value) vẫn đăng được', () => {
    const c = res.mbOldLayout
    assert.equal(raw(c).ok, true, dump(c))
    assert.deepEqual(c.mb.bought, { service: 'Tin miễn phí' })
    assert.equal(c.mb.paid, null)
    assert.equal(raw(c).data.listingPost.link, 'https://muaban.net/ban-nha-hem-xe-hoi-nguyen-thi-thap-quan-7-id90001234')
  })
  check('muaban: trang từ chối ở bước 2 thì WP04', () => {
    const c = res.mbRejected
    assert.equal(raw(c).signal && raw(c).signal.errorCode, 'err_web_post_site_rejected', dump(c))
    assert.equal(raw(c).phase, 'after_send')
    assert.equal(raw(c).signal.message, 'Tin đăng vi phạm quy định đăng tin')
  })
  // Kiểm trên trang lúc soạn tin (block web_post_<trang>_precheck, mục 12 của tài liệu đợt 3): không gửi gì lên trang.
  const notSent = (name, c) => {
    assert.ok(c, 'không có kết quả')
    assert.equal(c.success, true, String(c.error))
    const st = c.state || {}
    assert.ok(!st.submitted && !st.paid && !st.warned && !st.draftClicked && !st.posted && !(st.nextClicks > 0) && !(st.saveClicks > 0), `${name}: trang ghi lại thao tác gửi ${JSON.stringify(st).slice(0, 300)}`)
    assert.equal(c.posted, null, `${name}: máy chủ giả nhận form`)
    assert.equal(c.mb.created, null, `${name}: Mua Bán tạo tin`)
    assert.equal(c.mb.streetsAdded, 0, `${name}: bấm Thêm tên đường`)
    assert.equal(c.asked.length, 0, `${name}: hỏi mã an toàn`)
    assert.equal(c.alo.posted, false)
    assert.equal(c.gl.uploads, 0, `${name}: tải ảnh lên Guland`)
  }
  const pre = (name, expected, extra) => check(`kiểm trên trang: ${name}`, () => {
    const c = res[name]
    notSent(name, c)
    assert.equal(c.result.status, expected, JSON.stringify(c.output))
    if (extra) extra(c)
  })
  pre('preBdsOk', 'ok', c => assert.deepEqual(c.values, ['demand', 'province', 'district', 'oldWard', 'newWard', 'street', 'address']))
  pre('preBdsLogin', 'unchecked', c => assert.equal(c.result.reason, 'login'))
  pre('preBdsWard', 'address_not_found', c => {
    assert.equal(c.result.field, 'oldWard')
    assert.equal(c.result.value, 'Phường Không Có')
    assert.ok(c.result.options.includes('Phường Tân Phong'), JSON.stringify(c.result.options))
  })
  pre('preNtOk', 'ok')
  pre('preNtWard', 'address_not_found', c => { assert.equal(c.result.field, 'ward'); assert.ok(c.result.options.length > 0, JSON.stringify(c.result)) })
  pre('preNtStep', 'ok')
  pre('preNtStepWard', 'address_not_found', c => {
    assert.equal(c.result.field, 'ward')
    assert.deepEqual(c.result.options, ['Phường Bến Nghé', 'Phường Tân Phong', 'Phường Tân Hưng'])
  })
  pre('preAloOk', 'ok', c => assert.deepEqual(c.result.checked, ['contact', 'address']))
  pre('preAloLogin', 'unchecked', c => assert.equal(c.result.reason, 'login'))
  pre('preAloContact', 'contact_missing')
  pre('preAloWard', 'address_not_found', c => {
    assert.equal(c.result.field, 'oldWard')
    assert.deepEqual(c.result.options, ['Phường Tân Hưng', 'Phường Tân Phong'])
  })
  // Cafeland kiểm tin trùng bằng lệnh của trang (không chọn loại tin trên trang): đủ mã loại / tỉnh / tiêu đề / mô tả.
  pre('preCfOk', 'ok', c => {
    assert.deepEqual(c.result.checked, ['contact', 'duplicate'])
    assert.equal(c.cfDup.length, 1)
    assert.deepEqual([c.cfDup[0].cat_id, c.cfDup[0].type_id, c.cfDup[0].city_id], [1, 2, 79])
    assert.ok(String(c.cfDup[0].title).length >= 10 && String(c.cfDup[0].detail).length > 0, JSON.stringify(c.cfDup[0]))
  })
  pre('preCfDup', 'duplicate', c => assert.deepEqual(c.result.matches, [{ title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng', percent: 89 }]))
  pre('preAloQuota', 'ok', c => assert.equal(c.result.quota, 'tài khoản chưa được chứng thực chỉ đăng được 2 tin'))
  pre('preMbQuota', 'ok', c => { assert.ok(/^tài khoản hết lượt "Tin miễn phí", lượt mới từ 20\/12\/2026$/.test(c.result.quota), c.result.quota); assert.equal(c.mb.draft, null) })
  pre('preCfLogin', 'unchecked', c => assert.equal(c.result.reason, 'login'))
  pre('preCfContact', 'contact_missing')
  pre('preGlOk', 'ok', c => assert.deepEqual(c.result.checked, ['contact', 'address']))
  pre('preGlLogin', 'unchecked', c => assert.equal(c.result.reason, 'login'))
  pre('preGlContact', 'contact_missing')
  pre('preGlRoad', 'address_not_found', c => { assert.equal(c.result.field, 'street'); assert.equal(c.result.street, true) })
  // Bước kiểm không để lại nháp trên trình duyệt của tài khoản (trang thật lưu nháp vào localStorage khi chọn danh mục / địa điểm).
  pre('preMbOk', 'ok', c => { assert.deepEqual(c.result.checked, ['contact', 'address']); assert.equal(c.mb.draft, null) })
  pre('preMbLogin', 'unchecked', c => assert.equal(c.result.reason, 'login'))
  pre('preMbContact', 'contact_missing')
  pre('preMbWard', 'address_not_found', c => {
    assert.equal(c.result.field, 'oldWard'); assert.ok(c.result.options.length > 0, JSON.stringify(c.result)); assert.equal(c.mb.draft, null)
  })
  // Mua Bán cho ghi đường không có trong danh sách (ghi kèm số nhà lúc đăng): kiểm trên trang không chặn.
  pre('preMbNoStreet', 'ok', c => assert.equal(c.mb.draft, null))
  pre('preMbRestore', 'ok', c => assert.deepEqual(JSON.parse(c.mb.draft), { record: { title: 'Tin cũ đang nhập dở' } }))
  for (const [name, c] of Object.entries(res)) {
    if (c && c.precheck) console.log(`  ${name}: ${c.ms} ms, ${c.result.status}`)
    if (c && Array.isArray(c.blocks)) console.log(`  ${name}: ${c.ms} ms, ${c.blocks.map(b => `${b.name.replace('[engine] web_post_', '')} ${b.ms}ms`).join(', ')}`)
  }
  console.log(`listing-post electron: ${pass} đạt, ${fail} hỏng (${out})`)
  if (fail) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })

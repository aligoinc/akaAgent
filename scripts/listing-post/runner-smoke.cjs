#!/usr/bin/env node
// Bài kiểm một lượt data của chiến dịch đăng tin BĐS (src/main/engineAdapters/web/listingPostTarget.ts) với block giả và API lõi giả:
// thứ tự block, phí so với phí tối đa, dấu "sắp gửi" chỉ ghi ngay trước cú bấm gửi, mã lỗi WP01–WP08 và pha (trước khi gửi / đang gửi /
// sau khi gửi) của từng kết quả, dọn ảnh tạm. Kèm so mã lỗi / tên block giữa src/shared/listingPostRun.ts và bộ sinh V740.
// Không ra mạng, không cần DB.   node scripts/listing-post/runner-smoke.cjs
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-runner-'))
  const entry = path.join(dir, 'entry.ts')
  fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/main/engineAdapters/web/listingPostTarget.ts'))}
export * as shared from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPost.ts'))}
export * as run from ${JSON.stringify(path.join(ROOT, 'src/shared/listingPostRun.ts'))}
export * as precheck from ${JSON.stringify(path.join(ROOT, 'scripts/listing-post/precheck-blocks.ts'))}
`)
  const out = path.join(dir, 'bundle.cjs')
  buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' })
  return require(out)
}

const M = load()
const B = M.run.LISTING_POST_BLOCKS
const E = M.run.LISTING_POST_ERRORS

function sampleDraft(changes = {}) {
  let draft = M.shared.emptyListingDraft()
  const set = (key, value) => { draft = M.shared.setListingFieldByUser(draft, key, value).draft }
  const base = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Phường Tân Phong',
    ward: 'Phường Tân Hưng', street: 'Nguyễn Thị Thập', houseNumber: '12/3', area: '62,5', width: '4', length: '15,5', price: '8,5 tỷ',
    priceUnit: 'Tổng giá', legal: 'Sổ hồng', bedrooms: '4', bathrooms: '3', floors: '3', direction: 'Đông Nam', furniture: 'Đầy đủ',
    roadWidth: '6', frontage: '4',
    title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng',
    description: 'Nhà hẻm xe hơi đường Nguyễn Thị Thập, Quận 7. Diện tích 62m2, ngang 4m dài 15,5m, 1 trệt 2 lầu, 4 phòng ngủ, 3 vệ sinh. Sổ hồng riêng.'
      + ' Hẻm trước nhà rộng 6m, xe hơi vào tận cửa, gần chợ Tân Mỹ, trường học, bệnh viện. Khu dân cư an ninh, yên tĩnh, thuận tiện đi lại về trung tâm.' }
  for (const [key, value] of Object.entries({ ...base, ...changes })) if (value !== null) set(key, value)
  return { ...draft, photos: [1, 2, 3].map(i => ({ id: `p${i}`, name: `p${i}.jpg`, cloudUrl: `https://kho.test/p${i}.jpg`, source: { kind: 'user' } })) }
}

function campaignSettings(site, extra = {}, overrides = {}) {
  return {
    site, groupId: 'g1', listingPostId: 41, specVersion: 1, overrides,
    settings: { packageCode: 'normal', days: null, maxFeeVnd: 50000, posterType: site === 'nhatot' || site === 'guland' ? 'personal' : null, ...extra }
  }
}
// Muaban: tiêu đề tối đa 70 ký tự.
const MB_TITLE = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ'
const mbDraft = (changes = {}) => sampleDraft({ title: MB_TITLE, ...changes })
// Muaban: bán nhà cần "Sửa riêng" diện tích đất (anh chốt 09/12/2026: không lấy bằng diện tích của tin).
const MB_OVERRIDES = { landArea: '80' }
// Guland: nhà riêng để bán cần "Sửa riêng" diện tích đất ở + số năm xây.
const GL_OVERRIDES = { residentialArea: '62,5', builtYears: '5' }

/** API lõi giả: ghi lại dấu "sắp gửi" và kết quả. */
function fakeApi(opts = {}) {
  const events = []
  const success = () => ({ ok: true, dryRun: false, next: 'continue', pace: null, outcomes: [], target: { done: true, status: 'hoàn thành', note: null, schedule: null },
    campaign: { effect: 'none', note: null }, account: { effect: 'none', loginEffect: 'none' }, safety: [] })
  const controller = new AbortController()
  const api = {
    targetRunId: 7, leaseToken: 'lease', target: { id: 5, campaign_id: 9, name: 'Bán nhà Quận 7', phone: null, uid: opts.uid ?? 'listing:41', email: null },
    actions: {}, gateSettings: {}, signal: controller.signal,
    beginMilestone: async step => { events.push({ type: 'begin', step }); return opts.begin ?? 'ok' },
    reportMilestone: async (step, raw) => { events.push({ type: 'report', step, raw }); return success() },
    reportMilestones: async () => success(),
    claimExtraTargets: async () => ({ items: [] }), beginExtraMilestone: async () => 'ok', reportExtra: async () => success(),
    shouldStop: () => typeof opts.shouldStop === 'function' ? opts.shouldStop(events) : false,
    progress: (text, level) => events.push({ type: 'progress', text, level }),
    trace: () => undefined
  }
  return { api, events, controller }
}

const OK_BLOCKS = {
  [B.batdongsanFill]: () => ({ step: 2, done: ['demand'], skipped: [] }),
  [B.batdongsanPhotos]: () => ({ step: 3, count: 3 }),
  [B.batdongsanConfig]: () => ({ fee: 0, feeText: '0 đ', days: 15 }),
  [B.batdongsanSubmit]: () => ({ clicked: true, posted: true, listingId: '45678901', link: 'https://batdongsan.com.vn/ban-nha-rieng-pr45678901' }),
  [B.nhatotFill]: () => ({ ready: true, address: 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Tp Hồ Chí Minh' }),
  [B.nhatotSubmit]: () => ({ clicked: true, posted: true, listingId: '123456', link: 'https://www.nhatot.com/123456.htm' }),
  [B.alonhadatFill]: () => ({ ready: true, captcha: 'data:image/png;base64,AAAA', address: 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, Hồ Chí Minh' }),
  [B.alonhadatCaptcha]: input => input.code === 'K1' ? { match: true } : { match: false, captcha: 'data:image/png;base64,BBBB' },
  [B.alonhadatSubmit]: () => ({ clicked: true, posted: true, link: 'https://alonhadat.com.vn/quan-ly-ca-nhan.html' }),
  [B.cafelandFill]: () => ({ ready: true, fee: 0, address: 'Nguyễn Thị Thập, Tân Hưng, TP. Hồ Chí Minh' }),
  [B.cafelandSubmit]: () => ({ clicked: true, posted: true, listingId: '2345678', link: 'https://nhadat.cafeland.vn/ban-nha-rieng-2345678.html' }),
  [B.gulandFill]: () => ({ ready: true, address: 'Đường Nguyễn Thị Thập, Phường Tân Phong, Quận 7, TP. Hồ Chí Minh', done: [], count: 3 }),
  [B.gulandSubmit]: () => ({ clicked: true, posted: true, listingId: '4567890', link: 'https://guland.vn/tin-da-dang-1/mua-ban-bat-dong-san?post_id=4567890' }),
  [B.muabanFill]: () => ({ ready: true, address: 'TP.HCM, Quận 7, Phường Tân Phong, Nguyễn Thị Thập', merged: 'Phường Tân Hưng, TP.HCM', streetChosen: true, count: 3 }),
  [B.muabanSubmit]: () => ({ clicked: true, created: true, posted: true, listingId: '71427674',
    link: 'https://muaban.net/bat-dong-san/ban-nha-hem-ngo-quan-7-ho-chi-minh/ban-nha-hem-xe-hoi-id71427674' })
}

async function runCase(site, opts = {}) {
  const { api, events, controller } = fakeApi(opts)
  const calls = []
  const cleaned = []
  const blocks = { ...OK_BLOCKS, ...(opts.blocks || {}) }
  const spec = site === 'batdongsan' ? M.shared.BATDONGSAN_SPEC : site === 'alonhadat' ? M.shared.ALONHADAT_SPEC
    : site === 'cafeland' ? M.shared.CAFELAND_SPEC : site === 'guland' ? M.shared.GULAND_SPEC : site === 'muaban' ? M.shared.MUABAN_SPEC : M.shared.NHATOT_SPEC
  const asked = []
  const draft = opts.draft ?? (site === 'muaban' ? mbDraft() : sampleDraft())
  const deps = {
    api, site, actionCode: `web_post_${site}`, actionName: 'Đăng tin',
    settings: opts.settings === undefined ? campaignSettings(site, opts.extraSettings, site === 'muaban' ? MB_OVERRIDES : {}) : opts.settings,
    spec: opts.spec === undefined ? spec : opts.spec,
    loadListing: async id => { events.push({ type: 'load', id }); return opts.listing === null ? null : { id, draft, media: draft.photos } },
    preparePhotos: async photos => {
      if (opts.photosError) throw new Error(opts.photosError)
      return { paths: photos.map(p => `/tmp/${p.name}`), cleanup: () => cleaned.push(photos.length) }
    },
    ...(opts.track ? { trackReview: async posted => {
      events.push({ type: 'track', posted })
      if (opts.track === 'throw') throw new Error('mất mạng')
    } } : {}),
    ...(opts.noCaptcha ? {} : { askCaptcha: async request => {
      asked.push(request)
      const answers = opts.answers || ['K1']
      return answers[Math.min(request.attempt, answers.length - 1)]
    } }),
    ...(opts.dryRun ? { stopBeforeSubmit: true, onDryRunStep: block => events.push({ type: 'dry', block }) } : {}),
    ...(opts.evidence ? { captureEvidence: async failure => {
      events.push({ type: 'evidence', failure })
      if (opts.evidence === 'throw') throw new Error('không chụp được')
      return opts.evidence === 'none' ? null : 'shot-1'
    } } : {}),
    runBlock: async (name, input) => {
      calls.push({ name, input })
      if (opts.abortAt === name) controller.abort()
      const fn = blocks[name]
      if (!fn) return { ok: false, error: 'không có block giả ' + name }
      const out = await fn(input)
      if (out && out.__error) return { ok: false, error: out.__error }
      return { ok: true, output: out }
    }
  }
  const end = await M.runListingPostTarget(deps)
  const reports = events.filter(e => e.type === 'report')
  const begins = events.filter(e => e.type === 'begin')
  return { end, events, calls, reports, begins, cleaned, asked, raw: reports[0] && reports[0].raw, names: calls.map(c => c.name) }
}

const errorOf = raw => raw && raw.signal && raw.signal.errorCode
const submitIndex = (r, name) => r.events.findIndex(e => e.type === 'begin') < r.events.length

async function main() {
  // 1. Batdongsan chạy trọn
  await check('batdongsan đăng được', async () => {
    const r = await runCase('batdongsan')
    assert.deepEqual(r.names, [B.batdongsanFill, B.batdongsanPhotos, B.batdongsanConfig, B.batdongsanSubmit])
    assert.equal(r.begins.length, 1)
    // Dấu "sắp gửi" ghi sau bước cấu hình, trước cú bấm gửi.
    const beginAt = r.events.findIndex(e => e.type === 'begin')
    const feeAt = r.events.findIndex(e => e.type === 'progress' && /phí đăng tin/i.test(e.text))
    assert.ok(feeAt >= 0 && feeAt < beginAt, 'báo phí trước dấu sắp gửi')
    assert.equal(r.reports.length, 1)
    assert.equal(r.raw.ok, true)
    assert.match(r.raw.customerLog, /Batdongsan, đang chờ duyệt: https:\/\/batdongsan\.com\.vn\/ban-nha-rieng-pr45678901/)
    assert.deepEqual(r.raw.data.listingPost, { site: 'batdongsan', listingPostId: 41, listingId: '45678901', link: 'https://batdongsan.com.vn/ban-nha-rieng-pr45678901', fee: 0, siteStatus: null })
    assert.deepEqual(r.end, { done: true })
    assert.deepEqual(r.cleaned, [3])
    const fill = r.calls[0].input
    assert.equal(fill.values.propertyType.code, '41')
    assert.equal(fill.values.priceUnit.code, '1')
    assert.equal(fill.values.direction.code, '8')
    assert.equal(fill.typed.area, '62,5')
    assert.equal(fill.typed.price, '8500000000')
    assert.deepEqual(r.calls[1].input.paths, ['/tmp/p1.jpg', '/tmp/p2.jpg', '/tmp/p3.jpg'])
    assert.deepEqual(r.calls[2].input, { packageType: '5', days: 15 })
    assert.equal(r.calls[3].input.resultWaitMs, 90000)
  })

  // 2. Phí
  await check('phí vượt mức tối đa: WP03, không ghi dấu, không bấm gửi', async () => {
    const r = await runCase('batdongsan', { blocks: { [B.batdongsanConfig]: () => ({ fee: 66150, feeText: '66.150 đ' }) } })
    assert.equal(errorOf(r.raw), E.feeOverMax.code)
    assert.equal(r.raw.phase, 'before_send')
    assert.equal(r.begins.length, 0)
    assert.ok(!r.names.includes(B.batdongsanSubmit))
    assert.match(r.raw.signal.message, /66\.150 đ.*50\.000 đ/)
  })
  await check('chưa đặt phí tối đa: bộ kiểm chặn trước khi mở trang (WP06)', async () => {
    const r = await runCase('batdongsan', { extraSettings: { maxFeeVnd: null } })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.match(r.raw.signal.message, /Chưa đặt phí tối đa/)
    assert.equal(r.calls.length, 0)
  })
  await check('phí tối đa 0 đ mà trang báo phí 0 đ: đăng được', async () => {
    const r = await runCase('batdongsan', { extraSettings: { maxFeeVnd: 0 } })
    assert.equal(r.raw.ok, true)
  })
  await check('phí bằng mức tối đa vẫn đăng', async () => {
    const r = await runCase('batdongsan', { blocks: { [B.batdongsanConfig]: () => ({ fee: 50000 }) } })
    assert.equal(r.raw.ok, true)
  })
  await check('không đọc được phí: WP05 trước khi gửi', async () => {
    const r = await runCase('batdongsan', { blocks: { [B.batdongsanConfig]: () => ({ layoutChanged: true, field: 'fee' }) } })
    assert.equal(errorOf(r.raw), E.layoutChanged.code)
    assert.equal(r.raw.phase, 'before_send')
  })
  await check('không có lựa chọn số ngày: WP05', async () => {
    const r = await runCase('batdongsan', { extraSettings: { days: 30 }, blocks: { [B.batdongsanConfig]: () => ({ daysNotFound: 30, durations: [15] }) } })
    assert.equal(errorOf(r.raw), E.layoutChanged.code)
    assert.match(r.raw.signal.message, /30 ngày/)
  })

  // 3. Dừng trước khi gửi
  const before = [
    ['chưa đăng nhập', { [B.batdongsanFill]: () => ({ loginRequired: true }) }, E.loginRequired.code],
    ['trang đòi xác minh', { [B.batdongsanFill]: () => ({ challenge: true, title: 'Chờ một chút' }) }, 'err_web_scan_challenge'],
    ['trang không có địa chỉ', { [B.batdongsanFill]: () => ({ addressNotFound: 'ward', detail: 'not_found' }) }, E.siteRejected.code],
    ['trang báo ô sai', { [B.batdongsanFill]: () => ({ errors: ['Vui lòng nhập tiêu đề'] }) }, E.siteRejected.code],
    ['trang đổi giao diện', { [B.batdongsanFill]: () => ({ layoutChanged: true, field: 'title' }) }, E.layoutChanged.code],
    ['ảnh bị từ chối', { [B.batdongsanPhotos]: () => ({ errors: ['Ảnh quá nhỏ'] }) }, E.photos.code],
    ['lỗi mạng khi mở trang', { [B.batdongsanFill]: () => ({ __error: 'net::ERR_CONNECTION_RESET loading https://batdongsan.com.vn' }) }, 'err_network_offline'],
    ['block lỗi khác', { [B.batdongsanFill]: () => ({ __error: 'TypeError: x is undefined' }) }, 'err_undefined']
  ]
  for (const [name, blocks, code] of before) {
    await check(`dừng trước khi gửi: ${name}`, async () => {
      const r = await runCase('batdongsan', { blocks })
      assert.equal(errorOf(r.raw), code)
      assert.equal(r.raw.phase, 'before_send')
      assert.equal(r.begins.length, 0)
      assert.ok(!r.names.includes(B.batdongsanSubmit))
      assert.deepEqual(r.cleaned, [3], 'dọn ảnh tạm')
    })
  }
  await check('không chuẩn bị được ảnh: WP08, không chạy block nào', async () => {
    const r = await runCase('batdongsan', { photosError: 'Ảnh không còn trên kho' })
    assert.equal(errorOf(r.raw), E.photos.code)
    assert.equal(r.calls.length, 0)
    assert.match(r.raw.signal.message, /không còn trên kho/)
  })
  await check('tin gốc không còn: WP06', async () => {
    const r = await runCase('batdongsan', { listing: null })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.equal(r.calls.length, 0)
  })
  await check('chiến dịch thiếu cấu hình: WP06', async () => {
    const r = await runCase('batdongsan', { settings: null })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })
  await check('cấu hình của trang khác: WP06', async () => {
    const r = await runCase('batdongsan', { settings: campaignSettings('nhatot') })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })
  await check('data không khớp tin: WP06', async () => {
    const r = await runCase('batdongsan', { uid: 'listing:99' })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })
  await check('tin thiếu ô bắt buộc của trang: WP06 kèm lý do', async () => {
    const draft = sampleDraft()
    const bare = M.shared.setListingFieldByUser(draft, 'title', '').draft
    const r = await runCase('batdongsan', { draft: bare })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.ok(r.raw.signal.message.length > 0)
    assert.equal(r.calls.length, 0)
  })
  await check('dừng lượt trước cú bấm gửi: RUN01, không ghi dấu', async () => {
    const r = await runCase('batdongsan', { shouldStop: events => events.some(e => e.type === 'progress' && /phí/i.test(e.text)) })
    assert.equal(errorOf(r.raw), 'err_engine_cancelled')
    assert.equal(r.raw.phase, 'before_send')
    assert.equal(r.begins.length, 0)
  })
  await check('DB không cho ghi dấu: báo chưa gửi, không bấm', async () => {
    const r = await runCase('batdongsan', { begin: { refused: 'limit' } })
    assert.equal(r.raw.ok, false)
    assert.equal(r.raw.phase, 'before_send')
    assert.ok(!r.names.includes(B.batdongsanSubmit))
  })
  await check('mất lease lúc ghi dấu: dừng lượt, không bấm', async () => {
    const r = await runCase('batdongsan', { begin: { stop: true, reason: 'ownership_lost' } })
    assert.equal(r.end.stop, true)
    assert.equal(r.reports.length, 0)
    assert.ok(!r.names.includes(B.batdongsanSubmit))
  })

  // 4. Sau cú bấm gửi
  const after = [
    ['không bấm được nút gửi', () => ({ notClicked: true, notFound: true }), E.layoutChanged.code, 'before_send'],
    ['nút gửi bị khoá vì ô sai', () => ({ notClicked: true, disabled: true, errors: ['Thiếu mô tả'] }), E.siteRejected.code, 'before_send'],
    ['không đủ số dư', () => ({ clicked: true, needsTopUp: true }), E.balance.code, 'before_send'],
    ['trang báo lỗi lúc gửi', () => ({ clicked: true, siteError: 'Tin đăng trùng' }), E.siteRejected.code, 'after_send'],
    ['trang còn bước thanh toán', () => ({ clicked: true, payStep: true, fee: 66150 }), E.payStep.code, 'after_send'],
    ['không thấy kết quả', () => ({ clicked: true, timedOut: true, url: 'https://batdongsan.com.vn/nguoi-ban/dang-tin' }), 'err_engine_unknown_delivery', 'in_flight'],
    ['trang đòi xác minh sau khi gửi', () => ({ clicked: true, challenge: true }), 'err_web_scan_challenge', 'in_flight'],
    ['block gửi lỗi', () => ({ __error: 'Execution context was destroyed' }), 'err_engine_unknown_delivery', 'in_flight']
  ]
  for (const [name, submit, code, phase] of after) {
    await check(`sau cú bấm: ${name}`, async () => {
      const r = await runCase('batdongsan', { blocks: { [B.batdongsanSubmit]: submit } })
      assert.equal(r.begins.length, 1)
      assert.equal(errorOf(r.raw), code)
      assert.equal(r.raw.phase, phase)
      assert.equal(r.reports.length, 1)
      assert.deepEqual(r.cleaned, [3])
    })
  }
  await check('huỷ lượt trong lúc gửi: không rõ kết quả, không gửi lại', async () => {
    const r = await runCase('batdongsan', { abortAt: B.batdongsanSubmit, blocks: { [B.batdongsanSubmit]: () => ({ __error: 'Block bị huỷ' }) } })
    assert.equal(errorOf(r.raw), 'err_engine_interrupted_while_sending')
    assert.equal(r.raw.phase, 'in_flight')
  })

  // 5. Nhà Tốt
  await check('nhà tốt đăng được', async () => {
    const r = await runCase('nhatot')
    assert.deepEqual(r.names, [B.nhatotFill, B.nhatotSubmit])
    const fill = r.calls[0].input
    assert.equal(fill.poster, 'Cá nhân')
    // Nhà Tốt nhận phần thập phân bằng dấu phẩy.
    assert.equal(fill.typed.length, '15,5')
    assert.equal(fill.typed.houseNumber, '12/3')
    assert.equal(fill.values.category.value, 'Nhà ở')
    assert.equal(r.raw.ok, true)
    assert.equal(r.raw.data.listingPost.link, 'https://www.nhatot.com/123456.htm')
    assert.equal(r.raw.data.listingPost.fee, null)
  })
  await check('nhà tốt: form báo ô sai lúc bấm Đăng tin là WP04 trước khi gửi (tin chưa gửi)', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotSubmit]: () => ({ clicked: true, siteError: 'Diện tích đất: Phần thập phân được ngăn cách bởi dấu phẩy', formErrors: true }) } })
    assert.equal(errorOf(r.raw), E.siteRejected.code, JSON.stringify(r.raw))
    assert.equal(r.raw.phase, 'before_send')
  })
  await check('nhà tốt: đơn hàng khác 0 đ thì WP07, ghi mã tin đã tạo', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotSubmit]: () => ({ clicked: true, payStep: true, fee: 15000, listingId: '180641391' }) } })
    assert.equal(errorOf(r.raw), E.payStep.code, JSON.stringify(r.raw))
    assert.equal(r.raw.phase, 'after_send')
    assert.match(r.raw.signal.message, /15\.000 đ; tin 180641391 đã tạo, chưa hiển thị$/)
  })
  await check('trạng thái duyệt: đăng xong ghi tin để theo dõi, sau khi đã báo kết quả', async () => {
    const r = await runCase('nhatot', { track: true })
    const reportAt = r.events.findIndex(e => e.type === 'report')
    const trackAt = r.events.findIndex(e => e.type === 'track')
    assert.ok(reportAt >= 0 && trackAt > reportAt, JSON.stringify(r.events.map(e => e.type)))
    const posted = r.events[trackAt].posted
    assert.deepEqual({ ...posted, title: undefined }, { listingPostId: 41, listingId: '123456', link: 'https://www.nhatot.com/123456.htm', siteStatus: null,
      title: undefined, unpaid: false })
    assert.match(posted.title, /^Bán nhà hẻm xe hơi/)
  })
  await check('trạng thái duyệt: tin đã tạo mà chờ thanh toán ghi theo dõi kiểu chờ thanh toán; không có mã tin thì không ghi', async () => {
    const r = await runCase('nhatot', { track: true, blocks: { [B.nhatotSubmit]: () => ({ clicked: true, payStep: true, fee: 15000, listingId: '180641391' }) } })
    const tracked = r.events.filter(e => e.type === 'track')
    assert.equal(tracked.length, 1)
    assert.equal(tracked[0].posted.listingId, '180641391')
    assert.equal(tracked[0].posted.unpaid, true)
    const none = await runCase('nhatot', { track: true, blocks: { [B.nhatotSubmit]: () => ({ clicked: true, payStep: true, fee: 15000 }) } })
    assert.equal(none.events.filter(e => e.type === 'track').length, 0)
    const failed = await runCase('nhatot', { track: true, blocks: { [B.nhatotSubmit]: () => ({ clicked: true, siteError: 'Tin trùng' }) } })
    assert.equal(failed.events.filter(e => e.type === 'track').length, 0)
  })
  await check('trạng thái duyệt: ghi theo dõi lỗi thì kết quả của tin không đổi', async () => {
    const warn = console.warn
    console.warn = () => {}
    try {
      const r = await runCase('nhatot', { track: 'throw' })
      assert.equal(r.raw.ok, true)
      assert.equal(r.events.filter(e => e.type === 'track').length, 1)
      assert.equal(r.end && r.end.ok !== false, true, JSON.stringify(r.end))
    } finally { console.warn = warn }
  })
  await check('nhà tốt: ảnh lỗi là WP08', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotFill]: () => ({ errors: ['Ảnh vượt dung lượng'] }) } })
    assert.equal(errorOf(r.raw), E.photos.code)
  })
  await check('nhà tốt: ô sai là WP04', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotFill]: () => ({ errors: ['Tiêu đề quá ngắn'] }) } })
    assert.equal(errorOf(r.raw), E.siteRejected.code)
  })
  await check('nhà tốt: không thấy tên đường là WP04', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotFill]: () => ({ addressNotFound: 'street', options: [] }) } })
    assert.equal(errorOf(r.raw), E.siteRejected.code)
    assert.match(r.raw.signal.message, /Nhà Tốt không có địa chỉ/)
  })
  await check('nhà tốt đòi thanh toán sau khi bấm: WP07', async () => {
    const r = await runCase('nhatot', { blocks: { [B.nhatotSubmit]: () => ({ clicked: true, payStep: true, fee: 25000 }) } })
    assert.equal(errorOf(r.raw), E.payStep.code)
    assert.match(r.raw.signal.message, /25\.000 đ/)
  })

  // 6. Alonhadat: mã an toàn khách gõ
  await check('alonhadat đăng được: hỏi mã một lần, kiểm mã rồi mới ghi dấu', async () => {
    const r = await runCase('alonhadat')
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.deepEqual(r.names, [B.alonhadatFill, B.alonhadatCaptcha, B.alonhadatSubmit])
    assert.deepEqual(r.asked.map(a => [a.site, a.attempt, a.image]), [['alonhadat', 0, 'data:image/png;base64,AAAA']])
    const begin = r.events.findIndex(e => e.type === 'begin')
    assert.ok(begin > -1 && r.calls.length === 3)
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.code, fill.values.propertyType.code, fill.values.priceUnit.code, fill.values.direction.code, fill.values.legal.code],
      ['1', '2', '1', '5', '1'])
    assert.deepEqual([fill.typed.area, fill.typed.price, fill.typed.width, fill.typed.length, fill.typed.roadWidth, fill.typed.floors, fill.typed.bedrooms],
      ['63', '8500000', '4', '15.5', '6', '3', '4'])
    assert.equal(r.raw.data.listingPost.link, 'https://alonhadat.com.vn/quan-ly-ca-nhan.html')
  })
  await check('alonhadat: block tìm được mã tin trong Quản lý tin thì ghi tin để theo dõi; không có mã thì không', async () => {
    const r = await runCase('alonhadat', { track: true, blocks: { [B.alonhadatSubmit]: () => ({ clicked: true, posted: true, listingId: '19272090',
      link: 'https://alonhadat.com.vn/ban-nha-19272090.html', siteStatus: 'Chờ duyệt' }) } })
    assert.equal(r.raw.ok, true)
    assert.equal(r.raw.data.listingPost.listingId, '19272090')
    const tracked = r.events.filter(e => e.type === 'track')
    assert.equal(tracked.length, 1)
    assert.deepEqual([tracked[0].posted.listingId, tracked[0].posted.link, tracked[0].posted.siteStatus, tracked[0].posted.unpaid],
      ['19272090', 'https://alonhadat.com.vn/ban-nha-19272090.html', 'Chờ duyệt', false])
    const none = await runCase('alonhadat', { track: true })
    assert.equal(none.events.filter(e => e.type === 'track').length, 0)
  })
  await check('alonhadat: gõ sai thì hỏi lại bằng ảnh mã mới', async () => {
    const r = await runCase('alonhadat', { answers: ['SAI', 'K1'] })
    assert.equal(r.raw.ok, true)
    assert.deepEqual(r.asked.map(a => [a.attempt, a.image]), [[0, 'data:image/png;base64,AAAA'], [1, 'data:image/png;base64,BBBB']])
  })
  for (const [name, opts, message] of [
    ['khách bấm Để sau', { answers: [null] }, /chưa ai nhập/],
    ['không có cửa sổ hỏi mã (App Server)', { noCaptcha: true }, /chưa ai nhập/],
    ['gõ sai 3 lần', { answers: ['SAI'] }, /3 lần/]
  ]) {
    await check(`alonhadat: ${name} thì WP09, không ghi dấu, không bấm gửi`, async () => {
      const r = await runCase('alonhadat', opts)
      assert.equal(errorOf(r.raw), E.captcha.code)
      assert.equal(r.raw.phase, 'before_send')
      assert.equal(r.begins.length, 0)
      assert.ok(!r.names.includes(B.alonhadatSubmit))
      assert.match(r.raw.signal.message, message)
    })
  }
  for (const [name, out, code] of [
    ['hết lượt đăng của trang', { quota: true }, E.siteQuota.code],
    ['tài khoản thiếu tên / SĐT liên hệ', { contactMissing: true }, E.listingInvalid.code],
    ['chưa đăng nhập', { loginRequired: true }, E.loginRequired.code],
    ['không có quận của tin', { addressNotFound: 'Quận 99' }, E.siteRejected.code],
    ['trang báo ô sai', { errors: ['Tiêu đề từ 30 - 90 ký tự'] }, E.siteRejected.code],
    ['ảnh quá lớn', { errors: ['Tổng dung lượng ảnh 31 MB, Alonhadat nhận tối đa 29 MB'] }, E.photos.code]
  ]) {
    await check(`alonhadat: ${name}`, async () => {
      const r = await runCase('alonhadat', { blocks: { [B.alonhadatFill]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, 'before_send')
      assert.deepEqual(r.asked, [])
    })
  }
  for (const [name, out, code, phase] of [
    ['trang báo mã sai lúc gửi', { notClicked: true, captchaWrong: true }, E.captcha.code, 'before_send'],
    ['trang đòi đăng nhập lúc gửi', { notClicked: true, loginRequired: true }, E.loginRequired.code, 'before_send'],
    ['trang từ chối trước khi gửi form', { notClicked: true, errors: ['Chưa chọn đường/phố'] }, E.siteRejected.code, 'before_send'],
    ['bấm rồi trang không gửi form', { clicked: true, timedOut: true, submitted: false }, E.layoutChanged.code, 'before_send'],
    ['đã gửi form, trang từ chối', { clicked: true, siteError: 'Tin đăng bị trùng' }, E.siteRejected.code, 'after_send'],
    ['đã gửi form, không thấy kết quả', { clicked: true, timedOut: true, submitted: true }, 'err_engine_unknown_delivery', 'in_flight']
  ]) {
    await check(`alonhadat sau cú bấm: ${name}`, async () => {
      const r = await runCase('alonhadat', { blocks: { [B.alonhadatSubmit]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, phase)
      assert.equal(r.begins.length, 1)
    })
  }
  await check('alonhadat: luật SĐT của trang (bỏ mọi ký tự khác chữ / số)', async () => {
    assert.equal(M.shared.textHasPhoneStrict('Liên hệ 0 9 1 2 3 4 5 6 7 8'), true)
    assert.equal(M.shared.textHasPhoneStrict('Giá 100.000.000.000 đồng'), true)
    assert.equal(M.shared.textHasPhoneStrict('Nhà 1 trệt 2 lầu, 4 phòng ngủ, diện tích 62m2'), false)
    assert.equal(M.shared.textHasPhoneStrict('0912345'), false)
  })

  // 6b. Cafeland: không mã an toàn, chỉ đăng Tin Thường miễn phí
  await check('cafeland đăng được (bán)', async () => {
    const r = await runCase('cafeland', { noCaptcha: true })
    assert.deepEqual(r.names, [B.cafelandFill, B.cafelandSubmit])
    assert.equal(r.begins.length, 1)
    assert.equal(r.raw.ok, true)
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.code, fill.values.category.code, fill.values.direction.code, fill.values.legal.code, fill.values.furniture.code],
      ['sale', '1-2', '6', '1', '3'])
    assert.deepEqual([fill.values.province.value, fill.values.ward.value, fill.values.street.value], ['Hồ Chí Minh', 'Phường Tân Hưng', 'Nguyễn Thị Thập'])
    // Nhà riêng: phòng ngủ không bắt buộc ở Cafeland nên nằm ở ô bedroomsOther (block điền vào ô "Phòng ngủ" của trang).
    assert.deepEqual([fill.typed.area, fill.typed.price, fill.typed.width, fill.typed.length, fill.typed.bedrooms, fill.typed.bedroomsOther, fill.typed.bathrooms,
      fill.typed.houseNumber], ['62.5', '8500000000', '4', '15.5', undefined, '4', '3', '12/3'])
    assert.equal(fill.values.floors.value, 3)
    assert.equal(fill.values.roadWidth.value, 6)
    assert.equal(r.raw.data.listingPost.listingId, '2345678')
    assert.equal(r.raw.data.listingPost.fee, 0)
    // Block gửi nhận tiêu đề để chọn đúng hàng trong Quản lý tin.
    assert.equal(r.calls[1].input.title, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7, 62m2, 4 phòng ngủ, sổ hồng riêng')
  })
  await check('cafeland: trạng thái trang ghi trong kết quả (Quản lý tin)', async () => {
    const r = await runCase('cafeland', { noCaptcha: true, blocks: { [B.cafelandSubmit]: () => ({ clicked: true, posted: true, listingId: '3199459',
      link: 'https://nhadat.cafeland.vn/ban-nha-3199459.html', siteStatus: 'Chờ duyệt' }) } })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.raw.data.listingPost.siteStatus, 'Chờ duyệt')
  })
  await check('cafeland cho thuê căn hộ: loại 3-5, giá theo tháng', async () => {
    const draft = sampleDraft({ deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', priceUnit: 'Mỗi tháng', price: '15 triệu' })
    const r = await runCase('cafeland', { noCaptcha: true, draft })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.code, fill.values.category.code, fill.typed.price], ['rent', '3-5', '15000000'])
    // Căn hộ: trang bắt buộc phòng ngủ (ô bedrooms của app bắt buộc).
    assert.deepEqual([fill.typed.bedrooms, fill.typed.bedroomsOther], ['4', undefined])
    const noBed = await runCase('cafeland', { noCaptcha: true, draft: sampleDraft({ deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', priceUnit: 'Mỗi tháng',
      price: '15 triệu', bedrooms: null }) })
    assert.equal(errorOf(noBed.raw), E.listingInvalid.code)
    assert.deepEqual(noBed.names, [])
  })
  await check('cafeland cho thuê phòng trọ / văn phòng: ô riêng của trang bắt buộc, thiếu thì WP06 không mở trang', async () => {
    const room = sampleDraft({ deal: 'Cho thuê', propertyType: 'Phòng trọ', priceUnit: 'Mỗi tháng', price: '3,5 triệu', bedrooms: null })
    let r = await runCase('cafeland', { noCaptcha: true, draft: room })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.deepEqual(r.names, [])
    r = await runCase('cafeland', { noCaptcha: true, draft: room, settings: campaignSettings('cafeland', undefined, { maxOccupants: '3' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.deepEqual([r.calls[0].input.values.category.code, r.calls[0].input.typed.maxOccupants], ['3-15', '3'])
    const office = sampleDraft({ deal: 'Cho thuê', propertyType: 'Văn phòng', priceUnit: 'Mỗi tháng', price: '50 triệu', bedrooms: null })
    r = await runCase('cafeland', { noCaptcha: true, draft: office })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    r = await runCase('cafeland', { noCaptcha: true, draft: office, settings: campaignSettings('cafeland', undefined, { minLeaseTerm: '12' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.deepEqual([r.calls[0].input.values.category.code, r.calls[0].input.typed.minLeaseTerm], ['3-6', '12'])
  })
  await check('cafeland giá mỗi m²: gõ tổng giá; thoả thuận: không gõ giá', async () => {
    let r = await runCase('cafeland', { noCaptcha: true, draft: sampleDraft({ priceUnit: 'Mỗi m²', price: '100 triệu', area: '60' }) })
    assert.equal(r.calls[0].input.typed.price, '6000000000')
    r = await runCase('cafeland', { noCaptcha: true, draft: sampleDraft({ priceUnit: 'Thoả thuận', price: null }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.values.price, undefined)
    assert.equal(r.calls[0].input.typed.price, undefined)
  })
  await check('cafeland: tin thiếu phường / xã mới thì WP06, không mở trang', async () => {
    const r = await runCase('cafeland', { noCaptcha: true, draft: sampleDraft({ ward: null }) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.deepEqual(r.names, [])
  })
  await check('cafeland: văn phòng để bán không có loại trên trang thì WP06', async () => {
    const r = await runCase('cafeland', { noCaptcha: true, draft: sampleDraft({ propertyType: 'Văn phòng' }) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })
  for (const [name, out, code] of [
    ['trang báo phí khác 0', { ready: true, fee: 30000 }, E.feeOverMax.code],
    ['không đọc được phí', { ready: true }, E.layoutChanged.code],
    ['chưa đăng nhập', { loginRequired: true }, E.loginRequired.code],
    ['thiếu tên / SĐT liên hệ', { contactMissing: true }, E.listingInvalid.code],
    ['không có phường của tin', { addressNotFound: 'Phường Tân Hưng' }, E.siteRejected.code],
    ['trang không tải được danh sách địa điểm', { loadError: 'Không tải được danh sách Phường/Xã.' }, 'err_network_offline'],
    ['nội dung trùng tin khác', { errors: ['Nội dung tương tự tin đã có, vui lòng sửa trước khi tiếp tục.'] }, E.siteRejected.code],
    ['trang không nhận ảnh', { errors: ['Vui lòng tải lên ít nhất một hình ảnh bất động sản.'] }, E.photos.code],
    ['trang đổi giao diện', { layoutChanged: true, field: 'address' }, E.layoutChanged.code]
  ]) {
    await check(`cafeland: ${name}`, async () => {
      const r = await runCase('cafeland', { noCaptcha: true, blocks: { [B.cafelandFill]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, 'before_send')
      assert.equal(r.begins.length, 0)
      assert.ok(!r.names.includes(B.cafelandSubmit))
    })
  }
  for (const [name, out, code, phase] of [
    ['trang báo ô sai, chưa gửi', { notClicked: true, errors: ['Giá bán chưa hợp lệ.'] }, E.siteRejected.code, 'before_send'],
    ['bấm rồi trang không gửi form', { clicked: true, timedOut: true, submitted: false }, E.layoutChanged.code, 'before_send'],
    ['đã gửi form, trang báo lỗi', { clicked: true, siteError: 'Tin đăng bị trùng vị trí' }, E.siteRejected.code, 'after_send'],
    ['đã gửi form, không thấy kết quả', { clicked: true, timedOut: true, submitted: true }, 'err_engine_unknown_delivery', 'in_flight']
  ]) {
    await check(`cafeland sau cú bấm: ${name}`, async () => {
      const r = await runCase('cafeland', { noCaptcha: true, blocks: { [B.cafelandSubmit]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, phase)
      assert.equal(r.begins.length, 1)
    })
  }

  // 6b. Guland
  await check('guland đăng được (bán nhà riêng)', async () => {
    const r = await runCase('guland', { noCaptcha: true, settings: campaignSettings('guland', {}, GL_OVERRIDES) })
    assert.deepEqual(r.names, [B.gulandFill, B.gulandSubmit])
    assert.equal(r.begins.length, 1)
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.equal(fill.poster, 'Chính chủ')
    assert.deepEqual([fill.values.deal.code, fill.values.category.code, fill.values.direction.code, fill.values.legal.code, fill.values.furniture.code],
      ['1', '34', '6', 'so-hong', 'day-du'])
    assert.deepEqual([fill.values.province.value, fill.values.district.value, fill.values.oldWard.value, fill.values.ward.value, fill.values.street.value],
      ['Hồ Chí Minh', 'Quận 7', 'Phường Tân Phong', 'Phường Tân Hưng', 'Nguyễn Thị Thập'])
    assert.deepEqual([fill.typed.area, fill.typed.residentialArea, fill.typed.width, fill.typed.length, fill.typed.floors, fill.typed.builtYears,
      fill.typed.bedrooms, fill.typed.bathrooms, fill.typed.roadWidth, fill.typed.priceSale, fill.typed.houseNumber],
      ['62.5', '62.5', '4', '15.5', '3', '5', '4', '3', '6', '8500000000', '12/3'])
    assert.equal(fill.paths.length, 3)
    assert.deepEqual(r.raw.data.listingPost, { site: 'guland', listingPostId: 41, listingId: '4567890',
      link: 'https://guland.vn/tin-da-dang-1/mua-ban-bat-dong-san?post_id=4567890', fee: null, siteStatus: null })
  })
  await check('guland: diện tích đất ở mặc định bằng diện tích tin; thiếu đường thì WP06', async () => {
    let r = await runCase('guland', { noCaptcha: true, settings: campaignSettings('guland', {}, { builtYears: '5' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.typed.residentialArea, '62.5')
    r = await runCase('guland', { noCaptcha: true, draft: sampleDraft({ street: null }), settings: campaignSettings('guland', {}, GL_OVERRIDES) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code, JSON.stringify(r.raw))
    assert.match(r.raw.signal.message, /Đường/)
    assert.deepEqual(r.names, [])
  })
  await check('guland: nhà riêng để bán thiếu năm xây thì WP06, không mở trang', async () => {
    const r = await runCase('guland', { noCaptcha: true, settings: campaignSettings('guland') })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.deepEqual(r.names, [])
  })
  await check('guland cho thuê căn hộ: không cần năm xây / ô đất, giá theo tháng, phòng ngủ căn hộ', async () => {
    const draft = sampleDraft({ deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', priceUnit: 'Mỗi tháng', price: '15 triệu', district: null, oldWard: null,
      legal: null, floors: null, roadWidth: null, frontage: null })
    const r = await runCase('guland', { noCaptcha: true, draft, settings: campaignSettings('guland') })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.code, fill.values.category.code, fill.typed.priceRent, fill.typed.bedroomsApartment, fill.values.residentialArea],
      ['2', '18', '15000000', '4', undefined])
    assert.equal(fill.values.legal, undefined)
  })
  await check('guland: đất bán thiếu cả vị trí đường lẫn đường rộng thì WP06; có vị trí đường thì chạy', async () => {
    const land = { propertyType: 'Đất', roadWidth: null, frontage: null, floors: null, bedrooms: null, bathrooms: null, furniture: null }
    let r = await runCase('guland', { noCaptcha: true, draft: sampleDraft(land), settings: campaignSettings('guland', {}, { residentialArea: '62,5' }) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code, JSON.stringify(r.raw))
    r = await runCase('guland', { noCaptcha: true, draft: sampleDraft(land),
      settings: campaignSettings('guland', {}, { residentialArea: '62,5', roadPosition: 'Hẻm xe máy (2,5 - 3,5 m)' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.values.roadPosition.code, 'hem-xe-may')
    assert.equal(r.calls[0].input.values.category.code, '1')
  })
  await check('guland: văn phòng để bán không có trên trang thì WP06', async () => {
    const r = await runCase('guland', { noCaptcha: true, draft: sampleDraft({ propertyType: 'Văn phòng' }), settings: campaignSettings('guland', {}, GL_OVERRIDES) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })
  for (const [name, out, code] of [
    ['chưa đăng nhập', { loginRequired: true }, E.loginRequired.code],
    ['thiếu tên / SĐT liên hệ', { contactMissing: true }, E.listingInvalid.code],
    ['đường bắt buộc mà không có trong danh sách', { streetNotInList: 'Nguyễn Thị Thập' }, E.siteRejected.code],
    ['trang không tải được danh sách', { loadError: 'Không tải được danh sách quận / huyện' }, 'err_network_offline'],
    ['ảnh tải lỗi', { photos: true, errors: ['Ảnh không đúng định dạng'] }, E.photos.code],
    ['trang báo form thiếu ô', { errors: ['Vui lòng nhập số năm xây dựng'] }, E.siteRejected.code],
    ['trang đổi giao diện', { layoutChanged: true, field: 'category' }, E.layoutChanged.code]
  ]) {
    await check(`guland: ${name}`, async () => {
      const r = await runCase('guland', { noCaptcha: true, settings: campaignSettings('guland', {}, GL_OVERRIDES), blocks: { [B.gulandFill]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, 'before_send')
      assert.equal(r.begins.length, 0)
      assert.ok(!r.names.includes(B.gulandSubmit))
      if (out.streetNotInList) assert.equal(r.raw.signal.message,
        'Guland không có đường "Nguyễn Thị Thập" trong danh sách đường của khu vực này (Guland bắt buộc chọn đường trong danh sách)')
    })
  }
  for (const [name, out, code, phase] of [
    ['trang báo tin trùng, chưa gửi', { notClicked: true, errors: ['Tin đăng của bạn trùng với tin đã đăng trước đó'] }, E.siteRejected.code, 'before_send'],
    ['đã gửi, trang báo lỗi', { clicked: true, siteError: 'Tiêu đề không được chứa số điện thoại' }, E.siteRejected.code, 'after_send'],
    ['đã gửi, không thấy câu trả lời', { clicked: true, timedOut: true, submitted: true }, 'err_engine_unknown_delivery', 'in_flight']
  ]) {
    await check(`guland sau cú bấm: ${name}`, async () => {
      const r = await runCase('guland', { noCaptcha: true, settings: campaignSettings('guland', {}, GL_OVERRIDES), blocks: { [B.gulandSubmit]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, phase)
      assert.equal(r.begins.length, 1)
    })
  }
  await check('điều kiện when: and / or', async () => {
    const match = M.shared.listingWhenMatches
    const house = sampleDraft()
    const rent = sampleDraft({ deal: 'Cho thuê' })
    const flat = sampleDraft({ propertyType: 'Căn hộ chung cư' })
    const when = { field: 'propertyType', in: ['land'], or: { field: 'propertyType', in: ['house'], and: { field: 'deal', in: ['sell'] } } }
    assert.equal(match(house, when), true)
    assert.equal(match(rent, when), false)
    assert.equal(match(flat, when), false)
    assert.equal(match(sampleDraft({ propertyType: 'Đất', deal: 'Cho thuê' }), when), true)
    assert.equal(match(house, undefined), true)
  })

  // 6c. Muaban
  await check('muaban đăng được (bán nhà hẻm)', async () => {
    const r = await runCase('muaban', { noCaptcha: true })
    assert.deepEqual(r.names, [B.muabanFill, B.muabanSubmit])
    assert.equal(r.begins.length, 1)
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.value, fill.values.category.value, fill.values.subtype.value, fill.values.subtype.code, fill.values.legal.code,
      fill.values.direction.code, fill.values.furniture.code], ['Mua bán', 'Nhà', 'Nhà hẻm ngõ', '2522', '402', '416', '420'])
    assert.deepEqual([fill.values.province.value, fill.values.district.value, fill.values.oldWard.value, fill.values.street.value],
      ['Hồ Chí Minh', 'Quận 7', 'Phường Tân Phong', 'Nguyễn Thị Thập'])
    assert.deepEqual([fill.typed.livingArea, fill.typed.landArea, fill.typed.width, fill.typed.length, fill.typed.floors, fill.typed.bedrooms,
      fill.typed.bathrooms, fill.typed.roadWidth, fill.typed.price, fill.typed.houseNumber], ['62,5', '80', '4', '15,5', '3', '4', '3', '6', '8500000000', '12/3'])
    assert.equal(fill.typed.landAreaRent, undefined)
    assert.equal(fill.paths.length, 3)
    assert.deepEqual(r.raw.data.listingPost, { site: 'muaban', listingPostId: 41, listingId: '71427674',
      link: 'https://muaban.net/bat-dong-san/ban-nha-hem-ngo-quan-7-ho-chi-minh/ban-nha-hem-xe-hoi-id71427674', fee: null, siteStatus: null })
  })
  await check('muaban cho thuê căn hộ: Chung cư, không pháp lý, không số nhà / diện tích đất, giá tháng', async () => {
    const draft = mbDraft({ deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', priceUnit: 'Mỗi tháng', price: '15 triệu', legal: null, floors: null })
    const r = await runCase('muaban', { noCaptcha: true, draft })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.deal.value, fill.values.category.value, fill.values.subtype.value, fill.values.subtype.code, fill.typed.price,
      fill.typed.livingArea], ['Cho thuê', 'Căn hộ', 'Chung cư', '2529', '15000000', '62,5'])
    assert.deepEqual([fill.values.legal, fill.typed.houseNumber, fill.typed.landArea, fill.typed.landAreaRent, fill.typed.floors, fill.typed.roadWidth],
      [undefined, undefined, undefined, undefined, undefined, undefined])
  })
  await check('muaban: giá thoả thuận thì không gõ giá (block tích "Giá thỏa thuận")', async () => {
    const r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ priceUnit: 'Thoả thuận' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.typed.price, undefined)
  })
  await check('muaban: cho thuê nhà riêng có diện tích đất không bắt buộc, không pháp lý; đất cho thuê là "Nhà xưởng, kho, đất"', async () => {
    let r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ deal: 'Cho thuê', priceUnit: 'Mỗi tháng', price: '20 triệu', legal: null }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.deepEqual([r.calls[0].input.typed.landAreaRent, r.calls[0].input.typed.landArea, r.calls[0].input.typed.roadWidth], ['62,5', undefined, undefined])
    r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ deal: 'Cho thuê', propertyType: 'Đất', priceUnit: 'Mỗi tháng', price: '20 triệu', legal: null,
      floors: null, bedrooms: null, bathrooms: null, furniture: null }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.deepEqual([r.calls[0].input.values.category.value, r.calls[0].input.values.subtype.value, r.calls[0].input.typed.livingArea, r.calls[0].input.typed.width],
      ['Nhà xưởng, kho, đất', 'Đất trống', '62,5', undefined])
  })
  await check('muaban: đất bán là Đất thổ cư + Sổ đỏ, không diện tích sử dụng', async () => {
    const r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ propertyType: 'Đất', floors: null, bedrooms: null, bathrooms: null, furniture: null }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    const fill = r.calls[0].input
    assert.deepEqual([fill.values.category.value, fill.values.subtype.value, fill.values.legal.value, fill.typed.landAreaLand, fill.typed.landArea, fill.typed.livingArea,
      fill.typed.houseNumber], ['Đất', 'Đất thổ cư', 'Sổ đỏ', '62,5', undefined, undefined, undefined])
  })
  await check('muaban: bán nhà chưa nhập diện tích đất ở thẻ Mua Bán thì WP06, không lấy bằng diện tích tin', async () => {
    const r = await runCase('muaban', { noCaptcha: true, settings: campaignSettings('muaban') })
    assert.equal(errorOf(r.raw), E.listingInvalid.code, JSON.stringify(r.raw))
    assert.equal(r.raw.signal.message, 'Mua Bán cần Diện tích đất (m²). Nhập ở phần Mua Bán.')
    assert.deepEqual(r.names, [])
  })
  await check('muaban: sổ chung / chờ sổ / giấy tay / không sổ thì bắt chọn pháp lý ở thẻ Mua Bán', async () => {
    for (const legal of ['Sổ chung', 'Chờ sổ', 'Giấy tay', 'Không có sổ']) {
      const r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ legal }) })
      assert.equal(errorOf(r.raw), E.listingInvalid.code, legal + ' ' + JSON.stringify(r.raw))
      assert.deepEqual(r.names, [])
    }
    const legalIssue = M.shared.validateListingForSite(mbDraft({ legal: 'Sổ chung' }), M.shared.MUABAN_SPEC, MB_OVERRIDES).find(i => i.field === 'legal')
    assert.equal(legalIssue && legalIssue.message, 'Mua Bán không có lựa chọn "Sổ chung / vi bằng" cho Giấy tờ pháp lý. Chọn ở phần Mua Bán.')
    const r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ legal: 'Sổ chung' }),
      settings: campaignSettings('muaban', {}, { ...MB_OVERRIDES, legal: 'Giấy tờ khác' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.values.legal.value, 'Giấy tờ khác')
  })
  await check('muaban: giá theo m² thiếu diện tích thì báo thiếu diện tích, không đăng thành giá thỏa thuận', async () => {
    let r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ priceUnit: 'Mỗi m²', price: '120 triệu', area: null }) })
    assert.equal(errorOf(r.raw), E.listingInvalid.code, JSON.stringify(r.raw))
    assert.deepEqual(r.names, [])
    const issues = M.shared.validateListingForSite(mbDraft({ priceUnit: 'Mỗi m²', price: '120 triệu', area: null }), M.shared.MUABAN_SPEC, MB_OVERRIDES)
    assert.ok(issues.some(i => i.field === 'price' && i.listingField === 'area' && /diện tích để tính tổng giá/.test(i.message)), JSON.stringify(issues))
    r = await runCase('muaban', { noCaptcha: true, draft: mbDraft({ priceUnit: 'Mỗi m²', price: '120 triệu' }) })
    assert.equal(r.raw.ok, true, JSON.stringify(r.raw))
    assert.equal(r.calls[0].input.typed.price, '7500000000')
  })
  for (const [name, changes] of [
    ['văn phòng để bán không có danh mục', { propertyType: 'Văn phòng' }],
    ['condotel không có kiểu BĐS', { propertyType: 'Condotel' }],
    ['thiếu phường / xã cũ', { oldWard: null }],
    ['tiêu đề quá 70 ký tự', {}]
  ]) {
    await check(`muaban: ${name}: WP06, không mở trang`, async () => {
      const r = await runCase('muaban', { noCaptcha: true, draft: name.startsWith('tiêu đề') ? sampleDraft() : mbDraft(changes) })
      assert.equal(errorOf(r.raw), E.listingInvalid.code, JSON.stringify(r.raw))
      assert.deepEqual(r.names, [])
    })
  }
  for (const [name, out, code] of [
    ['chưa đăng nhập', { loginRequired: true }, E.loginRequired.code],
    ['thiếu SĐT / họ tên', { contactMissing: true }, E.listingInvalid.code],
    ['hết lượt Tin miễn phí', { quota: true, message: 'tài khoản hết lượt "Tin miễn phí", lượt mới từ 07/01/2027' }, E.siteQuota.code],
    ['không có địa chỉ', { addressNotFound: 'Phường Tân Phong' }, E.siteRejected.code],
    ['trang không tải được danh sách', { loadError: 'danh sách quận / huyện' }, 'err_network_offline'],
    ['ảnh tải lỗi', { photos: true, errors: ['Ảnh vượt quá 6MB'] }, E.photos.code],
    ['không có lựa chọn', { errors: ['Mua Bán không có lựa chọn "Nhà thô" cho Tình trạng nội thất'] }, E.siteRejected.code],
    ['trang đổi giao diện', { layoutChanged: true, field: 'category' }, E.layoutChanged.code]
  ]) {
    await check(`muaban: ${name}`, async () => {
      const r = await runCase('muaban', { noCaptcha: true, blocks: { [B.muabanFill]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, 'before_send')
      assert.equal(r.begins.length, 0)
      assert.ok(!r.names.includes(B.muabanSubmit))
      if (out.quota) assert.match(r.raw.signal.message, /Tin miễn phí/)
    })
  }
  for (const [name, out, code, phase, text] of [
    ['trang từ chối ở bước 1, chưa tạo tin', { notClicked: true, errors: ["'title' must not be empty."] }, E.siteRejected.code, 'before_send', /title/],
    ['bấm rồi mà trang chưa gửi', { timedOut: true, submitted: false }, E.layoutChanged.code, 'before_send', /không gửi tin/],
    ['tin đã tạo, bước 2 không có Tin miễn phí', { payStep: true, noFree: true, listingId: '71427674' }, E.payStep.code, 'after_send', /Cần mua dịch vụ/],
    ['tin đã tạo, tổng tiền khác 0', { payStep: true, fee: 45000, listingId: '71427674' }, E.payStep.code, 'after_send', /45\.000/],
    ['tin đã tạo, không rõ kết quả', { created: true, listingId: '71427674', step2: 'timeout' }, 'err_engine_unknown_delivery', 'in_flight', /đã tạo tin 71427674/],
    ['đã bấm bước 2, trang báo lỗi', { clicked: true, created: true, listingId: '71427674', siteError: 'Có lỗi xảy ra' }, E.siteRejected.code, 'after_send', /lỗi/]
  ]) {
    await check(`muaban sau cú bấm: ${name}`, async () => {
      const r = await runCase('muaban', { noCaptcha: true, blocks: { [B.muabanSubmit]: () => out } })
      assert.equal(errorOf(r.raw), code, JSON.stringify(r.raw))
      assert.equal(r.raw.phase, phase)
      assert.equal(r.begins.length, 1)
      assert.match(r.raw.signal.message, text)
    })
  }

  // 7. Trang chưa có bộ chạy
  await check('trang chưa có bộ đăng tin: WP06', async () => {
    const spec = { ...M.shared.BATDONGSAN_SPEC, site: 'khac' }
    const r = await runCase('khac', { spec, settings: campaignSettings('khac') })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
  })

  // 7a. Ô riêng của trang khách gõ chữ: đọc số / tiền theo cách viết của người Việt như bộ kiểm (09/12/2026: "1.200" từng thành 1,2)
  await check('ô riêng của trang: "1.200" là 1200, "62,5" giữ số lẻ, giá "8,5 tỷ" / "15 triệu" đọc như tiền', async () => {
    const typedOf = (site, spec, overrides, draft = sampleDraft()) => M.run.buildListingPostRunInput(draft, spec, overrides, null).typed
    assert.equal(typedOf('muaban', M.shared.MUABAN_SPEC, { landArea: '1.200' }).landArea, '1200')
    assert.equal(typedOf('muaban', M.shared.MUABAN_SPEC, { landArea: '62,5' }).landArea, '62,5')
    assert.equal(typedOf('muaban', M.shared.MUABAN_SPEC, { landArea: '62.5' }).landArea, '62,5')
    assert.equal(typedOf('batdongsan', M.shared.BATDONGSAN_SPEC, { price: '8,5 tỷ' }).price, '8500000000')
    assert.equal(typedOf('batdongsan', M.shared.BATDONGSAN_SPEC, { area: '1.250,5' }).area, '1250,5')
    assert.equal(typedOf('alonhadat', M.shared.ALONHADAT_SPEC, { price: '15 triệu' }).price, '15000')
    const issues = M.shared.validateListingForSite(sampleDraft(), M.shared.BATDONGSAN_SPEC, { price: '8,5 tỷ' }, null).filter(i => i.field === 'price')
    assert.deepEqual(issues, [])
    // Không đọc được: bộ kiểm báo, bộ chạy không gõ số sai.
    assert.ok(M.shared.validateListingForSite(sampleDraft(), M.shared.MUABAN_SPEC, { landArea: 'tám mươi' }, null).some(i => i.field === 'landArea'))
    assert.equal(typedOf('muaban', M.shared.MUABAN_SPEC, { landArea: 'tám mươi' }).landArea, undefined)
  })

  // 7a2. Tự bỏ SĐT (10/12/2026): ô trang cấm số thì dữ liệu gửi lên trang đó đã bỏ số, trang không cấm giữ nguyên chữ của tin
  await check('tự bỏ SĐT: Alonhadat gửi tiêu đề / mô tả đã bỏ số, Nhà Tốt giữ số trong mô tả', async () => {
    const base = sampleDraft()
    const phoned = sampleDraft({ title: base.fields.title.value + ' LH 0909 123 456', description: base.fields.description.value + '\nLH: 0909.123.456' })
    const alo = M.run.buildListingPostRunInput(phoned, M.shared.ALONHADAT_SPEC, {}, null)
    assert.equal(alo.values.title.value, base.fields.title.value)
    assert.equal(alo.values.description.value, base.fields.description.value)
    assert.equal(alo.typed.title, base.fields.title.value)
    const nt = M.run.buildListingPostRunInput(phoned, M.shared.NHATOT_SPEC, {}, null)
    assert.equal(nt.values.title.value, base.fields.title.value, 'Nhà Tốt cấm số ở tiêu đề')
    assert.equal(nt.values.description.value, phoned.fields.description.value, 'Nhà Tốt giữ số trong mô tả')
  })

  // 7b. Chạy thử (máy dev): điền form rồi dừng trước dấu "sắp gửi" / cú bấm đăng, Alonhadat dừng trước bước mã an toàn
  const DRY = {
    batdongsan: [B.batdongsanFill, B.batdongsanPhotos, B.batdongsanConfig], nhatot: [B.nhatotFill], alonhadat: [B.alonhadatFill],
    cafeland: [B.cafelandFill], guland: [B.gulandFill], muaban: [B.muabanFill]
  }
  for (const [site, names] of Object.entries(DRY)) {
    await check(`chạy thử ${site}: điền xong thì dừng, không ghi dấu, không bấm gửi`, async () => {
      const r = await runCase(site, { dryRun: true, ...(site === 'guland' ? { settings: campaignSettings('guland', {}, GL_OVERRIDES) } : {}) })
      assert.deepEqual(r.names, names)
      assert.equal(r.begins.length, 0)
      assert.equal(r.asked.length, 0, 'không hỏi mã an toàn')
      assert.equal(errorOf(r.raw), E.listingInvalid.code)
      assert.match(r.raw.signal.message, /^Chạy thử: đã điền xong form .+, dừng trước nút đăng tin \(không đăng\)$/)
      assert.equal(r.raw.phase, 'before_send')
      assert.deepEqual(r.events.filter(e => e.type === 'dry').map(e => e.block), names)
      assert.ok(r.events.some(e => e.type === 'progress' && /^🧪 Chạy thử/.test(e.text)))
      assert.deepEqual(r.cleaned, [site === 'muaban' ? mbDraft().photos.length : 3])
    })
  }
  await check('chạy thử: điền lỗi thì báo lỗi như thường, không thành "chạy thử"', async () => {
    const r = await runCase('nhatot', { dryRun: true, blocks: { [B.nhatotFill]: () => ({ ready: false, loginRequired: true }) } })
    assert.equal(errorOf(r.raw), E.loginRequired.code)
  })
  await check('chạy thử: batdongsan phí vượt mức vẫn WP03 trước khi dừng', async () => {
    const r = await runCase('batdongsan', { dryRun: true, blocks: { [B.batdongsanConfig]: () => ({ fee: 99_000_000, feeText: '99 triệu', days: 15 }) } })
    assert.equal(errorOf(r.raw), E.feeOverMax.code)
  })

  // 7b. Chiến dịch Copy từ nguồn: tin theo từng dòng data, giá trị riêng của trang lưu trong tin gốc.
  await check('Copy từ nguồn: tin gốc theo mã data, tiêu đề đã cắt cho trang lấy từ tin gốc', async () => {
    const cut = 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7 (đã cắt cho vừa Batdongsan)'
    const draft = { ...sampleDraft(), siteOverrides: { batdongsan: { title: cut } } }
    const settings = { ...campaignSettings('batdongsan'), listingPostId: 0, source: true }
    const r = await runCase('batdongsan', { uid: 'listing:77', draft, settings })
    assert.deepEqual(r.events.filter(e => e.type === 'load').map(e => e.id), [77])
    assert.equal(r.raw.ok, true)
    assert.equal(r.raw.data.listingPost.listingPostId, 77)
    assert.ok(JSON.stringify(r.calls[0].input).includes(cut), 'tiêu đề riêng của trang')
    assert.equal(M.run.parseListingCampaignSettings(settings).source, true)
    assert.equal(M.run.parseListingCampaignSettings({ ...settings, source: undefined }), null, 'chiến dịch thường phải có mã tin')
  })
  await check('Copy từ nguồn: dòng data không phải tin (thiếu mã) thì báo thiếu thông tin, không mở trang', async () => {
    const settings = { ...campaignSettings('batdongsan'), listingPostId: 0, source: true }
    const r = await runCase('batdongsan', { uid: 'abc', settings })
    assert.equal(errorOf(r.raw), E.listingInvalid.code)
    assert.equal(r.calls.length, 0)
  })

  // 7b. Ảnh + DOM lúc lỗi (như engine Facebook): chỉ khi đã chạy bước trên trang, gắn mã ảnh vào tín hiệu
  const evidenceOf = r => r.events.filter(e => e.type === 'evidence').map(e => e.failure)
  await check('lỗi trên trang: chụp ảnh + DOM, gắn mã ảnh, ghi bước lỗi và mã lỗi', async () => {
    const r = await runCase('batdongsan', { evidence: true, blocks: { [B.batdongsanConfig]: () => ({ fee: 66150, feeText: '66.150 đ' }) } })
    assert.equal(errorOf(r.raw), E.feeOverMax.code)
    assert.equal(r.raw.signal.screenshotId, 'shot-1')
    assert.deepEqual(evidenceOf(r), [{ block: B.batdongsanConfig, code: E.feeOverMax.code, message: r.raw.signal.message }])
    // Chụp xong mới báo kết quả.
    assert.ok(r.events.findIndex(e => e.type === 'evidence') < r.events.findIndex(e => e.type === 'report'))
  })
  await check('lỗi khi bấm gửi: bước lỗi là bước gửi', async () => {
    const r = await runCase('batdongsan', { evidence: true, blocks: { [B.batdongsanSubmit]: () => ({ __error: 'Không thấy nút Đăng tin' }) } })
    assert.equal(r.raw.signal.screenshotId, 'shot-1')
    assert.equal(evidenceOf(r)[0].block, B.batdongsanSubmit)
  })
  await check('chưa chạy bước nào trên trang (tin thiếu thông tin, ảnh lỗi): không chụp', async () => {
    for (const opts of [{ listing: null }, { photosError: 'ảnh hỏng' }]) {
      const r = await runCase('batdongsan', { evidence: true, ...opts })
      assert.equal(r.raw.ok, false)
      assert.deepEqual(evidenceOf(r), [])
      assert.equal(r.raw.signal.screenshotId, undefined)
    }
  })
  await check('lượt bị ngắt, chạy thử dừng trước nút đăng, đăng được: không chụp', async () => {
    const cancelled = await runCase('batdongsan', { evidence: true, abortAt: B.batdongsanSubmit, blocks: { [B.batdongsanSubmit]: () => ({ __error: 'Block bị huỷ' }) } })
    assert.deepEqual(evidenceOf(cancelled), [])
    const dry = await runCase('batdongsan', { evidence: true, dryRun: true })
    assert.deepEqual(evidenceOf(dry), [])
    const ok = await runCase('batdongsan', { evidence: true })
    assert.equal(ok.raw.ok, true)
    assert.deepEqual(evidenceOf(ok), [])
  })
  await check('chạy thử mà lỗi thật trước nút đăng: vẫn chụp', async () => {
    const r = await runCase('batdongsan', { evidence: true, dryRun: true, blocks: { [B.batdongsanConfig]: () => ({ fee: 66150 }) } })
    assert.equal(errorOf(r.raw), E.feeOverMax.code)
    assert.equal(r.raw.signal.screenshotId, 'shot-1')
  })
  await check('không chụp được (lỗi / không có gì): báo kết quả như thường, không có mã ảnh', async () => {
    for (const evidence of ['throw', 'none']) {
      const r = await runCase('nhatot', { evidence, blocks: { [B.nhatotFill]: () => ({ ready: false, layoutChanged: true, field: 'address_modal' }) } })
      assert.equal(errorOf(r.raw), E.layoutChanged.code)
      assert.equal(r.raw.signal.screenshotId, undefined)
      assert.equal(evidenceOf(r).length, 1)
    }
  })

  // 8. Mã và tên block khớp bộ sinh V740
  await check('mã lỗi, tên block khớp V740', async () => {
    const V = require(path.join(ROOT, 'scripts/build-v740-sql.cjs'))
    assert.deepEqual(Object.fromEntries(V.ERRORS.map(e => [e.key, [e.code, e.publicCode]])),
      Object.fromEntries(Object.entries(E).map(([key, e]) => [key, [e.code, e.publicCode]])))
    assert.deepEqual(V.BLOCKS.map(b => b.name).sort(), [...Object.values(B), ...Object.values(M.precheck.LISTING_PRECHECK_BLOCKS)].sort())
    for (const site of M.run.LISTING_POST_RUNNABLE_SITES) assert.ok(M.run.LISTING_POST_BLOCK_NAMES[site].length > 0)
  })

  console.log(`listing-post runner: ${pass} đạt, ${fail} hỏng`)
  if (fail) process.exit(1)
}

main().catch(error => { console.error(error); process.exit(1) })

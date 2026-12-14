// Bài kiểm thuần logic của src/shared/listingPost.ts: đọc số / tiền tiếng Việt, đổi tin gốc sang trường của trang,
// bộ kiểm theo bộ trường, gộp kết quả AI theo từng ô (không đè ô khách nhập), Hoàn tác, chặn lưu.
// Chạy: node scripts/listing-post/logic-smoke.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { buildSync } = require('esbuild')
const root = path.resolve(__dirname, '../..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'listing-post-logic-'))
let checks = 0
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++ }
const ok = (value, label) => { assert.ok(value, label); checks++ }
try {
  buildSync({ stdin: { contents: `export * from './src/shared/listingPost'`, resolveDir: root }, outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
  const m = require(path.join(tmp, 'm.cjs'))

  // 1. Số và tiền
  for (const [raw, expected] of [['62', 62], ['62,5 m2', 62.5], ['3.5', 3.5], ['1.200', 1200], ['1.250,5', 1250.5], ['12,000', 12000],
    ['0,5', 0.5], ['5x12', 5], ['abc', null], ['', null]]) eq(m.parseVietnameseNumber(raw), expected, `số ${raw}`)
  for (const [raw, expected] of [['8,5 tỷ', 8.5e9], ['8.5 ty', 8.5e9], ['8 tỷ 5', 8.5e9], ['8 tỷ 500', 8.5e9], ['8 tỷ 500 triệu', 8.5e9],
    ['850tr', 850e6], ['850 triệu', 850e6], ['15 triệu/tháng', 15e6], ['12.000.000', 12e6], ['12 000 000', 12e6], ['3 củ', 3e6],
    ['Giá 2 tỷ 7', 2.7e9], ['8 tỷ 50', null], ['thoả thuận', null], ['', null], ['500k', 500e3]]) {
    eq(m.parseVietnameseMoney(raw), expected, `tiền ${raw}`)
  }

  // 2. Đọc giá trị ô
  eq(m.parseListingFieldValue('deal', 'Bán'), { ok: true, value: 'sell' })
  eq(m.parseListingFieldValue('deal', 'cho thuê'), { ok: true, value: 'rent' })
  eq(m.parseListingFieldValue('legal', 'Sổ hồng'), { ok: true, value: 'red_book' })
  eq(m.parseListingFieldValue('propertyType', 'nhà hẻm'), { ok: true, value: 'house' })
  eq(m.parseListingFieldValue('direction', 'Đông Nam'), { ok: true, value: 'south_east' })
  eq(m.parseListingFieldValue('legal', 'giấy gì đó'), { ok: false, reason: 'invalid' })
  eq(m.parseListingFieldValue('area', '0'), { ok: false, reason: 'out_of_range' })
  eq(m.parseListingFieldValue('price', '8,5 tỷ'), { ok: true, value: 8.5e9 })
  eq(m.parseListingFieldValue('price', '500'), { ok: false, reason: 'out_of_range' }, 'giá 500 đồng là vô lý')
  eq(m.parseListingFieldValue('title', '  Bán   nhà  '), { ok: true, value: 'Bán nhà' })
  eq(m.parseListingFieldValue('description', 'Dòng 1  \nDòng 2'), { ok: true, value: 'Dòng 1\nDòng 2' })
  eq(m.parseListingFieldValue('street', '   '), { ok: false, reason: 'empty' })

  // 3. Tin đủ cho cả hai trang
  const user = (draft, key, value) => m.setListingFieldByUser(draft, key, value).draft
  let draft = m.emptyListingDraft()
  const base = { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Bình Tân', oldWard: 'An Lạc',
    ward: 'Phường An Lạc', street: 'Kinh Dương Vương', houseNumber: '12/3', area: '62', width: '4', length: '15,5', price: '5 tỷ',
    priceUnit: 'Tổng giá', legal: 'Sổ hồng', bedrooms: '3', bathrooms: '2', floors: '2', direction: 'Đông Nam', furniture: 'Cơ bản',
    title: 'Bán nhà riêng 62 m² đường Kinh Dương Vương, Bình Tân, sổ hồng riêng',
    description: 'Nhà 2 tầng, 3 phòng ngủ, 2 WC, hẻm xe hơi, gần chợ và trường học. Sổ hồng riêng, công chứng ngay.' }
  for (const [key, value] of Object.entries(base)) draft = user(draft, key, value)
  draft = { ...draft, photos: [1, 2, 3].map(i => ({ id: `p${i}`, name: `p${i}.jpg`, cloudUrl: `https://x/p${i}.jpg`, source: { kind: 'user' } })) }
  const bds = m.BATDONGSAN_SPEC, nt = m.NHATOT_SPEC
  const settings = (spec, extra = {}) => ({ ...m.defaultListingSiteSettings(spec), maxFeeVnd: 100000, ...extra })
  eq(m.validateListingForSite(draft, bds, {}, settings(bds)), [], 'đủ cho Batdongsan')
  eq(m.validateListingForSite(draft, nt, {}, settings(nt, { posterType: 'personal' })), [], 'đủ cho Nhà Tốt')
  const bdsValues = Object.fromEntries(m.resolveListingSiteValues(draft, bds).map(v => [v.key, v]))
  eq(bdsValues.propertyType.value, 'Nhà riêng')
  eq(m.BATDONGSAN_SPEC.fields.find(f => f.key === 'propertyType').options.find(o => o.value === bdsValues.propertyType.value && o.when.in[0] === 'sell').code, '41')
  eq(bdsValues.priceUnit.value, 'VND')
  eq(bdsValues.legal.value, 'Sổ đỏ/ Sổ hồng')
  eq(bdsValues.price.display, '5 tỷ')
  eq(bdsValues.area.display, '62 m²')
  const ntValues = Object.fromEntries(m.resolveListingSiteValues(draft, nt).map(v => [v.key, v]))
  eq(ntValues.category.value, 'Nhà ở')
  eq(ntValues.houseType.value, 'Nhà ngõ, hẻm')
  eq(ntValues.ward.value, 'An Lạc', 'Nhà Tốt dùng phường cũ')
  eq(ntValues.legal.value, 'Đã có sổ')
  ok(!('areaOther' in ntValues), 'ô diện tích nhóm khác không hiện ở Nhà ở')

  // 4. Thiếu / sai theo từng trang
  const codes = issues => issues.map(i => `${i.field}:${i.code}`).sort()
  let bad = user(draft, 'oldWard', '')
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), [], 'Batdongsan nhận địa chỉ mới khi thiếu phường cũ')
  eq(codes(m.validateListingForSite(bad, nt, {}, settings(nt, { posterType: 'broker' }))), ['ward:missing'])
  bad = user(user(bad, 'ward', ''), 'district', '')
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), ['district:missing'], 'Batdongsan thiếu cả hai kiểu địa chỉ')
  // Tự bỏ SĐT (10/12/2026): ô trang cấm số thì bản của trang đã bỏ số, không báo has_phone; giá trị khách sửa riêng có số thì vẫn báo.
  bad = user(draft, 'title', 'Bán nhà 0909 123 456 Bình Tân giá tốt chính chủ')
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), [], 'Batdongsan tự bỏ số ở tiêu đề')
  {
    const title = m.resolveListingSiteValues(bad, bds).find(v => v.key === 'title')
    eq([title.value, title.origin, title.phoneRemoved], ['Bán nhà Bình Tân giá tốt chính chủ', 'listing', true], 'tiêu đề Batdongsan đã bỏ số')
    eq(codes(m.validateListingForSite(bad, bds, { title: 'Bán nhà 0909 123 456 Bình Tân giá tốt chính chủ' }, settings(bds))), ['title:has_phone'],
      'sửa riêng có số vẫn báo')
  }
  {
    const alo = m.DEFAULT_LISTING_SITE_SPECS.alonhadat
    const desc = 'Nhà 2 tầng, 3 phòng ngủ, 2 WC, hẻm xe hơi, gần chợ và trường học. Sổ hồng riêng, công chứng ngay. Nhà mới xây năm 2022, '
      + 'nội thất cơ bản, khu dân cư an ninh, đường trước nhà rộng 6 m, xe hơi vào tận nơi, tiện kinh doanh nhỏ, cho thuê văn phòng.\nLH: 0909.123.456'
    const phoned = user(user(draft, 'description', desc), 'title', 'Bán nhà riêng 62 m² Kinh Dương Vương, Bình Tân, LH 0912 345 678')
    const aloValues = Object.fromEntries(m.resolveListingSiteValues(phoned, alo).map(v => [v.key, v]))
    ok(aloValues.description.phoneRemoved && !aloValues.description.value.includes('0909') && !/LH:/.test(aloValues.description.value),
      'Alonhadat bỏ số và dòng chỉ còn nhãn liên hệ ở mô tả')
    ok(aloValues.description.value.startsWith('Nhà 2 tầng') && aloValues.description.value.endsWith('cho thuê văn phòng.'), 'phần chữ khác giữ nguyên')
    eq([aloValues.title.value, aloValues.title.phoneRemoved], ['Bán nhà riêng 62 m² Kinh Dương Vương, Bình Tân', true], 'Alonhadat bỏ số ở tiêu đề')
    ok(!m.validateListingForSite(phoned, alo, {}, settings(alo)).some(i => i.code === 'has_phone'), 'Alonhadat không còn chặn vì số')
    // Trang không cấm số ở mô tả giữ nguyên chữ của tin.
    const ntDesc = m.resolveListingSiteValues(phoned, nt).find(v => v.key === 'description')
    eq([ntDesc.value, ntDesc.phoneRemoved], [desc, undefined], 'Nhà Tốt giữ số trong mô tả')
    const bdsDesc = m.resolveListingSiteValues(phoned, bds).find(v => v.key === 'description')
    eq(bdsDesc.value, desc, 'Batdongsan giữ số trong mô tả (form thường)')
    // Bộ chặn lưu: nhóm có Alonhadat vẫn lưu được khi chữ chung có số.
    const blockers = m.listingSaveBlockers({ draft: phoned, targets: [{ site: 'alonhadat', accountId: 1 }, { site: 'nhatot', accountId: 2 }],
      specs: m.DEFAULT_LISTING_SITE_SPECS, overrides: {}, settings: { alonhadat: settings(alo), nhatot: settings(nt, { posterType: 'personal' }) }, openItems: [] })
    ok(!blockers.issues.some(i => i.code === 'has_phone'), 'bộ chặn lưu không còn báo số cho Alonhadat')
    // Tiêu đề chỉ có số: bỏ xong trống thì báo thiếu, không lưu nhầm tiêu đề rỗng.
    const onlyPhone = m.resolveListingSiteValues(user(draft, 'title', '0909123456'), alo).find(v => v.key === 'title')
    eq([onlyPhone.value, onlyPhone.origin, onlyPhone.phoneRemoved], [null, 'none', true], 'tiêu đề chỉ có số thành trống')
    ok(m.validateListingForSite(user(draft, 'title', '0909123456'), alo, {}, settings(alo)).some(i => i.field === 'title' && i.code === 'missing'),
      'tiêu đề trống báo thiếu')
    // Chữ không có số: không đổi, không gắn cờ.
    const clean = m.resolveListingSiteValues(draft, alo).find(v => v.key === 'description')
    eq([clean.value, clean.phoneRemoved], [draft.fields.description.value, undefined], 'mô tả không có số giữ nguyên')
  }
  bad = user(draft, 'title', 'Bán nhà Bình Tân')
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), ['title:too_short'])
  eq(codes(m.validateListingForSite(bad, nt, {}, settings(nt, { posterType: 'personal' }))), [], 'Nhà Tốt không có độ dài tối thiểu')
  bad = user(draft, 'title', 'x'.repeat(100))
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), ['title:too_long'])
  eq(codes(m.validateListingForSite(bad, nt, {}, settings(nt, { posterType: 'personal' }))), [])
  // Chưa có Bán / Cho thuê: chỉ báo thiếu Nhu cầu, không báo "không có lựa chọn" cho loại BĐS / đơn vị giá.
  bad = user(draft, 'deal', '')
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), ['demand:missing'], 'thiếu deal chỉ báo một lỗi')
  eq(m.resolveListingSiteValues(bad, bds).find(v => v.key === 'propertyType').waitingFor, 'deal')
  bad = user(draft, 'deal', 'Cho thuê')
  eq(m.resolveListingSiteValues(user(bad, 'propertyType', 'Condotel'), bds).find(v => v.key === 'propertyType').value, 'Căn hộ chung cư')
  bad = user(draft, 'description', 'x'.repeat(1600))
  eq(codes(m.validateListingForSite(bad, nt, {}, settings(nt, { posterType: 'personal' }))), ['description:too_long'])
  bad = { ...draft, photos: draft.photos.slice(0, 2) }
  eq(codes(m.validateListingForSite(bad, bds, {}, settings(bds))), ['photos:too_few_photos'])
  eq(codes(m.validateListingForSite(draft, bds, {}, m.defaultListingSiteSettings(bds))), ['settings.maxFeeVnd:setting_missing'], 'chưa đặt phí tối đa')
  eq(codes(m.validateListingForSite(draft, nt, {}, settings(nt))), ['settings.posterType:setting_missing'])
  bad = user(draft, 'legal', 'Giấy tờ viết tay')
  eq(Object.fromEntries(m.resolveListingSiteValues(bad, bds).map(v => [v.key, v.value])).legal, 'Giấy tờ viết tay', 'Batdongsan cho tự ghi pháp lý')
  bad = user(draft, 'propertyType', 'Phòng trọ')
  eq(Object.fromEntries(m.resolveListingSiteValues(bad, bds).map(v => [v.key, v.value])).propertyType, 'Loại bất động sản khác')
  ok(!m.resolveListingSiteValues(bad, nt).some(v => v.key === 'houseType'), 'Phòng trọ không có ô Loại hình')
  // Ô sửa riêng cho trang thắng tin gốc; giá trị không có trong lựa chọn thì báo.
  eq(codes(m.validateListingForSite(draft, bds, { title: 'Tiêu đề riêng cho Batdongsan dài hơn ba mươi ký tự nhé' }, settings(bds))), [])
  eq(codes(m.validateListingForSite(draft, bds, { propertyType: 'Nhà trên cây' }, settings(bds))), ['propertyType:not_in_options'])
  const overridden = m.resolveListingSiteValues(draft, bds, { title: 'Tiêu đề riêng' }).find(v => v.key === 'title')
  eq([overridden.origin, overridden.value], ['override', 'Tiêu đề riêng'])

  // 5. Giá theo m², thoả thuận, cho thuê
  let perM2 = user(user(draft, 'price', '80 triệu'), 'priceUnit', 'Mỗi m²')
  eq(m.listingTotalPrice(perM2), 80e6 * 62)
  eq(Object.fromEntries(m.resolveListingSiteValues(perM2, nt).map(v => [v.key, v.value])).price, 80e6 * 62, 'Nhà Tốt nhận tổng giá')
  eq(Object.fromEntries(m.resolveListingSiteValues(perM2, bds).map(v => [v.key, v.value])).priceUnit, 'Giá / m²')
  const negotiable = user(draft, 'priceUnit', 'Thoả thuận')
  eq(codes(m.validateListingForSite(negotiable, bds, {}, settings(bds))), [], 'Batdongsan nhận Thoả thuận không cần số')
  eq(codes(m.validateListingForSite(negotiable, nt, {}, settings(nt, { posterType: 'personal' }))), ['price:missing'])
  const rent = user(user(draft, 'deal', 'Cho thuê'), 'price', '15 triệu')
  eq(Object.fromEntries(m.resolveListingSiteValues(rent, bds).map(v => [v.key, v.value])).priceUnit, 'VND / tháng')

  // 6. Gộp kết quả AI: không đè ô khách nhập, ô AI cũ thì cập nhật, Hoàn tác từng lượt
  let aiDraft = user(m.emptyListingDraft(), 'price', '8,5 tỷ')
  let r1 = m.applyListingAiUpdates(aiDraft, [
    { field: 'price', value: '8,9 tỷ', source: 'bang-gia.xlsx dòng 3' },
    { field: 'area', value: '62 m2', source: 'Tin nhắn', quote: 'dt 62m2' },
    { field: 'bedrooms', value: 'nhiều', source: 'Tin nhắn' },
    { field: 'title', value: 'Bán nhà đẹp', source: 'aka viết' },
    { field: 'nope', value: '1', source: 'x' }
  ], 1)
  eq(r1.changed, ['area', 'title'])
  eq(r1.skipped.map(s => `${s.field}:${s.reason}`), ['price:user_value', 'bedrooms:invalid'])
  eq(r1.draft.fields.price.value, 8.5e9, 'giữ giá khách nhập')
  eq(r1.draft.fields.area.source, { kind: 'ai', ref: 'Tin nhắn', quote: 'dt 62m2', turn: 1 })
  const conflict = m.userConflictItem(r1.skipped[0])
  eq([conflict.kind, conflict.field, conflict.blocking, conflict.options], ['user_conflict', 'price', true, ['8,5 tỷ', '8,9 tỷ']])
  ok(conflict.question.includes('bạn nhập 8,5 tỷ') && conflict.question.includes('8,9 tỷ'))
  let r2 = m.applyListingAiUpdates(r1.draft, [{ field: 'area', value: '63', source: 'Ngang × dài' }, { field: 'floors', value: '3', source: 'Ảnh 2' }], 2)
  eq(r2.changed, ['area', 'floors'])
  eq(r2.undo.before.area.value, 62)
  // Khách sửa số tầng sau lượt 2: Hoàn tác lượt 2 chỉ trả diện tích, giữ số tầng khách nhập.
  let afterUser = user(r2.draft, 'floors', '4')
  let undone = m.undoListingAiTurn(afterUser, r2.undo)
  eq([undone.fields.area.value, undone.fields.area.source.turn, undone.fields.floors.value], [62, 1, 4])
  undone = m.undoListingAiTurn(undone, r1.undo)
  ok(!('area' in undone.fields) && !('title' in undone.fields) && undone.fields.price.value === 8.5e9, 'Hoàn tác lượt 1 bỏ ô AI, giữ ô khách')
  // Cùng giá trị thì không ghi lượt mới; câu trả lời của khách cũng không bị AI đè.
  eq(m.applyListingAiUpdates(r1.draft, [{ field: 'area', value: '62', source: 'Ảnh 1' }], 3).changed, [])
  const answered = m.setListingFieldByAnswer(r1.draft, 'area', '63 m²').draft
  eq(answered.fields.area.source.kind, 'answer')
  eq(m.applyListingAiUpdates(answered, [{ field: 'area', value: '58,4', source: 'Ảnh sổ' }], 4).skipped[0].reason, 'user_value')

  // 7. Chặn lưu
  const input = { draft, targets: [{ site: 'batdongsan', accountId: 1 }, { site: 'nhatot', accountId: 2 }],
    specs: m.DEFAULT_LISTING_SITE_SPECS, overrides: {}, settings: { batdongsan: settings(bds), nhatot: settings(nt, { posterType: 'personal' }) }, openItems: [] }
  eq(m.listingSaveBlockers(input).reasons, [])
  eq(m.listingSaveBlockers({ ...input, targets: [] }).reasons, ['Chưa chọn tài khoản nào.'])
  ok(m.listingSaveBlockers({ ...input, targets: [...input.targets, { site: 'batdongsan', accountId: 3 }] }).reasons[0].includes('hai tài khoản Batdongsan'))
  eq(m.listingSaveBlockers({ ...input, openItems: [conflict] }).reasons, ['Còn 1 mục aka cần bạn xác nhận.'])
  const noMuaban = { ...m.DEFAULT_LISTING_SITE_SPECS }
  delete noMuaban.muaban
  eq(m.listingSaveBlockers({ ...input, specs: noMuaban, targets: [{ site: 'muaban', accountId: 9 }] }).reasons, ['Mua Bán chưa hỗ trợ đăng tin.'])
  eq(m.listingSaveBlockers({ ...input, draft: user(draft, 'title', '') }).reasons, ['Còn 2 mục chưa đủ theo yêu cầu của trang.'])

  // 8. Công tắc, mã chiến dịch, bộ trường đọc từ DB
  eq(m.parseListingPostSetting('{"organizationIds":[1,"2",-3]}').organizationIds, [1, 2])
  eq(m.parseListingPostSetting({ mode: 'all' }).organizationIds, null)
  eq(m.parseListingPostSetting('rác').organizationIds, [])
  eq(m.parseListingPostSetting({ limits: { defaultDaily: 50, maxDaily: 10 } }).limits, { defaultDaily: 10, maxDaily: 10, minSleepSeconds: 60 })
  ok(m.listingPostCoversOrganization(m.parseListingPostSetting({ organizationIds: [1] }), 1) && !m.listingPostCoversOrganization(m.parseListingPostSetting({ organizationIds: [1] }), 2))
  eq(m.listingPostActionId('nhatot'), 'web_post_nhatot')
  eq([m.getListingSiteByActionId('web_post_batdongsan'), m.getListingSiteByActionId('web_post_x'), m.getListingSiteByActionId('web_find_data_nhatot')], ['batdongsan', null, null])
  for (const spec of [bds, nt]) eq(m.parseListingSiteSpec(JSON.stringify(spec)), JSON.parse(JSON.stringify(spec)), `bộ trường ${spec.site} qua JSON`)
  eq(m.parseListingSiteSpec({ ...bds, fields: [...bds.fields, bds.fields[0]] }), null, 'trùng khoá ô')
  eq(m.parseListingSiteSpec({ ...bds, fields: [{ ...bds.fields[0], from: 'giaTien' }] }), null, 'ô tin gốc lạ')
  eq(m.parseListingSiteSpec({ ...bds, requireOneOf: [{ label: 'x', groups: [['khongCo']] }] }), null)
  eq(m.listingCampaignName('  Bán   nhà  ', 'nhatot', 'Kju'), 'Bán nhà · Nhà Tốt · Kju')
  eq(m.listingInputUid(42), 'listing:42')

  // 9. Mục của AI điều phối
  const items = m.normalizeCoordinatorItems([
    { kind: 'missing', field: 'legal', question: 'Pháp lý: nhà có giấy tờ gì?', options: ['Sổ hồng riêng', 'Sổ hồng riêng', ''], blocking: true },
    { kind: 'unusable', field: 'photo', question: 'Ảnh 7 có SĐT người khác.', options: [], blocking: false },
    { kind: 'missing', field: 'legal', question: 'Pháp lý: nhà có giấy tờ gì?', options: [], blocking: true },
    { kind: 'lạ', field: 'x', question: 'x', options: [], blocking: true },
    { kind: 'suspect', field: 'price', question: '', options: [], blocking: true }
  ])
  eq(items.map(i => [i.kind, i.field, i.options.length, i.blocking]), [['missing', 'legal', 0, true], ['unusable', null, 0, false]], 'gộp trùng, bỏ mục lạ / rỗng')
  // 10. Gộp một lượt AI vào form: không đè ô khách nhập, tiêu đề AI viết chỉ khi ô trống / do AI viết, mục thiếu đã có giá trị thì bỏ
  {
    let d = m.emptyListingDraft()
    d = m.setListingFieldByUser(d, 'price', '8,5 tỷ').draft
    const turnResult = {
      read: { facts: [{ field: 'area', value: '62', source: 'Ảnh 2', quote: 'DT 62m2' }, { field: 'price', value: '8,9 tỷ', source: 'Tin nhắn', quote: 'giá 8,9 tỷ' }],
        images: [{ index: 1, kind: 'photo', note: '' }, { index: 2, kind: 'info', note: 'ảnh sổ' }, { index: 3, kind: 'unusable', note: 'có SĐT' }], notListing: false },
      coordinator: {
        updates: [{ field: 'area', value: '62', source: 'Ảnh 2' }, { field: 'price', value: '8,9 tỷ', source: 'Tin nhắn' }, { field: 'deal', value: 'Bán', source: 'Tin nhắn' }],
        title: 'Bán nhà hẻm 62 m² quận 7, sổ hồng riêng, giá tốt',
        description: '',
        items: [{ kind: 'missing', field: 'area', question: 'Diện tích bao nhiêu?', options: [], blocking: true },
          { kind: 'missing', field: 'legal', question: 'Pháp lý: nhà có giấy tờ gì?', options: ['Sổ đỏ / sổ hồng riêng'], blocking: true }],
        status: 'need_info'
      }
    }
    const r = m.applyListingAiTurnResult(d, turnResult, 1)
    eq(r.draft.fields.price.value, 8.5e9, 'giữ giá khách nhập')
    eq(r.draft.fields.area.source, { kind: 'ai', ref: 'Ảnh 2', quote: 'DT 62m2', turn: 1 }, 'nguồn kèm đoạn gốc')
    eq(r.draft.fields.title, undefined, 'còn mục khác với ô bạn nhập (giá) nên chưa viết tiêu đề')
    eq(r.changed.sort(), ['area', 'deal'])
    const rNoConflict = m.applyListingAiTurnResult(m.emptyListingDraft(), turnResult, 1)
    eq(rNoConflict.draft.fields.title.source.ref, 'aka viết')
    eq(rNoConflict.changed.sort(), ['area', 'deal', 'price', 'title'])
    eq(r.items.map(i => i.kind).sort(), ['missing', 'user_conflict'], 'mục thiếu diện tích bỏ (đã có), thêm mục khác với ô bạn nhập')
    eq(r.photoIndexes, [1])
    eq(r.unusableImages, [{ index: 3, note: 'có SĐT' }])
    // Khách sửa tay tiêu đề: lượt sau không viết lại; mục đã đóng không hiện lại.
    let d2 = m.setListingFieldByUser(r.draft, 'title', 'Tiêu đề tôi tự viết cho căn nhà hẻm quận 7').draft
    const legalId = r.items.find(i => i.field === 'legal').id
    const r2 = m.applyListingAiTurnResult(d2, { read: null, coordinator: { ...turnResult.coordinator, updates: [], title: 'Tiêu đề khác hẳn do AI viết lại lần nữa' } }, 2, [legalId])
    eq(r2.draft.fields.title.value, 'Tiêu đề tôi tự viết cho căn nhà hẻm quận 7')
    eq(r2.items.some(i => i.id === legalId), false, 'mục đã đóng không hiện lại')
    // Hoàn tác lượt 1 trả lại ô AI đổi, giữ ô khách nhập.
    const back = m.undoListingAiTurn(r.draft, r.undo)
    eq(Object.keys(back.fields).sort(), ['price'])
    // Dữ kiện AI đọc khác ô khách nhập (AI điều phối không đề xuất ô đó): vẫn thành mục, không trùng khi AI điều phối cũng đề xuất.
    const r3 = m.applyListingAiTurnResult(d, { read: { facts: [{ field: 'price', value: '8,9 tỷ', source: 'Tin nhắn', quote: '' }, { field: 'price', value: '8.9 ty', source: 'Ảnh 1', quote: '' }],
      images: [], notListing: false }, coordinator: { updates: [], title: '', description: '', items: [], status: 'ready' } }, 3)
    eq(r3.items.map(i => [i.kind, i.field, i.options]), [['user_conflict', 'price', ['8,5 tỷ', '8,9 tỷ']]])
    const r4 = m.applyListingAiTurnResult(d, { read: { facts: [{ field: 'price', value: '8,9 tỷ', source: 'Tin nhắn', quote: 'giá chốt 8,9 tỷ' }], images: [], notListing: false },
      coordinator: { updates: [], title: '', description: '', status: 'need_info', items: [
        { kind: 'conflict', field: 'price', question: 'Giá: tin gốc 8,5 tỷ, tin nhắn 8,9 tỷ. Dùng giá nào?', options: ['8,5 tỷ', '8,9 tỷ'], blocking: true },
        { kind: 'missing', field: 'area', question: 'Diện tích bao nhiêu?', options: [], blocking: true }] } }, 3)
    eq(r4.items.map(i => [i.kind, i.field]), [['user_conflict', 'price'], ['missing', 'area']], 'không hiện hai mục cho cùng ô giá')
    eq(r3.draft.fields.price.value, 8.5e9)
    eq(m.applyListingAiTurnResult(d, { read: { facts: [{ field: 'price', value: '8,5 tỷ', source: 'x', quote: '' }], images: [], notListing: false },
      coordinator: { updates: [], title: '', description: '', items: [], status: 'ready' } }, 4).items, [], 'cùng giá trị: không hỏi')
    // Còn mục "Khác với ô bạn nhập": chưa viết tiêu đề / mô tả; khách đã chọn (mục đóng) thì viết.
    const conflictTurn = { read: { facts: [{ field: 'price', value: '8,9 tỷ', source: 'Tin nhắn', quote: 'giá chốt 8,9 tỷ' }], images: [], notListing: false },
      coordinator: { updates: [], title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7 giá 8,9 tỷ', description: 'Nhà 4x15 hẻm xe hơi, giá 8,9 tỷ.', items: [], status: 'ready' } }
    const r5 = m.applyListingAiTurnResult(d, conflictTurn, 5)
    eq([r5.draft.fields.title, r5.draft.fields.description], [undefined, undefined], 'không viết tiêu đề khi còn mục khác ô bạn nhập')
    const r6 = m.applyListingAiTurnResult(d, conflictTurn, 6, [r5.items[0].id])
    eq(r6.draft.fields.title.value, 'Bán nhà hẻm xe hơi Nguyễn Thị Thập Quận 7 giá 8,9 tỷ')
    // AI điều phối trả về dở dang thì service gọi lại.
    const coordinator = extra => ({ updates: [], title: '', description: '', items: [], status: 'need_info', ...extra })
    ok(m.listingCoordinatorLooksCut(coordinator({ items: [{ kind: 'missing', field: 'street', question: '', options: [], blocking: true }] }), 13), 'câu hỏi trống')
    ok(m.listingCoordinatorLooksCut(coordinator(), 5), 'có dữ kiện mà không điền gì')
    ok(!m.listingCoordinatorLooksCut(coordinator({ items: [{ kind: 'need_more', field: '', question: 'Gửi thêm', options: [], blocking: true }] }), 2), 'tin quá ít')
    ok(!m.listingCoordinatorLooksCut(coordinator({ items: [{ kind: 'not_listing', field: '', question: 'Không phải tin', options: [], blocking: true }] }), 0))
    // Gọi lại vẫn dở dang: điền thẳng dữ kiện; ô có hai giá trị khác nhau thành mục hai nguồn.
    const fallback = m.listingCoordinatorFromFacts([
      { field: 'deal', value: 'Bán', source: 'Tin nhắn', quote: 'bán' }, { field: 'area', value: '60', source: 'Tin nhắn', quote: '60m2' },
      { field: 'area', value: '60 m²', source: 'Ảnh 1', quote: '60' }, { field: 'price', value: '5 tỷ', source: 'Tin nhắn', quote: '5 tỷ' },
      { field: 'price', value: '5,5 tỷ', source: 'Ảnh 2', quote: '5,5 tỷ' }, { field: 'title', value: 'x', source: 'Tin nhắn', quote: 'x' },
      { field: 'floors', value: 'nhiều', source: 'Tin nhắn', quote: 'nhiều tầng' }])
    eq(fallback.updates.map(u => u.field).sort(), ['area', 'deal'], 'cùng giá trị gộp một, không điền tiêu đề / giá trị không đọc được')
    eq(fallback.items.map(i => [i.kind, i.field, i.options, i.blocking]), [['conflict', 'price', ['5 tỷ', '5,5 tỷ'], true]])
    eq(fallback.items[0].question, 'Giá: Tin nhắn ghi 5 tỷ, Ảnh 2 ghi 5,5 tỷ. Dùng giá trị nào?')
    eq(fallback.status, 'need_info')
    ok(!m.listingCoordinatorLooksCut(fallback, 7), 'kết quả dự phòng không bị coi là dở dang')
    const kept = m.listingCoordinatorFromFacts([{ field: 'area', value: '70', source: 'Tin nhắn', quote: '70m2' }], coordinator({ items: [
      { kind: 'missing', field: 'province', question: 'Căn hộ nằm ở tỉnh / thành nào?', options: [], blocking: true },
      { kind: 'missing', field: 'street', question: '', options: [], blocking: true }] }))
    eq(kept.items.map(i => i.field), ['province'], 'giữ mục có câu hỏi của lần gọi dở dang, bỏ mục câu trống')
    eq(m.applyListingAiTurnResult(m.emptyListingDraft(), { read: null, coordinator: fallback }, 1).draft.fields.area.value, 60)
    // Diện tích lệch ngang × dài quá 20%: code tạo mục nghi sai, bỏ mục AI hỏi cùng việc; lệch ít thì không hỏi.
    const sizeTurn = extra => ({ read: null, coordinator: coordinator({ updates: [{ field: 'area', value: '80', source: 'Tin nhắn' },
      { field: 'width', value: '4', source: 'Tin nhắn' }, { field: 'length', value: '15', source: 'Tin nhắn' }], ...extra }) })
    const size = m.applyListingAiTurnResult(m.emptyListingDraft(), sizeTurn({ items: [{ kind: 'suspect', field: 'area', question: 'Diện tích có đúng không?', options: [], blocking: true }] }), 1)
    eq(size.items.map(i => [i.kind, i.field, i.options]), [['suspect', 'area', ['80 m²', '60 m²']]])
    eq(size.items[0].question, 'Diện tích: tin ghi 80 m², nhưng ngang × dài là 4 m × 15 m = 60 m². Dùng số nào?')
    eq(m.applyListingAiTurnResult(m.emptyListingDraft(), sizeTurn(), 2, [size.items[0].id]).items, [], 'đã trả lời thì không hỏi lại')
    eq(m.listingAnswerValue('area', '60 m²'), { ok: true, value: 60 })
    eq(m.listingSizeMismatchItem(m.applyListingAiTurnResult(m.emptyListingDraft(), sizeTurn({ updates: [{ field: 'area', value: '64', source: 'x' },
      { field: 'width', value: '4', source: 'x' }, { field: 'length', value: '15', source: 'x' }] }), 1).draft), null, 'lệch 6%: không hỏi')
    eq(m.listingAnswerValue('legal', 'Sổ đỏ / sổ hồng riêng'), { ok: true, value: 'red_book' })
    eq(m.listingAnswerValue('legal', 'Đúng như tôi nhập'), null)
    eq(m.listingAnswerValue(null, 'x'), null)
  }
  // Mọi tên lựa chọn trong lời dặn AI đọc phải đọc được (lời dặn và code từng lệch: "Biệt thự / liền kề" bị bỏ).
  {
    const readPrompt = fs.readFileSync(path.join(__dirname, 'prompts', 'read.system.md'), 'utf8')
    for (const field of ['deal', 'propertyType', 'priceUnit', 'legal', 'direction', 'furniture']) {
      const list = readPrompt.match(new RegExp(`\\b${field} \\(([^)]*)\\)`))[1].split('|').map(item => item.trim())
      for (const label of list) ok(m.parseListingFieldValue(field, label).ok, `lời dặn: ${field} "${label}"`)
    }
    for (const [raw, expected] of [['Biệt thự / liền kề', 'villa'], ['Văn phòng / mặt bằng', 'office'], ['Trang trại', 'farm'], ['Chung cư mini', 'mini_apartment'], ['Shophouse', 'shophouse']]) {
      eq(m.parseListingFieldValue('propertyType', raw), { ok: true, value: expected }, raw)
    }
    eq(m.parseListingFieldValue('propertyType', 'nhà').ok, false, 'một chữ không đoán')
  }
  // AI đọc trả về dở dang thì service đọc lại.
  const fact = (field, quote) => ({ field, value: 'x', source: 'Tin nhắn', quote })
  ok(m.listingReadLooksCut({ facts: [fact('deal', '')], images: [], notListing: false }, 0), 'một dữ kiện quote trống')
  ok(!m.listingReadLooksCut({ facts: [fact('deal', 'bán nhà')], images: [], notListing: false }, 0), 'một dữ kiện có quote')
  ok(!m.listingReadLooksCut({ facts: [], images: [], notListing: false }, 0), 'không dữ kiện (tệp chưa chỉ dòng)')
  ok(!m.listingReadLooksCut({ facts: [], images: [], notListing: true }, 0), 'không phải tin')
  ok(m.listingReadLooksCut({ facts: [fact('deal', 'a'), fact('area', 'b')], images: [{ index: 1, kind: 'info', note: '' }], notListing: false }, 2), 'bỏ sót ảnh')
  ok(m.listingReadLooksCut({ facts: [fact('deal', 'Bán')], images: [], notListing: false }, 0, 120), 'nguồn dài mà chỉ một dữ kiện')
  ok(!m.listingReadLooksCut({ facts: [fact('deal', 'Bán'), fact('district', 'Q7')], images: [], notListing: false }, 0, 120), 'nguồn dài, đủ dữ kiện')
  ok(!m.listingReadLooksCut({ facts: [fact('deal', 'bán')], images: [], notListing: false }, 0, 14), 'tin ngắn')
  // Yêu cầu trang gửi AI: ô bắt buộc có điều kiện được báo trước.
  ok(m.listingSiteRequirements(m.emptyListingDraft(), m.NHATOT_SPEC).required.some(item => item.startsWith('bedrooms (khi Loại BĐS là')), 'Nhà Tốt: số phòng ngủ khi là nhà ở')
  ok(m.listingSiteRequirements(user(m.emptyListingDraft(), 'propertyType', 'Nhà riêng'), m.NHATOT_SPEC).required.includes('bedrooms'), 'đã là nhà riêng thì bắt buộc luôn')
  ok(!m.listingSiteRequirements(user(m.emptyListingDraft(), 'propertyType', 'Căn hộ chung cư'), m.NHATOT_SPEC).required.some(item => item.startsWith('bedrooms')), 'căn hộ: không')
  eq(m.listingReceivedSummary(' x ', [{ name: 'a.csv', text: 'h\n1\n\n2' }], 2), { message: true, files: [{ name: 'a.csv', lines: 3, preview: 'h\n1\n\n2' }], images: 2 })
  // Mục AI điều phối: quy định trang không chặn; đã có need_more thì bỏ từng ô thiếu.
  const coordinatorItem = (kind, blocking, field = '') => ({ kind, field, question: `${kind} ${field}`, options: [], blocking })
  eq(m.normalizeCoordinatorItems([coordinatorItem('site_rule', true)]).map(i => i.blocking), [false])
  eq(m.normalizeCoordinatorItems([coordinatorItem('missing', true, 'area'), coordinatorItem('need_more', true), coordinatorItem('unclear', false, 'legal')])
    .map(i => i.kind), ['need_more', 'unclear'])
  eq(m.normalizeCoordinatorItems([coordinatorItem('missing', true, 'area')]).map(i => i.kind), ['missing'])
  // Khuôn AI không có ô union (Claude từ chối khuôn > 16 ô union).
  const unions = JSON.stringify([m.LISTING_READ_AI_SCHEMA, m.LISTING_COORDINATOR_AI_SCHEMA]).match(/"type":\[/g) || []
  eq(unions.length, 0)
  // Đọc link (đợt 3): tách link khỏi tin nhắn, trang nào, link nào không mở, chữ gửi AI.
  eq(m.extractListingLinks('xem giúp https://batdongsan.com.vn/ban-nha-q7-pr123. và (https://guland.vn/post/a-1) nhé https://batdongsan.com.vn/ban-nha-q7-pr123'),
    ['https://batdongsan.com.vn/ban-nha-q7-pr123', 'https://guland.vn/post/a-1'])
  eq(m.extractListingLinks('https://vi.wikipedia.org/wiki/Nhà_(định_hướng)'), ['https://vi.wikipedia.org/wiki/Nhà_(định_hướng)'], 'ngoặc trong link')
  eq(m.extractListingLinks('không có link, chỉ batdongsan.com.vn'), [])
  for (const [url, site] of [['https://batdongsan.com.vn/x', 'batdongsan'], ['https://www.nhatot.com/a/1.htm', 'nhatot'], ['https://xe.chotot.com/a', 'nhatot'],
    ['https://muaban.net/bat-dong-san/a-id1', 'muaban'], ['https://alonhadat.com.vn/a.html', 'alonhadat'], ['https://nhadat.cafeland.vn/a.html', 'cafeland'],
    ['https://guland.vn/post/a-1', 'guland'], ['https://batdongsan.com.vn.evil.com/x', null], ['https://example.com/', null], ['nope', null]]) {
    eq(m.listingLinkSite(url), site, `trang của ${url}`)
  }
  eq(m.listingLinkRefusal('https://batdongsan.com.vn/x'), null)
  eq(m.listingLinkRefusal('https://example.com/tin?id=1'), null)
  ok(m.listingLinkRefusal('https://www.facebook.com/groups/1/posts/2').includes('Facebook'), 'link Facebook')
  ok(m.listingLinkRefusal('https://zalo.me/g/abc').includes('Zalo'), 'link Zalo')
  ok(m.listingLinkRefusal('https://m.me/abc').includes('Facebook'), 'link Messenger')
  for (const url of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://192.168.1.5/a', 'http://10.0.0.2/', 'http://172.20.1.1/', 'http://[::1]/',
    'http://intranet/', 'http://may.local/', 'http://2130706433/']) eq(m.listingLinkRefusal(url), 'aka chỉ mở link trang web công khai.', url)
  eq(m.listingLinkRefusal('https://user:pass@example.com/'), 'aka không mở link có kèm tên đăng nhập / mật khẩu.')
  ok(m.listingLinkRefusal('file:///etc/hosts').startsWith('Link không hợp lệ'), 'file://')
  ok(m.listingLinkRefusal('javascript:alert(1)').startsWith('Link không hợp lệ'), 'javascript:')
  eq(m.listingLinkSourceName({ url: 'https://guland.vn/post/a-1', site: 'guland' }), 'Link Guland')
  eq(m.listingLinkSourceName({ url: 'https://www.example.com/a', site: null }), 'Link example.com')
  eq(m.listingLinkSourceText({ url: 'https://a.vn/x', site: null, title: 'Bán nhà', text: 'Giá 3 tỷ' }),
    'Link (chữ trong đường dẫn có thể là tên cũ của tin, khác nội dung bên dưới thì theo nội dung): https://a.vn/x\nTiêu đề: Bán nhà\nGiá 3 tỷ')
  eq(m.listingLinkSourceText({ url: 'https://batdongsan.com.vn/ban-nha-90m2-pr1', site: 'batdongsan', title: 'Nhà 80m2', text: 'Diện tích: 80 m²' }),
    'Tiêu đề: Nhà 80m2\nDiện tích: 80 m²', 'trang có bộ đọc riêng: không gửi đường dẫn (tên cũ của tin)')
  eq(m.listingLinkSourceText({ url: 'https://a.vn/x', site: null, title: '', text: 'x'.repeat(20000) }).length, m.LISTING_LINK_MAX_TEXT_CHARS, 'chữ một link có trần')
  eq(m.listingMessageWithoutLinks('Đăng tin https://batdongsan.com.vn/a-90m2 và https://x.vn/1', [{ url: 'https://batdongsan.com.vn/a-90m2', name: 'Link Batdongsan' }]),
    'Đăng tin [Link Batdongsan] và https://x.vn/1')
  ok(m.LISTING_POST_IPC_ACTIONS.includes('read_link'), 'IPC read_link')
  console.log(`listing-post logic: ${checks} kiểm tra đạt`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

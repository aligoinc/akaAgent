#!/usr/bin/env node
/* Bảng lệnh Ctrl K: tìm không dấu, đọc việc ở đầu câu, việc nào làm được theo trạng thái (src/shared/commandPalette.ts).
 * Chạy: node scripts/ui-speed-fe/command-palette-smoke.cjs */
const path = require('node:path')
const esbuild = require('esbuild')
const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', '..', 'src/shared/commandPalette.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' })
const mod = { exports: {} }
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { foldText, parsePaletteQuery, scorePaletteMatch, rankPalette, paletteVerbAllowed, buildPaletteItems } = mod.exports

let failed = 0
const check = (label, ok, detail) => {
  if (ok) console.log(`PASS ${label}`)
  else { failed++; console.log(`FAIL ${label}${detail !== undefined ? `\n     ${JSON.stringify(detail)}` : ''}`) }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

check('bỏ dấu, đ, khoảng trắng', foldText('  Tạm  Dừng   Đơn Hàng ') === 'tam dung don hang', foldText('  Tạm  Dừng   Đơn Hàng '))
check('việc tạm dừng', same(parsePaletteQuery('tạm dừng zalo hoa'), { verb: 'pause', rest: 'zalo hoa' }), parsePaletteQuery('tạm dừng zalo hoa'))
check('gõ không dấu', same(parsePaletteQuery('tam dung Zalo Hoa'), { verb: 'pause', rest: 'zalo hoa' }))
check('việc chạy tiếp', same(parsePaletteQuery('chạy tiếp chào khách'), { verb: 'resume', rest: 'chao khach' }))
check('chọn từ dài nhất ("dừng lại" chứ không "dừng")', same(parsePaletteQuery('dừng lại abc'), { verb: 'pause', rest: 'abc' }))
check('chỉ gõ việc', same(parsePaletteQuery('nhân bản'), { verb: 'clone', rest: '' }))
check('tên bắt đầu giống việc nhưng không cách chữ thì không phải việc', same(parsePaletteQuery('sửachữa'), { verb: null, rest: 'suachua' }))
check('không có việc', same(parsePaletteQuery('Chào khách cũ'), { verb: null, rest: 'chao khach cu' }))

check('khớp đầu tên điểm cao nhất', scorePaletteMatch('chao', 'Chào khách cũ') > scorePaletteMatch('chao', 'Tin chào buổi sáng'))
check('mọi từ phải có', scorePaletteMatch('chao zalo', 'Chào khách cũ') === 0 && scorePaletteMatch('chao zalo', 'Chào khách cũ', 'Zalo Lan') > 0)
check('câu trống khớp tất cả', scorePaletteMatch('', 'bất kỳ') === 1)
const items = [{ name: 'Tin chào sáng' }, { name: 'Chào khách cũ 12/12' }, { name: 'Đăng nhóm BĐS' }, { name: 'Chào khách mới' }]
const ranked = rankPalette(items, 'chao', item => ({ text: item.name }), 8).map(item => item.name)
check('xếp hạng giữ thứ tự khi bằng điểm', same(ranked, ['Chào khách cũ 12/12', 'Chào khách mới', 'Tin chào sáng']), ranked)
check('giới hạn số mục', rankPalette(items, '', item => ({ text: item.name }), 2).length === 2)

check('tạm dừng chỉ khi đang chạy / chờ', paletteVerbAllowed('pause', 'đang chạy') && paletteVerbAllowed('pause', 'chờ xử lý') && !paletteVerbAllowed('pause', 'tạm dừng'))
check('chạy tiếp chỉ khi tạm dừng', paletteVerbAllowed('resume', 'tạm dừng') && !paletteVerbAllowed('resume', 'hoàn thành'))
check('sửa không với chiến dịch xong', !paletteVerbAllowed('edit', 'hoàn thành') && paletteVerbAllowed('edit', 'tạm dừng'))
check('nhân bản mọi trạng thái', paletteVerbAllowed('clone', 'hoàn thành') && paletteVerbAllowed('clone', 'lỗi'))

// Vòng kiểm thử 16/12/2026: tên có dấu không phải việc; gõ mỗi việc không có mục làm việc trên chiến dịch.
for (const text of ['Dũng', 'Sữa bột', 'mơ', 'mỡ']) check(`"${text}" không phải việc`, parsePaletteQuery(text).verb === null, parsePaletteQuery(text))
for (const text of ['dung', 'dừng', 'DỪNG  lại abc']) check(`"${text}" là tạm dừng`, parsePaletteQuery(text).verb === 'pause', parsePaletteQuery(text))
const source = {
  campaigns: [
    { id: 1, name: 'Zalo Hoa', status: 'đang chạy', sub: 'Đang chạy' }, { id: 2, name: 'Dừng chân quán', status: 'đang chạy', sub: 'Đang chạy' },
    { id: 3, name: 'Sữa Vinamilk', status: 'tạm dừng', sub: 'Tạm dừng' }, { id: 4, name: 'Đã xong', status: 'hoàn thành', sub: 'Hoàn thành' }
  ],
  accounts: [{ id: 9, name: 'Dũng Zalo', keywords: 'Zalo', sub: 'Zalo' }],
  screens: [{ key: 'r', label: 'Báo cáo' }]
}
for (const text of ['dừng', 'dung', 'Dũng', 'sửa', 'Sữa', 'tạm dừng', 'chạy tiếp', 'nhân bản']) {
  const got = buildPaletteItems(text, source)
  check(`"${text}" không có mục làm việc`, got.every(entry => entry.kind !== 'verb'), got.map(entry => entry.label))
}
const pause = buildPaletteItems('tạm dừng zalo hoa', source)
check('"tạm dừng zalo hoa" đứng đầu là việc', pause[0]?.kind === 'verb' && pause[0].verb === 'pause' && pause[0].campaignId === 1, pause[0])
for (const text of ['Dừng chân quán', 'dừng chân']) {
  const got = buildPaletteItems(text, source)
  check(`"${text}": tên đứng trước việc`, got[0]?.kind === 'campaign' && got[0].campaignId === 2, got.slice(0, 2))
}
check('sửa chiến dịch đã xong không có', buildPaletteItems('sửa đã xong', source).every(entry => entry.kind !== 'verb'))
const blank = buildPaletteItems('', source).map(entry => entry.kind)
check('ô trống: tạo, 4 chiến dịch, màn hình', same(blank, ['create', 'create', 'campaign', 'campaign', 'campaign', 'campaign', 'screen']), blank)

console.log(failed ? `\n${failed} lỗi` : '\nĐạt hết')
process.exit(failed ? 1 : 0)

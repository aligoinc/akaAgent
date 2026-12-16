#!/usr/bin/env node
/* Kiểm phần tách danh sách dán vào của Tạo nhanh (src/shared/quickPaste.ts).
 * Chạy: node scripts/ui-speed-fe/quick-paste-smoke.cjs */
const path = require('node:path')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '..', '..')
const out = esbuild.buildSync({
  entryPoints: [path.join(root, 'src/shared/quickPaste.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent'
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { parseQuickPaste, splitQuickPasteLine } = mod.exports

let failed = 0
const check = (label, ok, detail) => {
  if (ok) console.log(`PASS ${label}`)
  else { failed++; console.log(`FAIL ${label}${detail ? `\n     ${JSON.stringify(detail)}` : ''}`) }
}

// 1. Tách tên khỏi SĐT với các cách viết hay gặp.
const lines = [
  ['Chị Lan 0909 123 456', 'Chị Lan', '0909 123 456'],
  ['Anh Minh, 0912345678', 'Anh Minh', '0912345678'],
  ['0987.654.321 - Cô Hà', 'Cô Hà', '0987.654.321'],
  ['+84 912 345 678', '', '+84 912 345 678'],
  ['Shop Hoa 0901234567 0907654321', 'Shop Hoa', '0901234567, 0907654321'],
  ['chỉ có chữ', '', 'chỉ có chữ']
]
for (const [line, name, value] of lines) {
  const got = splitQuickPasteLine(line, 'phone')
  check(`tách "${line}"`, got.name === name && got.value === value && got.found === (line !== 'chỉ có chữ'), got)
}

// 2. SĐT: đếm dùng được / trùng / sai, giữ tên.
const phone = parseQuickPaste([
  'Chị Lan 0909 123 456',
  'Anh Minh, 0912345678',
  'chị Lan trùng 0909123456',
  'không có số',
  '',
  '+84 987 654 321'
].join('\n'), 'zalo', 'zalo_message_phone')
check('SĐT: 3 dùng được', phone.validCount === 3, phone)
check('SĐT: 1 trùng', phone.duplicateCount === 1, phone)
check('SĐT: 1 dòng không có số', phone.rejectedCount === 1, phone)
check('SĐT: giữ tên', phone.rows[0] && phone.rows[0].name === 'Chị Lan' && phone.rows[0].phone === '0909123456', phone.rows[0])
check('SĐT: +84 thành 0', phone.rows.some(row => row.phone === '0987654321'), phone.rows.map(row => row.phone))
check('SĐT: bỏ dòng trống khi đếm', phone.lineCount === 5, phone.lineCount)
check('hai số dính liền thành hai số', splitQuickPasteLine('0909 123 456 0912 345 678', 'phone').value === '0909 123 456, 0912 345 678')

// 3. Một dòng hai số: cả hai số đều dùng (như ô dán của cửa sổ Upload).
const two = parseQuickPaste('Shop Hoa 0901234567 0907654321', 'zalo', 'zalo_message_phone')
check('hai số trên một dòng', two.validCount === 2 && two.rows.every(row => row.name === 'Shop Hoa'), two)

// 4. Link nhóm Facebook (đăng nhóm, comment vào bài).
for (const actionId of ['facebook_group_post', 'facebook_comment_seeding']) {
  const groups = parseQuickPaste([
    'https://www.facebook.com/groups/123456789012345',
    'Hội mẹ bỉm https://facebook.com/groups/hoimebim/',
    'https://www.facebook.com/groups/123456789012345?ref=share',
    'abc xyz'
  ].join('\n'), 'facebook', actionId)
  check(`${actionId}: 2 nhóm dùng được`, groups.validCount === 2, groups)
  check(`${actionId}: link trùng bị bỏ`, groups.duplicateCount === 1, groups)
  check(`${actionId}: dòng sai bị đếm`, groups.rejectedCount === 1, groups)
  check(`${actionId}: giữ tên nhóm`, groups.rows.some(row => row.name === 'Hội mẹ bỉm'), groups.rows)
}

// 4b. Mã nhóm dạng số đứng riêng, có hoặc không kèm tên.
const ids = parseQuickPaste('123456789012345\nHội A 223456789012345', 'facebook', 'facebook_group_post')
check('mã nhóm dạng số', ids.validCount === 2 && ids.rows[1].name === 'Hội A', ids.rows)

// 5. Quá 10.000 dòng.
const many = parseQuickPaste(Array.from({ length: 10_001 }, (_v, i) => `09${String(10_000_000 + i).slice(-8)}`).join('\n'), 'zalo', 'zalo_message_phone')
check('quá 10.000 dòng', many.tooMany === true && many.rows.length === 0, { tooMany: many.tooMany, lineCount: many.lineCount })

// 6. Ô trống.
const empty = parseQuickPaste('  \n\n', 'zalo', 'zalo_message_phone')
check('ô trống', empty.lineCount === 0 && empty.validCount === 0 && !empty.tooMany, empty)

// 7. Vòng kiểm thử 16/12/2026: dấu cách cứng, ký tự ẩn, chữ số toàn khổ, số thứ tự, số trong tên, ngoặc.
for (const [line, name, value] of [
  ['Đỗ Đức Dũng - 0901\u00a0000\u00a0013', 'Đỗ Đức Dũng', '0901 000 013'],
  ['13\tThành\t0901\u00a0000\u00a0014', 'Thành', '0901 000 014'],
  ['Chị Lan 0909\u200b123\u200b456', 'Chị Lan', '0909123456'],
  ['Chị Lan ０９０９１２３４５６', 'Chị Lan', '0909123456'],
  ['1) Kieu Lan 0901.000.012', 'Kieu Lan', '0901.000.012'],
  ['12. 0901 000 015 Chị Lan', 'Chị Lan', '0901 000 015'],
  ['12.0901000015 Lan', 'Lan', '0901000015'],
  ['Phòng 302 0901 000 016', 'Phòng 302', '0901 000 016'],
  ['Chị Mai 85 84901000017', 'Chị Mai 85', '84901000017'],
  ['Anh Tuấn 1990 (0909 123 456)', 'Anh Tuấn 1990', '0909 123 456'],
  ['Hạnh Mai (+84901000018)', 'Hạnh Mai', '+84901000018'],
  ['(+84) 901000019 Nguyen Van A', 'Nguyen Van A', '(+84) 901000019'],
  ['Shop (Hà Nội) 0909123456', 'Shop (Hà Nội)', '0909123456'],
  ['0901234567 - 0907654321 Lan', 'Lan', '0901234567, 0907654321'],
  ['84\t0909123456\tLan', 'Lan', '0909123456'],
  ['4 - •Cộng Đồng Cư Dân 0901 000 020', '•Cộng Đồng Cư Dân', '0901 000 020'],
  ['Lan 02838123456 0909123456', 'Lan', '02838123456, 0909123456'],
  ['Hội Bánh 🇻🇳 ((+84) 901000021)', 'Hội Bánh 🇻🇳', '(+84) 901000021']
]) {
  const got = splitQuickPasteLine(line, 'phone')
  check(`tách "${line.replace(/[\u00a0\u200b\t]/g, '·')}"`, got.name === name && got.value === value && got.found, got)
}
// 8. Vòng kiểm thử 5 (16/12/2026): tên thật bắt đầu bằng số đi sát SĐT. Số trần đầu dòng (không dấu) vẫn là số thứ tự như cũ.
for (const [line, name, value] of [
  ['1. 0850 001 007 1/1/2024 Vw Anh Phương Tk Touareg', '1/1/2024 Vw Anh Phương Tk Touareg', '0850 001 007'],
  ['0084930001013 / 0340.001.001 29/05 Anh Quang Lợi', '29/05 Anh Quang Lợi', '0084930001013, 0340.001.001'],
  ['(0919) 677 768 / 84970001016 1322', '1322', '(0919) 677 768, 84970001016'],
  ['21 - 1/1/2024 Vw Anh Phương 0540 001 004', '1/1/2024 Vw Anh Phương', '0540 001 004'],
  ['7. 18/07/2024 Vw Quang Anh 0910001009', '18/07/2024 Vw Quang Anh', '0910001009'],
  ['30 - 1322 (+84) 550001005', '1322', '(+84) 550001005'],
  ['8) 17/06/2026 Honghaile Lead Vp 0910.001.010', '17/06/2026 Honghaile Lead Vp', '0910.001.010'],
  ['9. \uFF10\uFF19\uFF13\uFF10\uFF10\uFF10\uFF11\uFF10\uFF11\uFF14 18/07/2024 Vw', '18/07/2024 Vw', '0930001014'],
  ['12 0909123456 Chị Lan', 'Chị Lan', '0909123456'],
  ['12 0909123456', '', '0909123456'],
  ['3. 0909123456', '', '0909123456'],
  ['1322: 0909123456', '1322', '0909123456'],
  // Số viết +84 bắt đầu một cụm riêng: luật số thứ tự đầu dòng phải giống cách viết 0909 (vòng kiểm thử 13).
  ['12. (+84 900 001 008)', '', '+84 900 001 008'],
  ['1322 (+84 900 001 008)', '', '+84 900 001 008'],
  ['1322 ( +84 900 001 008 )', '', '+84 900 001 008'],
  ['1322: +84 900 001 008', '1322', '+84 900 001 008'],
  ['1322 - +84 900 001 008', '1322', '+84 900 001 008'],
  ['Phòng 302 (+84 900 001 008)', 'Phòng 302', '+84 900 001 008'],
  ['12 Lan (+84 900 001 008)', '12 Lan', '+84 900 001 008'],
  ['(12) +84 900 001 008 Lan', 'Lan', '+84 900 001 008'],
  ['8\t1322\t0940 001 015', '1322', '0940 001 015'],
  ['1\t1322\t(+84) 750001006', '1322', '(+84) 750001006'],
  ['1322 - 0909123456', '1322', '0909123456'],
  ['7. 1322 0909123456', '1322', '0909123456'],
  ['Lan 0909123456 1322', 'Lan 1322', '0909123456'],
  ['0909123456 0912345678 29/05 Anh', '29/05 Anh', '0909123456, 0912345678'],
  ['2:30 Chị Lan 0909123456', '2:30 Chị Lan', '0909123456'],
  ['1.5 sao 0909123456', '1.5 sao', '0909123456'],
  ['1.1.2024 Lan 0909123456', '1.1.2024 Lan', '0909123456'],
  ['12-05 Lan 0909123456', '12-05 Lan', '0909123456'],
  ['35 0901 000 016 Lan', 'Lan', '0901 000 016'],
  ['Nhà số 84 0909123456', 'Nhà số', '84 0909123456']
]) {
  const got = splitQuickPasteLine(line, 'phone')
  check(`tách "${line.replace(/[\u00a0\u200b\t]/g, '·')}"`, got.name === name && got.value === value && got.found, got)
}
const odd = parseQuickPaste('Chị Lan 0909\u00a0123\u00a0456\nAnh Minh ０９１２３４５６７８\nCô Hà 0987\u200b654\u200b321', 'zalo', 'zalo_message_phone')
check('dấu cách cứng / toàn khổ / ký tự ẩn: 3 số, giữ tên', odd.validCount === 3 && odd.rows.map(row => row.name).join('|') === 'Chị Lan|Anh Minh|Cô Hà', odd.rows)

console.log(failed ? `\n${failed} lỗi` : '\nĐạt hết')
process.exit(failed ? 1 : 0)

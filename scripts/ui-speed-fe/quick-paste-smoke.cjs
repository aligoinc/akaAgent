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

console.log(failed ? `\n${failed} lỗi` : '\nĐạt hết')
process.exit(failed ? 1 : 0)
